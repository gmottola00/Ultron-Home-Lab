import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { recall, remember } from "../../lib/cache";
import { damage, heat, HOURS, lastHours, NOW, plateApps, plateSeeds, words } from "../../lib/console/mask";
import type { Problem, StatusHistory, StatusView } from "../../lib/console/types";
import { createMask, type MaskRenderer } from "../../lib/mask/renderer";
import { href } from "../../lib/route";
import { ActionButton, ActionLink, HudButton } from "../hud";
import { EyeScene } from "../shell/EyeScene";

/** Where the mouth answers a finger, in face coordinates: a little more than what is drawn. */
const inMouth = (x: number, y: number) => Math.abs(y + 0.67) < 0.13 && Math.abs(x) < 0.52;
const slotAt = (x: number) => Math.min(NOW, Math.max(0, Math.floor(((x + 0.43) / 0.86) * HOURS)));
const REWOUND = "mask-rewound";

/**
 * The answer to "is everything fine?" as Ultron's own face. Each plate is an
 * app: a lost one goes dark in a red seam. The mouth is the last 24 hours:
 * sliding along it puts the face back as it was in that hour.
 */
export function MaskHero({
  status,
  failed,
  history,
  main,
  actions,
  stamp,
  refresh,
}: {
  status: StatusView | null;
  /** The last request failed: what is shown can no longer be confirmed. */
  failed: boolean;
  history: StatusHistory | null;
  main: Problem | undefined;
  actions: (problem: Problem) => ReactNode;
  stamp: ReactNode;
  refresh: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const mask = useRef<MaskRenderer | null>(null);
  const [drawn, setDrawn] = useState(true);
  /** By namespace, so a refresh that adds an app does not move the choice. */
  const [picked, setPicked] = useState<string | null>(null);
  const [hour, setHour] = useState(NOW);
  const [rewound, setRewound] = useState(() => Boolean(recall<boolean>(REWOUND)));
  const drag = useRef<{ mouth: boolean; hour: number } | null>(null);

  const apps = useMemo(() => plateApps(status), [status]);
  const seeds = useMemo(() => plateSeeds(apps.length), [apps.length]);
  // Recomputed with every status poll, so the slots move on when the hour turns.
  const hours = useMemo(() => lastHours(history, status ? Date.parse(status.fetched_at) : undefined), [history, status]);
  const slots = useMemo(() => heat(hours, status), [hours, status]);
  const rewindable = hours.some((h, i) => i < NOW && h.known);
  const past = hour < NOW ? hours[hour] : null;
  const selected = past ? -1 : apps.findIndex((a) => a.namespace === picked);
  const app = apps[selected] ?? null;
  const said = words(status, failed, app, past);
  const problem = past ? undefined : app ? said.problem : main;

  useEffect(() => {
    if (!stage.current) return;
    mask.current = createMask(stage.current);
    setDrawn(Boolean(mask.current));
    return () => {
      mask.current?.destroy();
      mask.current = null;
    };
  }, []);

  useEffect(() => {
    mask.current?.set({
      seeds,
      damage: damage(apps, past),
      heat: slots,
      selected,
      hour: past ? hour : -1,
      // Data we can no longer confirm must not look alive.
      eyes: !status || failed ? 0.08 : status.problems.length ? 1 : 0.72,
    });
  }, [apps, seeds, slots, selected, past, hour, status, failed]);

  function rewind(to: number) {
    setPicked(null);
    setHour(to);
    if (to < NOW && !rewound) {
      remember(REWOUND, true);
      setRewound(true);
    }
  }
  function pick(namespace: string | null) {
    setHour(NOW);
    setPicked(namespace);
  }

  function onPointerDown(event: PointerEvent) {
    const found = mask.current?.at(event.clientX, event.clientY);
    if (!found) return;
    const mouth = rewindable && inMouth(...found);
    drag.current = { mouth, hour };
    event.currentTarget.setPointerCapture(event.pointerId);
    mask.current?.aim(...found);
    if (mouth) rewind(slotAt(found[0]));
  }
  function onPointerMove(event: PointerEvent) {
    const found = drag.current && mask.current?.at(event.clientX, event.clientY);
    if (!found) return;
    mask.current?.aim(...found);
    if (drag.current?.mouth) rewind(slotAt(found[0]));
  }
  function onPointerUp(event: PointerEvent) {
    const found = mask.current?.at(event.clientX, event.clientY);
    if (found && drag.current && !drag.current.mouth) {
      const [x, y] = found;
      const near = seeds.map(([sx, sy], i) => [Math.hypot((x - sx) * 1.1, y - sy), i]).sort((a, b) => a[0] - b[0])[0];
      const namespace = near && Math.abs(x) < 0.85 ? apps[near[1]].namespace : null;
      pick(namespace === picked ? null : namespace);
    }
    release();
  }
  function release() {
    drag.current = null;
    mask.current?.aim(0, 0);
  }
  /** The finger was scrolling the page after all: nothing was chosen. */
  function onPointerCancel() {
    if (drag.current?.mouth) setHour(drag.current.hour);
    release();
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (event.key === "Escape") pick(null);
    if (!step) return;
    event.preventDefault();
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (rewindable) rewind(Math.min(NOW, Math.max(0, hour + step)));
    } else if (apps.length) {
      const from = selected < 0 && step < 0 ? 0 : selected;
      pick(apps[(from + step + apps.length) % apps.length].namespace);
    }
  }

  return (
    <section className="relative flex h-[max(36rem,100%)] flex-col md:h-[clamp(36rem,100%,60rem)] md:flex-row-reverse">
      <div className="absolute top-[max(env(safe-area-inset-top),0.5rem)] right-3 z-10 rounded-full bg-ink-950/60 md:right-8">{refresh}</div>
      <div
        ref={stage}
        role="slider"
        tabIndex={0}
        aria-label="The lab. Left and right for the last 24 hours, up and down for the apps"
        aria-valuemin={0}
        aria-valuemax={NOW}
        aria-valuenow={hour}
        aria-valuetext={`${said.title} ${said.text}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onKeyDown={onKeyDown}
        className="relative min-h-0 flex-1 cursor-pointer touch-pan-y overflow-hidden bg-ink-950 -outline-offset-4 select-none"
      >
        {!drawn && (
          <EyeScene
            pods={status?.counts.pods ?? 48}
            unwell={status?.counts.unhealthy_pods ?? 0}
            awake={Boolean(status) && !failed}
            className="absolute top-1/2 left-1/2 size-[22rem] -translate-1/2 md:size-[36rem]"
          />
        )}
      </div>
      <div className="relative px-5 pt-2 pb-4 sm:px-8 md:w-[32rem] md:self-center md:pr-0 md:pl-12">
        <header className="min-h-28 md:min-h-60">
          <h1
            aria-live="polite"
            className="font-display text-[2rem] leading-10 font-semibold tracking-[-0.01em] text-balance [overflow-wrap:anywhere] text-white md:text-7xl md:leading-18 md:tracking-[-0.03em]"
          >
            {said.title}
          </h1>
          <p className="mt-1 line-clamp-3 text-base leading-6 [overflow-wrap:anywhere] text-ink-200 md:mt-4 md:line-clamp-4 md:text-xl md:leading-8">
            {said.text}
          </p>
          <p className="mt-1 flex flex-wrap gap-x-4 text-sm leading-6 text-ink-400 md:mt-2">
            {!past && stamp}
            {drawn && rewindable && !rewound && !app && <span>Slide the mouth to rewind the day.</span>}
          </p>
        </header>
        <div className="mt-3 flex min-h-12 flex-col gap-2 md:mt-6">
          {problem ? (
            actions(problem)
          ) : (
            <div className="flex gap-2 *:flex-1 sm:*:flex-none">
              {app && <ActionLink href={href("cluster", "apps", app.namespace)}>Open app</ActionLink>}
              {past || app ? (
                <ActionButton onClick={() => pick(null)}>{past ? "Back to now" : "Back"}</ActionButton>
              ) : (
                status && <ActionLink href={href("jarvis")}>Ask Ultron</ActionLink>
              )}
            </div>
          )}
        </div>
        {problem && app && (
          <HudButton onClick={() => pick(null)} className="absolute -top-12 right-5 min-h-12! bg-ink-900 md:top-auto md:right-auto md:-bottom-12 md:left-12">
            Back
          </HudButton>
        )}
      </div>
    </section>
  );
}
