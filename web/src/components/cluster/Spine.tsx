import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { consoleApi } from "../../lib/console/api";
import { appNamespace, clusterEntries } from "../../lib/console/apps";
import { kubectl } from "../../lib/console/kubectl";
import { plural } from "../../lib/console/projects";
import { amount, inOrder, lineOf, longest, ribs, summary, total, type Measure } from "../../lib/console/spine";
import type { ClusterView, SpineApp } from "../../lib/console/types";
import { useDelivery } from "../../lib/hooks/useDelivery";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import { usePolling } from "../../lib/hooks/usePolling";
import { useStatus } from "../../lib/hooks/useStatus";
import { href } from "../../lib/route";
import { createSpine, RIBS, type SpineRenderer } from "../../lib/spine/renderer";
import { LiveStamp, RefreshButton } from "../hud";
import { ErrorNote, Learn, LearnCommand } from "../ui/primitives";
import { TONE } from "../ui/tone";
import { AppPanel } from "./AppPanel";

const CLUSTER_MS = 15_000;
const NETWORK_MS = 30_000;

/** The platform hangs lower and smaller: its heading sits in this gap. */
const GAP = { before: 40, after: 72 };
/** How far below the vertebra on its own the words begin. */
const UNDER = 124;

/** Keeps an empty line as tall as a full one, so the two sides of a row stay level. */
const NBSP = "\u00a0";

/** Where the list was scrolled to, so coming back from an app lands on its row. */
let scrolled = 0;

interface Row {
  app: SpineApp;
  top: number;
  height: number;
}

function rowsOf(view: ClusterView | null, wide: boolean) {
  const { apps, platform } = inOrder(view);
  const rows: Row[] = [];
  let top = 0;
  const add = (app: SpineApp, height: number) => {
    rows.push({ app, top, height });
    top += height;
  };
  for (const app of apps) add(app, wide ? 96 : 104);
  const heading = apps.length ? top + GAP.before : 0;
  if (platform.length) top = apps.length ? heading + GAP.after : 0;
  for (const app of platform) add(app, wide ? 80 : 88);
  return { rows, heading: apps.length && platform.length ? heading : null, height: top };
}

/**
 * The lab as a spine. Every app is a vertebra and every pod a pair of ribs, as
 * long as the memory or the processor it takes; an app that is lost slips out of
 * line and bares the red cord. Below the apps hangs what they stand on.
 *
 * A tap gives the app the page on a phone, and the side panel on a computer.
 */
