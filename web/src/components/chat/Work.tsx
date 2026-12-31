import { Shuffle } from "lucide-react";
import { useState } from "react";
import type { Message, ToolCallView } from "../../lib/types";
import { CopyButton } from "./CopyButton";
import { ToolCallCard } from "./ToolCallCard";

/** What people call the systems behind a tool's prefix. */
const SYSTEM: Record<string, string> = {
  alertmanager: "the alerts",
  argocd: "ArgoCD",
  ghcr: "the images",
  github: "GitHub",
  k8s: "Kubernetes",
  loki: "the logs",
  prometheus: "the metrics",
};
const systemOf = (call: ToolCallView) => {
  const prefix = call.name.split("__")[0];
  return SYSTEM[prefix] ?? prefix;
};

/** What he is doing right now, in a line. */
export function Doing({ message }: { message: Message }) {
  const call = message.tools?.findLast((c) => c.ok === undefined);
  return (
    <p role="status" className="flex min-h-8 items-center gap-3 text-base text-ink-400">
      <span aria-hidden className="size-2 animate-dot rounded-full bg-ultron-500" />
      {call ? `${call.risk === "read" ? "Reading" : "Working on"} ${systemOf(call)}` : "Thinking"}
    </p>
  );
}

const things = (n: number) => (n === 1 ? "1 thing" : `${n} things`);

/** What went through; what did not is counted apart, in red. */
function summaryOf(calls: ToolCallView[]): string {
  const done = calls.filter((c) => c.ok);
  const reads = done.filter((c) => c.risk === "read").length;
  const changes = done.length - reads;
  return [reads && `${things(reads)} read`, changes && `${things(changes)} done`].filter(Boolean).join(", ");
}

/** Under an answer: what it took, folded away until asked for. */
export function Work({ message }: { message: Message }) {
  const [open, setOpen] = useState(false);
  const calls = message.tools ?? [];
  const failed = calls.filter((c) => c.ok === false).length;
  const thinking = message.thinking?.trim();
  const swapped = message.requestedModel && message.model && message.requestedModel !== message.model;
  const summary = summaryOf(calls);
  const something = calls.length > 0 || Boolean(thinking) || Boolean(message.usage);

  return (
    <div>
      {swapped && (
        <p className="flex items-center gap-2 text-sm text-amber-300">
          <Shuffle className="size-4 shrink-0" /> {message.model} answered in place of {message.requestedModel}.
        </p>
      )}
      <div className="flex items-center gap-4">
        {something && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="-ml-2 min-h-12 rounded-full px-2 text-left text-sm text-ink-400 hover:text-white">
            {summary || (failed ? "" : thinking ? "Reasoning" : "Details")}
            {failed > 0 && (
              <span className="text-rose-300">
                {summary && ", "}
                {failed} failed
              </span>
            )}
            <span aria-hidden className={`ml-2 inline-block size-1.5 border-r-[1.5px] border-b-[1.5px] border-current transition-transform ${open ? "translate-y-0.5 rotate-225" : "-translate-y-0.5 rotate-45"}`} />
          </button>
        )}
        {!message.streaming && message.text && <CopyButton text={message.text} className="ml-auto min-h-12 px-2" />}
      </div>
      {open && (
        <div className="space-y-4 pb-2">
          {calls.length > 0 && (
            <div className="space-y-1">
              {calls.map((call) => (
                <ToolCallCard key={call.id} call={call} />
              ))}
            </div>
          )}
          {thinking && (
            <div>
              <h3 className="text-sm font-medium text-ink-200">Reasoning</h3>
              <p className="mt-1 text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere] text-ink-400">{thinking}</p>
            </div>
          )}
          {message.usage && (
            <p className="text-sm text-ink-400">
              {message.model && `${message.model}, `}
              {message.usage.input_tokens} tokens in, {message.usage.output_tokens} out
              {message.usage.cache_read_tokens > 0 && `, ${message.usage.cache_read_tokens} cached`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
