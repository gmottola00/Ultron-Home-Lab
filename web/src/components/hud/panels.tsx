import type { ReactNode } from "react";
import type { Tone } from "../../lib/console/derive";
import type { Topic } from "../../lib/console/learn";
import { Learn } from "../ui/primitives";
import { GlowDot } from "./marks";

/**
 * The frames, from loudest to quietest:
 *
 * - `HudCard`: a panel with a bigger title. The page's main subjects (a node, an app, the alert list).
 * - `AlertPanel`: warmed by its tone, rose for broken and amber for "look at this". Only when something is.
 * - `HudPanel`: a plain bordered panel with a heading. Side columns and everything else.
 * - `ToneCard`: a small card inside a list, framed by its own tone.
 */

/** Frame classes per tone. Anything not bad or warn gets the quiet surface. */
const ALARM = {
  bad: { card: "panel panel-bad", header: "border-white/6", title: "text-rose-300" },
  warn: { card: "panel panel-warn", header: "border-white/6", title: "text-amber-300" },
};
const QUIET = { card: "panel", header: "border-white/6" };

export type AlarmTone = keyof typeof ALARM;

/** A panel heading: the title, a note and any controls on the right. */
export function HudHeading({ title, note, actions }: { title: string; note?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex min-w-0 items-center gap-2.5 border-b border-white/6 px-4 py-4 sm:px-6">
      <h3 className="font-display text-xl leading-6 font-semibold whitespace-nowrap text-white first-letter:uppercase">{title}</h3>
      {(note !== undefined || actions) && (
        <span className="ml-auto flex min-w-0 items-center gap-3 text-sm text-ink-400">
          {note}
          {actions}
        </span>
      )}
    </header>
  );
}

interface PanelProps {
  title: string;
  note?: ReactNode;
  actions?: ReactNode;
  /** Shows the matching lesson under the heading while learn mode is on. */
  topic?: Topic;
  /** No inner padding: for tables and lists that bring their own. */
  flush?: boolean;
  children: ReactNode;
}

/** The everyday panel. */
export function HudPanel({ title, note, actions, topic, flush = false, children }: PanelProps) {
  return (
    <section className="panel min-w-0 overflow-hidden">
      <HudHeading title={title} note={note} actions={actions} />
      {topic && <Learn topic={topic} className="mx-4 mt-3 sm:mx-5" />}
      <div className={flush ? "" : "px-4 py-4 sm:px-6"}>{children}</div>
    </section>
  );
}

/**
 * A panel that is sounding an alarm. Use it only while there is something in
 * it: when the list empties, render a `HudPanel` instead, so colour on screen
 * always means something is wrong.
 */
export function AlertPanel({
  tone,
  title,
  note,
  topic,
  pulse = false,
  flush = false,
  children,
}: PanelProps & { tone: AlarmTone; pulse?: boolean }) {
  const frame = ALARM[tone];
  return (
    <section className={`${frame.card} min-w-0`}>
      <header className={`flex items-center gap-2.5 border-b px-4 py-4 sm:px-6 ${frame.header}`}>
        <GlowDot tone={tone} pulse={pulse} />
        <h3 className={`font-display text-xl leading-6 font-semibold whitespace-nowrap first-letter:uppercase ${frame.title}`}>{title}</h3>
        {note !== undefined && <span className={`ml-auto text-sm ${frame.title}`}>{note}</span>}
      </header>
      {topic && <Learn topic={topic} className="mx-4 mt-3 sm:mx-5" />}
      <div className={flush ? "" : "px-4 py-4 sm:px-6"}>{children}</div>
    </section>
  );
}

/**
 * The page's main subject: a panel with a header that reads
 * `eyebrow  title  note ……… status`. The body brings its own padding.
 */
export function HudCard({
  eyebrow,
  title,
  note,
  status,
  children,
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  note?: ReactNode;
  status?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel min-w-0">
      <header className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1 px-4 pt-4 pb-1 sm:px-6">
        <span className="text-[13px] whitespace-nowrap text-ink-500 first-letter:uppercase">{eyebrow}</span>
        <h3 className="font-display text-2xl leading-8 font-semibold [overflow-wrap:anywhere] text-white">{title}</h3>
        {note !== undefined && <span className="min-w-0 text-sm text-ink-400">{note}</span>}
        {status && <span className="ml-auto flex items-center gap-2">{status}</span>}
      </header>
      {children}
    </section>
  );
}

/** A card inside a list, framed by its tone: alarm when bad, caution when warn, quiet otherwise. */
export function ToneCard({
  tone,
  header,
  children,
  as: Tag = "div",
  className = "",
}: {
  tone: Tone;
  header: ReactNode;
  children: ReactNode;
  as?: "div" | "li";
  className?: string;
}) {
  const frame = tone === "bad" || tone === "warn" ? ALARM[tone] : QUIET;
  return (
    <Tag className={`${frame.card} ${className}`}>
      <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b px-4 py-2.5 ${frame.header}`}>{header}</div>
      {children}
    </Tag>
  );
}

/** The quiet stand-in text inside an empty panel. */
export function Quiet({ children }: { children: ReactNode }) {
  return <p className="text-xs text-ink-500">{children}</p>;
}
