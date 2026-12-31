import { ArrowDown, CircleAlert } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStatus } from "../../lib/hooks/useStatus";
import type { Message } from "../../lib/types";
import { mark } from "../../lib/voice/marks";
import { atRest, groupsOf, rangeOf, speaking, wordsOf, type Word } from "../../lib/voice/words";
import { Markdown } from "./Markdown";
import { Mouth } from "./Mouth";
import { Doing, Work } from "./Work";

const SUGGESTIONS = ["Come sta il cluster?", "Quali pod sono in crash e perché?", "Cosa è stato deployato oggi?", "Ci sono alert attivi?"];

function EmptyState({ onSuggest }: { onSuggest?: (prompt: string) => void }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-6 sm:px-8">
      <h2 className="font-display text-[2rem] leading-10 font-semibold tracking-[-0.01em] text-balance text-white md:text-5xl md:leading-14 md:tracking-[-0.02em]">
        What should I look at?
      </h2>
      <p className="mt-2 text-base text-ink-300">I read the cluster freely. I only write to Git, and you approve every merge.</p>
      {onSuggest && (
        <ul className="mt-4 divide-y divide-white/8 md:mt-6">
          {SUGGESTIONS.map((prompt) => (
            <li key={prompt}>
              <button type="button" onClick={() => onSuggest(prompt)} className="min-h-14 w-full text-left text-base text-ink-200 transition-colors hover:text-white">
                {prompt}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A long one, such as a brief handed over by another page, is folded. */
const LONG = 220;

function Question({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const folded = text.length > LONG && !open;
  return (
    <div>
      <p className="sr-only">You</p>
      <p className={`text-base whitespace-pre-wrap [overflow-wrap:anywhere] text-ink-400 ${folded ? "line-clamp-3" : ""}`}>{text}</p>
      {text.length > LONG && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="-ml-2 min-h-12 px-2 text-sm text-ink-300 hover:text-white">
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

function Answer({ message, broken }: { message: Message; broken: ReadonlySet<string> }) {
  const text = useRef<HTMLDivElement>(null);
  const live = Boolean(message.streaming);
  // Between two tools he may already have said something: the line below says he goes on.
  const doing = live && (!message.text || message.tools?.some((c) => c.ok === undefined));

  useLayoutEffect(() => {
    if (!text.current || live) return;
    return mark("trouble", wordsOf(text.current, broken).filter((w) => w.trouble).map((w) => rangeOf(w)));
  }, [message.text, live, broken]);

  return (
    <div className="space-y-2">
      <p className="sr-only">Ultron</p>
      {message.text && (
        <div ref={text} data-answer className="voice-answer">
          <Markdown text={message.text} />
        </div>
      )}
      {doing && <Doing message={message} />}
      {message.error && (
        <p className="flex items-start gap-2 rounded-2xl bg-rose-500/10 px-4 py-3 text-base text-rose-300">
          <CircleAlert className="mt-1 size-4 shrink-0" />
          {message.error}
        </p>
      )}
      <Work message={message} />
    </div>
  );
}

/** Settled messages keep their identity while a new one streams, so only that one renders again. */
const Entry = memo(function Entry({ message, broken }: { message: Message; broken: ReadonlySet<string> }) {
  return (
    <article data-id={message.id} className={message.role === "user" ? "pt-6 not-first:border-t not-first:border-white/8" : "pt-2 pb-6"}>
      {message.role === "user" ? <Question text={message.text} /> : <Answer message={message} broken={broken} />}
    </article>
  );
});

/**
 * The conversation: Ultron's mouth, and under it the words, in their own
 * scroller. The mouth says the answer on screen: scroll back and it takes the
 * shape of the older one.
 *
 * The list follows the answer as it is written until you scroll up to read, and
 * picks it up again at the bottom.
 */
export function MessageList({
  messages,
  waiting,
  holding,
  onSuggest,
}: {
  messages: Message[];
  /** A run is suspended on an approval. */
  waiting: boolean;
  /** The approval is being held right now. */
  holding: boolean;
  onSuggest?: (prompt: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const last = useRef(0);
  const [behind, setBehind] = useState(false);
  const [inView, setInView] = useState<string | null>(null);
  const [words, setWords] = useState<Word[]>([]);
  const [picked, setPicked] = useState(-1);
  const { data: status } = useStatus();
  const asked = messages.findLast((m) => m.role === "user")?.id;
  const empty = messages.length === 0;

  // What is down now, by the names an answer would use for it.
  const names = (status?.apps ?? []).filter((a) => a.state === "down").map((a) => a.name.toLowerCase()).sort().join(" ");
  const broken = useMemo<ReadonlySet<string>>(() => new Set(names.split(" ").filter(Boolean)), [names]);

  const answers = messages.filter((m) => m.role === "assistant");
  const newest = answers.at(-1);
  const live = Boolean(newest?.streaming);
  // Asked and not answered yet: nothing to say, and not the answer before.
  const current = live || !behind ? newest : (answers.find((m) => m.id === inView) ?? newest);
  const settled = Boolean(current?.text) && !current?.streaming;

  const toEnd = useCallback(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  // A message of your own always brings you back down.
  useLayoutEffect(() => {
    following.current = true;
    toEnd();
  }, [asked, toEnd]);

  // The text grows, and so does the keyboard or the approval card below it.
  useEffect(() => {
    if (!scroller.current || !content.current) return;
    const observer = new ResizeObserver(() => {
      if (following.current) toEnd();
    });
    observer.observe(content.current);
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, [empty, toEnd]);

  // The mouth says what is on the page, so it is read from there.
  useLayoutEffect(() => {
    const answer = current && content.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(current.id)}"] [data-answer]`);
    setWords(answer ? wordsOf(answer, broken) : []);
    setPicked(-1);
  }, [current?.id, current?.text, current, broken]);

  const groups = useMemo(() => groupsOf(words.length), [words]);
  const slats = useMemo(() => (current?.streaming ? speaking(words) : atRest(words)), [words, current?.streaming]);

  // Under the finger: the word lit, its sentence readable, the rest out of the way.
  useLayoutEffect(() => {
    const group = groups[picked];
    if (!group) return;
    const [first, end] = [words[group[0]], words[group[1] - 1]];
    const sentence = words.filter((w) => w.sentence >= first.sentence && w.sentence <= end.sentence);
    const on = rangeOf(first, end);
    const undo = [mark("rest", [rangeOf(words[0], words[words.length - 1])]), mark("near", [rangeOf(sentence[0], sentence[sentence.length - 1])]), mark("on", [on])];
    const el = scroller.current;
    if (on && el) {
      const [box, frame] = [on.getBoundingClientRect(), el.getBoundingClientRect()];
      const away = box.bottom > frame.bottom - 16 ? box.bottom - frame.bottom + 64 : box.top < frame.top + 16 ? box.top - frame.top - 64 : 0;
      if (away) {
        // Not a reader scrolling away: the answer under the finger stays the same one.
        following.current = false;
        setInView(current?.id ?? null);
        el.scrollTop += away;
      }
    }
    return () => undo.forEach((f) => f());
  }, [picked, groups, words, current?.id]);

  function onScroll(el: HTMLElement) {
    // Only moving up stops it. An event can also arrive after the text has
    // grown or the approval card has taken room: that is not the reader.
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) following.current = true;
    else if (el.scrollTop < last.current) following.current = false;
    last.current = el.scrollTop;
    setBehind(!following.current);
    if (picked >= 0) return;
    // The answer that crosses the upper part of the list is the one being read.
    const line = el.getBoundingClientRect().top + el.clientHeight * 0.4;
    const reading = [...(content.current?.querySelectorAll<HTMLElement>("[data-answer]") ?? [])].findLast((a) => a.getBoundingClientRect().top < line);
    setInView(reading?.closest<HTMLElement>("[data-id]")?.dataset.id ?? null);
  }

  const steps = newest?.tools?.filter((c) => c.ok !== undefined).length ?? 0;
  const glow = waiting ? 1.5 : live ? (newest?.text ? 1.5 : 0.35 + 1 - 0.7 ** steps) : slats.some((s) => s.red) ? 0.75 : 0.35;

  return (
    <div className="flex h-full flex-col">
      <Mouth
        slats={slats}
        open={words.length > 0}
        glow={glow}
        holding={holding}
        picked={picked}
        onPick={setPicked}
        wordsAt={settled && words.length > 0 ? (i) => words.slice(...(groups[i] ?? [0, 0])).map((w) => w.text).join(" ") : undefined}
        className={`voice-stage ${waiting ? "voice-stage-low" : ""}`}
      />
      <div className="relative min-h-0 flex-1">
        {/* The words pass under his chin rather than being cut there. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-linear-to-b from-ink-950 to-transparent" />
        <div ref={scroller} onScroll={(event) => onScroll(event.currentTarget)} className="h-full overflow-y-auto">
          {empty ? (
            <EmptyState onSuggest={onSuggest} />
          ) : (
            <div ref={content} className="mx-auto max-w-3xl px-5 pb-2 sm:px-8">
              {messages.map((message) => (
                <Entry key={message.id} message={message} broken={broken} />
              ))}
            </div>
          )}
        </div>
        {behind && !empty && (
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
    </div>
  );
}