export function Spine({ selected }: { selected?: string }) {
  const wide = useMediaQuery("(min-width: 64rem)");
  const cluster = usePolling(consoleApi.cluster, CLUSTER_MS, null, { cache: "cluster" });
  const network = usePolling(() => consoleApi.network(), NETWORK_MS, null, { cache: "network" });
  const delivery = useDelivery();
  const { data: status } = useStatus();
  const [measure, setMeasure] = useState<Measure>("memory");
  const [pressed, setPressed] = useState<string | null>(null);

  const view = cluster.data;
  const { rows, heading, height } = useMemo(() => rowsOf(view, wide), [view, wide]);
  // Both, or neither: half an answer would call healthy apps untracked.
  const entries = useMemo(
    () => new Map(network.data && delivery.data ? clusterEntries(network.data, delivery.data.apps).map((e) => [e.name, e]) : []),
    [network.data, delivery.data],
  );
  const asked = selected ? rows.find((r) => r.app.namespace === selected || r.app.name === selected)?.app : undefined;
  const chosen = asked ?? (wide && !selected ? rows[0]?.app : undefined);
  /** On a phone the app that was tapped takes the page. */
  const alone = wide ? undefined : asked;
  const single = !wide && Boolean(selected);

  const scroller = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const space = useRef<HTMLDivElement>(null);
  const spine = useRef<SpineRenderer | null>(null);

  const place = useCallback(() => {
    const host = stage.current;
    const view_ = scroller.current;
    if (!host || !view_ || !spine.current) return;
    const top = list.current?.offsetTop ?? 0;
    const width = list.current?.offsetWidth ?? host.clientWidth;
    // Ribs stop short of the edge of a phone, and of the names on a computer.
    const reach = width / 2 - (wide ? 88 : 26);
    const max = longest(view, measure);
    const own = space.current ? space.current.offsetTop + space.current.offsetHeight - UNDER : 0;
    const at = rows.findIndex((r) => r.app === alone);
    spine.current.set({
      width,
      height: single ? view_.clientHeight : top + height + 48,
      x: width / 2,
      reach,
      alive: cluster.error ? 0.25 : 1,
      joined: !single,
      cord: single ? [-60, own + UNDER - 4] : [top - 24, top + height + 24],
      vertebrae: rows.map(({ app, top: y }, i) => {
        const me = app === alone;
        const size = me ? 1.9 : app.platform ? 0.8 : 1;
        return {
          id: app.namespace,
          y: single ? (me ? own : i < at ? -240 : view_.clientHeight + 240) : top + y + (app.platform ? 28 : 34),
          size,
          ribs: ribs(app, measure, max, RIBS).map((share) => share * (reach - 40 * (me ? 1.9 : 1))),
          lost: app.state === "down" ? 1 : app.state === "hurt" ? 0.45 : 0,
          lit: pressed === app.namespace || (wide && chosen === app) ? 1 : 0,
          open: me ? 1 : 0,
        };
      }),
    });
    const box = host.getBoundingClientRect();
    const frame = view_.getBoundingClientRect();
    spine.current.look(single ? view_.clientHeight / 2 : frame.top - box.top + frame.height / 2);
  }, [rows, height, view, measure, wide, alone, single, chosen, pressed, cluster.error]);
  const latest = useRef(place);
  latest.current = place;

  useLayoutEffect(() => {
    const host = stage.current;
    const view_ = scroller.current;
    if (!host || !view_) return;
    const made = createSpine(host);
    spine.current = made;
    if (!made) return;
    const again = () => latest.current();
    const observer = new ResizeObserver(again);
    observer.observe(host);
    observer.observe(view_);
    const lean = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const box = host.getBoundingClientRect();
      made.lean(Math.min(1, Math.max(-1, ((event.clientX - box.left) / box.width - 0.35) * 1.6)));
    };
    view_.addEventListener("pointermove", lean);
    return () => {
      observer.disconnect();
      view_.removeEventListener("pointermove", lean);
      made.destroy();
      spine.current = null;
    };
  }, []);

  // The list and the app share the scroller: keep the spine where it is on screen as they trade places.
  const was = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    const view_ = scroller.current;
    if (!view_ || was.current === single) return;
    if (single) {
      view_.scrollTop = 0;
      if (was.current !== null) spine.current?.shift(-scrolled);
    } else {
      view_.scrollTop = scrolled;
      if (was.current !== null) spine.current?.shift(view_.scrollTop);
    }
    was.current = single;
    // The first answer gives the list its height, and only then can it scroll.
    if (!single && !view) was.current = null;
  }, [single, view]);
  useLayoutEffect(place, [place]);

  function onScroll() {
    if (!single && was.current === false && scroller.current) scrolled = scroller.current.scrollTop;
    latest.current();
  }

  const said = view ? summary(view, measure) : null;
  const errors = { ...(view?.errors ?? {}), ...(cluster.error ? { cluster: cluster.error } : {}) };
  const refresh = () => [cluster, network, delivery].forEach((p) => p.refresh());
  const panel = chosen && (
    <AppPanel
      key={chosen.namespace}
      app={chosen}
      entry={entries.get(chosen.namespace)}
      delivery={delivery.data?.apps.find((a) => appNamespace(a) === chosen.namespace && a.components.length > 0)}
      problem={status?.problems.find((p) => p.namespace === chosen.namespace && p.investigable)}
    />
  );

  return (
    <div ref={scroller} onScroll={onScroll} className="h-full overflow-x-hidden overflow-y-auto bg-ink-950">
      <div className="relative mx-auto max-w-[76rem]">
        <div ref={stage} className="relative isolate">
          {single ? (
            <>
              <a
                href={href("cluster")}
                aria-label="Back to the cluster"
                className="absolute top-[max(env(safe-area-inset-top),0.5rem)] left-2 z-10 grid size-12 place-items-center rounded-full text-ink-200"
              >
                <ChevronLeft className="size-6" />
              </a>
              <div ref={space} style={{ height: "calc(env(safe-area-inset-top) + 17.5rem)" }} />
              <div className="relative px-5 pb-8 sm:px-8">
                {panel}
                {!asked && (
                  <p className="text-base text-ink-300">
                    {view ? (
                      <>
                        Nothing runs in {selected}.{" "}
                        <a className="underline underline-offset-4" href={href("cluster", "apps", selected, "events")}>
                          Its events
                        </a>
                      </>
                    ) : (
                      (cluster.error ?? "Asking the cluster")
                    )}
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <header className="relative flex flex-wrap items-center justify-between gap-x-4 px-5 pt-[max(env(safe-area-inset-top),1rem)] sm:px-8 md:pt-10">
                <h1 className="font-display text-5xl leading-14 font-semibold tracking-[-0.02em] text-white md:text-7xl md:leading-18">Cluster</h1>
                <Measures value={measure} onChange={setMeasure} />
                <p role="status" className="mt-2 w-full text-xl leading-8 text-balance text-ink-200">
                  {said?.trouble && <span className="text-rose-300">{said.trouble} </span>}
                  {said ? said.rest : cluster.error ? "The cluster does not answer." : "Asking the cluster"}
                </p>
              </header>
              <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-8 lg:pr-8">
                <div>
                  <div ref={list} className="relative mt-4" style={{ height }}>
                    {heading !== null && (
                      <div className="absolute inset-x-0 flex items-baseline justify-between px-5 sm:px-8" style={{ top: heading }}>
                        <h2 className="font-display text-2xl leading-8 font-semibold text-white">What they stand on</h2>
                      </div>
                    )}
                    <ul>
                      {rows.map((row) => (
                        <AppRow
                          key={row.app.namespace}
                          row={row}
                          measure={measure}
                          current={wide && chosen === row.app}
                          line={lineOf(row.app, entries.get(row.app.namespace))}
                          onPress={setPressed}
                        />
                      ))}
                    </ul>
                  </div>
                  <div className="relative space-y-4 px-5 pt-8 pb-8 sm:px-8">
                    {Object.keys(errors).length > 0 && (
                      <div className="space-y-2">
                        <p className="text-sm text-ink-400">These did not answer, so something may be missing:</p>
                        <ErrorNote errors={errors} />
                      </div>
                    )}
                    {view && !view.measured && !view.errors.prometheus && (
                      <p className="text-sm text-ink-400">Nobody measures what the pods use, so all the ribs are short.</p>
                    )}
                    <Learn topic="ingress" />
                    <LearnCommand command={kubectl.apps()} />
                    <Closer view={view} gpu={status?.counts.gpu_up ?? null} />
                    <div className="flex items-center justify-between">
                      <LiveStamp error={Boolean(cluster.error)} every={CLUSTER_MS} at={view?.fetched_at} />
                      <RefreshButton onClick={refresh} refreshing={cluster.refreshing} />
                    </div>
                  </div>
                </div>
                {wide && <aside className="sticky top-12 mt-12 self-start pb-12">{panel}</aside>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Measures({ value, onChange }: { value: Measure; onChange: (to: Measure) => void }) {
  const options: [Measure, string][] = [
    ["memory", "Memory"],
    ["cpu", "Processor"],
  ];
  return (
    <div role="group" aria-label="What the ribs measure" className="flex rounded-full bg-ink-900 inset-ring inset-ring-white/10">
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`min-h-12 rounded-full px-4 text-sm font-medium transition-colors ${value === id ? "bg-white/12 text-white" : "text-ink-400 hover:text-ink-200"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function AppRow({
  row: { app, top, height },
  measure,
  current,
  line,
  onPress,
}: {
  row: Row;
  measure: Measure;
  current: boolean;
  line: ReturnType<typeof lineOf>;
  onPress: (namespace: string | null) => void;
}) {
  const text = app.platform ? "text-xl text-ink-200" : "text-2xl text-white";
  const release = () => onPress(null);
  return (
    <li>
      {current && <span aria-hidden className="absolute inset-x-3 -z-10 rounded-2xl bg-white/5" style={{ top, height: height + 8 }} />}
      <a
        href={href("cluster", "apps", app.namespace)}
        aria-current={current ? "true" : undefined}
        onPointerDown={() => onPress(app.namespace)}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={release}
        className="absolute inset-x-0 flex items-end justify-between px-5 pb-1 -outline-offset-2 sm:px-8"
        style={{ top, height }}
      >
        <span className="w-[calc(50%-2rem)]">
          <span className={`block truncate font-display leading-6 font-semibold ${text}`}>{app.name}</span>
          <span className={`block truncate text-sm leading-5 ${line.tone === "idle" ? "text-ink-400" : TONE[line.tone].text}`}>{line.text || NBSP}</span>
        </span>
        <span className="w-[calc(50%-2rem)] text-right">
          <span className={`block font-display leading-6 font-semibold tabular-nums ${text}`}>{app.state === "down" ? "" : amount(total(app, measure), measure)}</span>
          <span className="block text-sm leading-5 text-ink-400">{app.platform ? plural(app.pods, "pod") : NBSP}</span>
        </span>
      </a>
    </li>
  );
}

/** Today's tables, one tap away. */
function Closer({ view, gpu }: { view: ClusterView | null; gpu: boolean | null }) {
  const pods = (view?.apps ?? []).reduce((n, a) => n + a.pods, 0);
  const ready = (view?.apps ?? []).reduce((n, a) => n + a.pods_ready, 0);
  const machine = view?.machine;
  const links: { name: string; line: ReactNode; to: string }[] = [
    { name: "Machine", line: machine?.nodes ? machine.name || plural(machine.nodes, "node") : "", to: href("cluster", "nodes") },
    { name: "Pods", line: pods ? (ready === pods ? `${pods}, all ready` : `${ready} of ${pods} ready`) : "", to: href("cluster", "pods") },
    { name: "Workloads", line: "What keeps the pods alive", to: href("cluster", "workloads") },
    { name: "Network", line: "Addresses and where they lead", to: href("cluster", "network") },
    { name: "Events", line: "The latest from Kubernetes", to: href("cluster", "events") },
    ...(gpu === null ? [] : [{ name: "Local models", line: gpu ? "The GPU is on" : "The GPU is off", to: href("settings") }]),
  ];
  return (
    <nav aria-label="Look closer">
      <h2 className="font-display text-2xl leading-8 font-semibold text-white">Look closer</h2>
      <ul className="mt-2 divide-y divide-white/8">
        {links.map((link) => (
          <li key={link.name}>
            <a href={link.to} className="flex min-h-14 items-center gap-4">
              <span className="w-28 shrink-0">{link.name}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-ink-400">{link.line}</span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-500" />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
