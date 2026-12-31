import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { consoleApi } from "../../lib/console/api";
import type { Entry } from "../../lib/console/apps";
import { amount, sentence } from "../../lib/console/spine";
import type { AppDelivery, Problem, SpineApp } from "../../lib/console/types";
import { shortSha } from "../../lib/format";
import { askJarvis } from "../../lib/handoff";
import { href } from "../../lib/route";
import { ActionButton, ActionLink } from "../hud";

const checkUp = (namespace: string) =>
  `Check the app in namespace ${namespace}: its pods and restarts, the recent logs, what it uses and whether the newest build is deployed. Tell me in a few lines whether anything needs doing.`;

/** One app: how it is, what to do about it, and its pods. The rest is one tap further. */
export function AppPanel({ app, entry, delivery, problem }: { app: SpineApp; entry?: Entry; delivery?: AppDelivery; problem?: Problem }) {
  const [asking, setAsking] = useState(false);
  const page = (tab: string) => href("cluster", "apps", app.namespace, tab);
  const well = app.state === "ok";

  async function ask() {
    setAsking(true);
    // The playbook of the problem when there is one; a general check otherwise, also if it is gone by now.
    const prompt = problem ? await consoleApi.statusBrief(problem).then((b) => b.prompt, () => checkUp(app.namespace)) : checkUp(app.namespace);
    setAsking(false);
    askJarvis(prompt);
  }

  const askButton = (
    <ActionButton look={well ? "quiet" : "primary"} onClick={() => void ask()} disabled={asking}>
      {asking ? "Preparing…" : "Ask Ultron"}
    </ActionButton>
  );
  const facts = [
    ...(delivery?.components ?? []).map((c) => ({ name: "Version", value: `${c.component.replace(`${app.namespace}-`, "")} ${shortSha(c.running_tag || c.git_tag)}`, to: page("delivery") })),
    ...(entry?.host ? [{ name: "Address", value: entry.host, to: page("map") }] : []),
    { name: "Events", value: "What happened here", to: page("events") },
  ];

  return (
    <div>
      <h2 className="font-display text-5xl leading-12 font-semibold tracking-[-0.02em] [overflow-wrap:anywhere] text-white">{app.name}</h2>
      <p className="mt-2 text-base leading-6 [overflow-wrap:anywhere] text-ink-200">{sentence(app, entry)}</p>
      <div className="mt-6 mb-4 flex gap-3 *:flex-1">
        {well && entry?.url ? (
          <ActionLink look="primary" href={entry.url} target="_blank" rel="noreferrer">
            Open app
          </ActionLink>
        ) : (
          askButton
        )}
        <ActionLink href={page("logs")}>See logs</ActionLink>
      </div>
      <ul className="divide-y divide-white/8 border-t border-white/8">
        {app.parts.map((pod) => (
          <li key={pod.name}>
            <a href={page("pods")} className="flex min-h-14 items-center justify-between gap-4 py-2">
              <span className="min-w-0">
                <span className="block truncate text-base leading-5 font-medium text-white">{pod.part}</span>
                <span className={`block text-sm leading-5 ${pod.state === "bad" ? "text-rose-300" : "text-ink-400"}`}>
                  {pod.state === "ok" ? "Running" : pod.state === "starting" ? `Starting, ${pod.reason}` : pod.reason}
                  {pod.restarts > 0 && `, ${pod.restarts} restart${pod.restarts > 1 ? "s" : ""}`}
                </span>
              </span>
              {pod.memory_bytes !== null && (
                <span className="shrink-0 text-right">
                  <span className="block font-display text-xl leading-5 font-semibold text-white tabular-nums">{amount(pod.memory_bytes, "memory")}</span>
                  {pod.cpu_milli !== null && <span className="block text-sm leading-5 text-ink-400">{amount(pod.cpu_milli, "cpu")} of a core</span>}
                </span>
              )}
            </a>
          </li>
        ))}
        {facts.map((fact) => (
          <li key={fact.name + fact.value}>
            <a href={fact.to} className="flex min-h-14 items-center gap-4">
              <span className="shrink-0 text-sm text-ink-400">{fact.name}</span>
              <span className="min-w-0 flex-1 truncate text-right">{fact.value}</span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-500" />
            </a>
          </li>
        ))}
      </ul>
      {well && entry?.url && <div className="mt-4 *:w-full">{askButton}</div>}
    </div>
  );
}
