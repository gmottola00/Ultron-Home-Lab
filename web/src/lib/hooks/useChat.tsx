import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, clearSession, storedSession, storeSession } from "../api";
import { clearHandoff, HANDOFF_EVENT, pendingHandoff } from "../handoff";
import { streamEvents } from "../sse";
import type { Message, PendingApproval, RunEvent } from "../types";

/** A message held back because its local model is offline, until the user decides. */
export interface PendingFallback {
  text: string;
  requested: string;
  fallback: string;
}

interface Chat {
  ready: boolean;
  messages: Message[];
  busy: boolean;
  approval: PendingApproval | null;
  fallback: PendingFallback | null;
  /** What the run in progress is about: the message that started it. */
  topic: string;
  send: (text: string, options?: { model?: string; allowFallback?: boolean }) => void;
  decide: (approved: boolean) => void;
  holdForFallback: (held: PendingFallback | null) => void;
  newChat: () => void;
}

const Context = createContext<Chat | null>(null);

/**
 * The conversation, held above the pages.
 *
 * A run takes from seconds to minutes and the stream is the only place its
 * text appears, so it cannot belong to a page that unmounts when you go and
 * look at the cluster. Here it keeps being read wherever you are, and the chat
 * page shows whatever has arrived.
 */
export function ChatProvider({ children }: { children: ReactNode }) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [approval, setApproval] = useState<PendingApproval | null>(null);
  const [fallback, setFallback] = useState<PendingFallback | null>(null);

  /**
   * Which conversation is on screen. A new chat moves it on; the stream of the
   * one before is still read to its end, so its run is not cut short, but it
   * no longer writes here.
   */
  const conversation = useRef(0);
  const assistantId = useRef<string | null>(null);
  const counter = useRef(0);

  /** Read one run's stream into one assistant message. */
  const follow = useCallback(async (url: string, body: unknown, sent?: { id: string; text: string }) => {
    const mine = conversation.current;
    const current = () => mine === conversation.current;
    if (!assistantId.current) {
      const id = `assistant-${++counter.current}`;
      assistantId.current = id;
      setMessages((all) => [...all, { id, role: "assistant", text: "" }]);
    }
    const target = assistantId.current;
    const patch = (update: (message: Message) => Message) => {
      if (current()) setMessages((all) => all.map((m) => (m.id === target ? update(m) : m)));
    };

    const onEvent = (event: RunEvent) => {
      switch (event.type) {
        case "thinking":
          return patch((m) => ({ ...m, thinking: (m.thinking ?? "") + event.text }));
        case "token":
          return patch((m) => ({ ...m, text: m.text + event.text }));
        case "tool_call":
          return patch((m) => ({
            ...m,
            tools: [...(m.tools ?? []), { id: event.id, name: event.name, args: event.args, risk: event.risk }],
          }));
        case "tool_result":
          return patch((m) => ({
            ...m,
            tools: (m.tools ?? []).map((call) =>
              call.id === event.id ? { ...call, ok: event.ok, summary: event.summary, durationMs: event.duration_ms } : call,
            ),
          }));
        case "approval_required":
          if (current()) setApproval({ run_id: event.run_id, tool: event.tool, args: event.args, risk: "destructive", why: event.why });
          return;
        case "done":
          return patch((m) => ({
            ...m,
            usage: event.usage,
            model: event.model || undefined,
            requestedModel: event.requested_model || undefined,
          }));
        case "error":
          return patch((m) => ({ ...m, error: event.message }));
        case "model_unavailable":
          // Nothing ran: take the exchange back out and ask.
          if (!current()) return;
          setMessages((all) => all.filter((m) => m.id !== target && m.id !== sent?.id));
          setFallback({ text: sent?.text ?? "", requested: event.requested, fallback: event.fallback });
      }
    };

    setBusy(true);
    patch((m) => ({ ...m, streaming: true, error: undefined }));
    let suspended = false;
    await streamEvents(
      url,
      body,
      (event) => {
        if (event.type === "approval_required") suspended = true;
        onEvent(event);
      },
      (message) => patch((m) => ({ ...m, error: message })),
    ).done;
    patch((m) => ({ ...m, streaming: false }));
    if (!current()) return;
    // A suspended run goes on in the same message once it is decided.
    if (!suspended) assistantId.current = null;
    setBusy(false);
  }, []);

  const post = useCallback(
    (session: string, text: string, model = "", allowFallback = false) => {
      const sent = { id: `user-${++counter.current}`, text };
      assistantId.current = null;
      setMessages((all) => [...all, { id: sent.id, role: "user", text }]);
      void follow("/api/chat", { session_id: session, message: text, model, allow_fallback: allowFallback }, sent);
    },
    [follow],
  );

  /** Start an empty conversation, and send `first` in it when there is one. */
  const begin = useCallback(
    async (first?: string) => {
      const mine = ++conversation.current;
      assistantId.current = null;
      setSessionId(null);
      setMessages([]);
      setBusy(false);
      setApproval(null);
      setFallback(null);
      clearSession();
      const fresh = await api.newSession();
      if (mine !== conversation.current) return;
      storeSession(fresh);
      setSessionId(fresh);
      if (first) {
        // Only now: a reload before this point should not lose the click.
        clearHandoff();
        post(fresh, first);
      }
    },
    [post],
  );

  /* --- bootstrap: a handed-over prompt, else the stored session, else a new one --- */
  useEffect(() => {
    const takeHandoff = () => {
      const prompt = pendingHandoff();
      if (prompt) void begin(prompt).catch(() => undefined);
      return Boolean(prompt);
    };

    const restore = async () => {
      const existing = storedSession();
      if (!existing) return begin();
      const mine = ++conversation.current;
      try {
        const session = await api.session(existing);
        if (mine !== conversation.current) return;
        setSessionId(existing);
        setMessages(session.turns.map((turn, index) => ({ id: `restored-${index}`, role: turn.role, text: turn.content })));
        // A suspended run is still waiting: put its question back.
        setApproval(session.pending_approval);
      } catch {
        // A stale id: mint a new one.
        if (mine === conversation.current) await begin();
      }
    };

    if (!takeHandoff()) void restore().catch(() => undefined);
    window.addEventListener(HANDOFF_EVENT, takeHandoff);
    return () => {
      conversation.current += 1;
      window.removeEventListener(HANDOFF_EVENT, takeHandoff);
    };
  }, [begin]);

  const send = useCallback<Chat["send"]>(
    (text, { model, allowFallback } = {}) => {
      if (sessionId && !busy) post(sessionId, text, model, allowFallback);
    },
    [sessionId, busy, post],
  );

  const decide = useCallback(
    (approved: boolean) => {
      if (!sessionId || !approval || busy) return;
      setApproval(null);
      void follow(`/api/approvals/${approval.run_id}`, { session_id: sessionId, approved });
    },
    [sessionId, approval, busy, follow],
  );

  const newChat = useCallback(() => void begin().catch(() => undefined), [begin]);

  const topic = messages.findLast((m) => m.role === "user")?.text ?? "";
  const value = useMemo<Chat>(
    () => ({ ready: sessionId !== null, messages, busy, approval, fallback, topic, send, decide, holdForFallback: setFallback, newChat }),
    [sessionId, messages, busy, approval, fallback, topic, send, decide, newChat],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useChat(): Chat {
  const value = useContext(Context);
  if (!value) throw new Error("useChat outside ChatProvider");
  return value;
}
