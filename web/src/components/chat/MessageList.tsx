import { ArrowDown, CircleAlert, Shuffle } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Message } from "../../lib/types";
import { useStatus } from "../../lib/hooks/useStatus";
import { EyeScene } from "../shell/EyeScene";
import { UltronCore } from "../shell/UltronCore";
import { CopyButton } from "./CopyButton";
import { Markdown } from "./Markdown";
import { ThinkingBlock } from "./ThinkingBlock";
import { ToolCallCard } from "./ToolCallCard";

const SUGGESTIONS = ["Come sta il cluster?", "Quali pod sono in crash e perché?", "Cosa è stato deployato oggi?", "Ci sono alert attivi?"];

function EmptyState({ onSuggest }: { onSuggest?: (prompt: string) => void }) {
  const counts = useStatus().data?.counts;
  return (
    <div className="relative h-full">
      {/* Reaches up behind the page's header, so the scene has no edge there. */}
      <div aria-hidden className="absolute inset-x-0 -top-32 bottom-0 overflow-hidden">
        <EyeScene
          pods={counts?.pods ?? 48}
          unwell={counts?.unhealthy_pods ?? 0}
          className="absolute top-[-3rem] left-1/2 size-[24rem] -translate-x-[36%] md:top-[-14rem] md:left-[60%] md:size-[50rem] md:-translate-x-1/2"
        />
        <div className="absolute inset-0 bg-linear-to-t from-ink-950 from-45% to-transparent to-75% md:from-30% md:to-65%" />
        <div className="absolute inset-0 bg-linear-to-r from-ink-950 from-10% to-transparent to-50% md:from-20%" />
      </div>
      <div className="relative flex h-full flex-col justify-end overflow-y-auto px-5 pb-4 sm:px-8 md:pb-10">
        <div className="mx-auto w-full max-w-4xl">
          <h2 className="font-display text-[2rem] leading-10 font-semibold tracking-[-0.01em] text-balance text-white md:text-5xl md:leading-14 md:tracking-[-0.02em]">
            What should I look at?
          </h2>
          <p className="mt-2 hidden text-base text-ink-300 md:block">
            I read the cluster freely. I only write to Git, and you approve every merge.
          </p>
          {onSuggest && (
            <div className="mt-6 grid gap-2 md:grid-cols-2 md:gap-4">
              {SUGGESTIONS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onSuggest(prompt)}
                  className="glass min-h-12 rounded-full! px-5 py-2 text-left text-base text-ink-200 transition-colors hover:text-white"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function UserMessage({ message }: { message: Message }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] space-y-1">
        <p className="sr-only">You</p>
        <p className="rounded-3xl rounded-br-lg bg-ink-850 px-5 py-3 text-base whitespace-pre-wrap [overflow-wrap:anywhere] text-ink-200">
          {message.text}
        </p>
      </div>
    </div>
  );
}

function AssistantMessage({ message }: { message: Message }) {
  const live = Boolean(message.streaming);
  const swapped = message.requestedModel && message.model && message.requestedModel !== message.model;
  const idle = live && !message.text && !message.tools?.length && !message.thinking;

  return (
    <div className="flex gap-3">
      <div className="hidden pt-1 sm:block">
        <UltronCore size={28} live={live} />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex items-center gap-2 text-sm text-ink-500">
          <span className="font-medium text-white">Ultron</span>
          {message.model && <span className="normal-case">· {message.model}</span>}
          {live && <span className="animate-dot text-ultron-400">· live</span>}
        </p>

        <div className="space-y-4">
          {message.thinking && <ThinkingBlock text={message.thinking} live={live && !message.text} />}
          {message.tools && message.tools.length > 0 && (
            <div className="space-y-1">
              {message.tools.map((call) => (
                <ToolCallCard key={call.id} call={call} />
              ))}
            </div>
          )}
          {message.text && <Markdown text={message.text} />}
          {message.error && (
            <p className="flex items-start gap-2 rounded-2xl bg-rose-500/10 px-4 py-3 text-base text-rose-300">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {message.error}
            </p>
          )}
          {idle && (
            <p className="flex items-center gap-1 text-base">
              <span className="animate-dot text-ink-400">Thinking</span>
            </p>
          )}
        </div>

        {(message.usage || (!live && message.text)) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px] text-ink-500">
            {swapped && (
              <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-300 ring-1 ring-amber-500/25">
                <Shuffle className="size-3" />
                asked {message.requestedModel}, served by {message.model}
              </span>
            )}
            {message.usage && (
              <>
                <span>{message.usage.input_tokens} in</span>
                <span>{message.usage.output_tokens} out</span>
                {message.usage.cache_read_tokens > 0 && <span>{message.usage.cache_read_tokens} cached</span>}
              </>
            )}
            {!live && message.text && <CopyButton text={message.text} className="ml-auto" />}
          </div>
        )}
      </div>
    </div>
  );
}

/** Settled messages keep their identity while a new one streams, so only that one renders again. */
const Entry = memo(function Entry({ message }: { message: Message }) {
  return <article>{message.role === "user" ? <UserMessage message={message} /> : <AssistantMessage message={message} />}</article>;
});

/**
 * The conversation, in its own scroller. It follows the answer as it is
 * written until you scroll up to read, and picks it up again at the bottom.
 */
export function MessageList({ messages, onSuggest }: { messages: Message[]; onSuggest?: (prompt: string) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const last = useRef(0);
  const [behind, setBehind] = useState(false);
  const asked = messages.findLast((m) => m.role === "user")?.id;
  const empty = messages.length === 0;

  const toEnd = () => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  // A message of your own always brings you back down.
  useLayoutEffect(() => {
    following.current = true;
    toEnd();
  }, [asked]);

  // The text grows, and so does the keyboard or the approval card below it.
  useEffect(() => {
    if (!scroller.current || !content.current) return;
    const observer = new ResizeObserver(() => {
      if (following.current) toEnd();
    });
    observer.observe(content.current);
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, [empty]);

  if (empty) return <EmptyState onSuggest={onSuggest} />;

  return (
    <div className="relative h-full">
      <div
        ref={scroller}
        onScroll={(event) => {
          const el = event.currentTarget;
          // Only moving up stops it. An event can also arrive after the text has
          // grown or the approval card has taken room: that is not the reader.
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) following.current = true;
          else if (el.scrollTop < last.current) following.current = false;
          last.current = el.scrollTop;
          setBehind(!following.current);
        }}
        className="h-full overflow-y-auto"
      >
        <div ref={content} className="mx-auto max-w-4xl space-y-8 px-5 py-6 sm:px-8">
          {messages.map((message) => (
            <Entry key={message.id} message={message} />
          ))}
        </div>
      </div>
      {behind && (
        <button
          type="button"
          onClick={() => {
            following.current = true;
            toEnd();
          }}
          className="absolute bottom-3 left-1/2 flex min-h-12 -translate-x-1/2 items-center gap-2 rounded-full bg-ink-800 px-5 text-sm text-ink-200 shadow-lg shadow-black/50"
        >
          <ArrowDown className="size-4" /> Latest
        </button>
      )}
    </div>
  );
}
