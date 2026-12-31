import { ListChecks, SquarePen } from "lucide-react";
import { useState } from "react";
import { ApprovalCard } from "../components/approval/ApprovalCard";
import { BudgetMeter } from "../components/chat/BudgetMeter";
import { Composer } from "../components/chat/Composer";
import { FallbackDialog } from "../components/chat/FallbackDialog";
import { MessageList } from "../components/chat/MessageList";
import { ModelPicker } from "../components/chat/ModelPicker";
import { api, storedModel, storeModel } from "../lib/api";
import { useChat } from "../lib/hooks/useChat";
import { usePolling } from "../lib/hooks/usePolling";
import { href } from "../lib/route";

/** How often the picker learns the GPU machine went up or down. */
const CATALOG_MS = 15_000;

/**
 * The chat. The conversation itself lives in `useChat`, above the pages; this
 * is its view, plus the choice of model. A message for an offline local model
 * is never sent to Claude without the user's say-so: it waits behind
 * `FallbackDialog`.
 */
export function Dashboard() {
  const chat = useChat();
  const catalog = usePolling(api.models, CATALOG_MS, null, { cache: "models" }).data;
  const capabilities = usePolling(api.capabilities, 0).data;
  const [model, setModel] = useState<string>(() => storedModel() ?? "");
  /** Text handed back to the composer after the user declined the fallback. */
  const [draft, setDraft] = useState<{ text: string } | undefined>(undefined);
  /** The approval is under the finger: the mouth fills with it. */
  const [holding, setHolding] = useState(false);

  // A remembered model the gateway no longer offers falls back to the default.
  const activeModel = catalog?.models.some((m) => m.id === model) ? model : (catalog?.default ?? "");

  function pickModel(next: string) {
    setModel(next);
    storeModel(next);
  }

  function send(text: string) {
    // The catalog already knows the GPU is off: ask before even sending.
    const picked = catalog?.models.find((m) => m.id === activeModel);
    if (catalog && picked?.provider === "local" && !picked.available) {
      chat.holdForFallback({ text, requested: activeModel, fallback: catalog.fallback });
      return;
    }
    chat.send(text, { model: activeModel });
  }

  function decideFallback(useFallback: boolean) {
    const held = chat.fallback;
    chat.holdForFallback(null);
    if (!held) return;
    if (useFallback) chat.send(held.text, { model: held.requested, allowFallback: true });
    else setDraft({ text: held.text });
  }

  const llmDown = capabilities !== null && !capabilities.llm_ready;
  const waiting = chat.approval !== null;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* Over the mouth, which reaches the top of the screen. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-between px-2 pt-[max(env(safe-area-inset-top),0.5rem)] *:pointer-events-auto md:hidden">
        <h1 className="sr-only">Ultron</h1>
        <a href={href("jarvis", "runs")} aria-label="Past runs" className="grid size-12 place-items-center rounded-full text-ink-200 hover:text-white">
          <ListChecks className="size-5" />
        </a>
        <button type="button" onClick={chat.newChat} aria-label="New chat" className="grid size-12 place-items-center rounded-full text-ink-200 hover:text-white">
          <SquarePen className="size-5" />
        </button>
      </header>

      {llmDown && (
        <p className="relative z-20 order-1 bg-ink-950 px-5 py-2 text-center text-sm text-amber-300">
          ANTHROPIC_API_KEY is not set, so the chat is off. The other pages still work.
        </p>
      )}
      <div className="min-h-24 flex-1 basis-0">
        <MessageList messages={chat.messages} waiting={waiting} holding={holding && waiting} onSuggest={chat.ready && !llmDown && !chat.busy ? send : undefined} />
      </div>
      {chat.approval && (
        <div className="min-h-0 overflow-y-auto pb-7 md:pb-4">
          <ApprovalCard approval={chat.approval} busy={chat.busy} onDecide={chat.decide} onHolding={setHolding} />
        </div>
      )}
      {/* Another message while a call waits would leave that call without its answer.
          Hidden rather than unmounted: what was being typed stays. */}
      <div hidden={waiting}>
        <Composer
          onSend={send}
          busy={chat.busy}
          disabled={!chat.ready || llmDown || waiting}
          draft={draft}
          placeholder={llmDown ? "Set ANTHROPIC_API_KEY to enable chat" : undefined}
          accessory={
            <>
              <ModelPicker catalog={catalog} value={activeModel} onChange={pickModel} disabled={chat.busy || llmDown} />
              {catalog?.budget && <BudgetMeter budget={catalog.budget} />}
            </>
          }
        />
      </div>
      {chat.fallback && <FallbackDialog requested={chat.fallback.requested} fallback={chat.fallback.fallback} onDecide={decideFallback} />}
    </div>
  );
}
