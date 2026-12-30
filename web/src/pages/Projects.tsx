import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { ActionButton, ActionLink, HudPage, ListSkeleton, LiveStamp, RefreshButton } from "../components/hud";
import { ErrorNote } from "../components/ui/primitives";
import { byUrgency, plural, projectsApi, PROJECTS_MS, projectWord, summary, useProjects, wireOf, type ProjectOptions, type ProjectView } from "../lib/console/projects";
import { useMediaQuery } from "../lib/hooks/useMediaQuery";
import { href } from "../lib/route";
import { Metal, polyline, stillness } from "../lib/wire/metal";
import { drawWire, flat } from "../lib/wire/scene";
import { leaveFrom } from "../lib/wire/stage";

/** Room above the first wire, for the words over the line. */
const HEAD = 32;

/**
 * Every project as a wire: rings are the changes on its branch, branches are
 * its open pull requests. The red line is what runs in the cluster, so whatever
 * is right of it is not live yet.
 */
export function Projects() {
  const { data, error, loading, refresh, refreshing } = useProjects();
  const projects = useMemo(() => [...(data?.projects ?? [])].sort(byUrgency), [data]);

  return (
    <HudPage
      title="Projects"
      status={projects.length > 0 ? <span className="text-base text-ink-200">{summary(projects)}</span> : undefined}
      actions={
        <>
          <span className="hidden md:block">
            <RefreshButton onClick={refresh} refreshing={refreshing} />
          </span>
          <ActionLink look="primary" href={href("projects", "new")}>
            New project
          </ActionLink>
        </>
      }
    >
      {loading && <ListSkeleton rows={6} label="Loading the projects" />}
      <ErrorNote errors={error} />
      {data && projects.length > 0 && <Wires projects={projects} />}
      {data && projects.length === 0 && <NoProjects onAdded={refresh} />}
      {data && Object.keys(data.errors).length > 0 && <ErrorNote errors={data.errors} />}
      {data && projects.length > 0 && <LiveStamp error={Boolean(error)} every={PROJECTS_MS} at={data.fetched_at} />}
    </HudPage>
  );
}

/** A canvas behind some content, drawn again when its size or `paint` changes. */
function useMetal(paint: (metal: Metal, width: number) => void) {
  const host = useRef<HTMLDivElement>(null);
  const metal = useRef<Metal | null>(null);
  const draw = useRef(paint);
  draw.current = paint;

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const made = new Metal(el);
    metal.current = made;
    const observer = new ResizeObserver(() => draw.current(made, el.clientWidth));
    observer.observe(el);
    return () => {
      observer.disconnect();
      made.destroy();
      metal.current = null;
    };
  }, []);
  useEffect(() => {
    if (metal.current && host.current) draw.current(metal.current, host.current.clientWidth);
  }, [paint]);
  return { host, metal };
}

/** Where the list was scrolled to, so coming back from a project lands on its row. */
let scrolled = 0;

function Wires({ projects }: { projects: ProjectView[] }) {
  const wide = useMediaQuery("(min-width: 768px)");
  const row = wide ? 88 : 96;
  const scale = wide ? 1.7 : 1;
  const r = wide ? 6 : 5;
  const lineAt = (width: number) => (wide ? 248 + (width - 248) * 0.6 : width * 0.56);
  const wireY = (i: number) => HEAD + i * row + (wide ? row / 2 : 66);

  const models = useMemo(() => projects.map(wireOf), [projects]);
  const paint = useMemo(
    () => (metal: Metal, width: number) => {
      const x = lineAt(width);
      metal.resize(width, HEAD + models.length * row + 16);
      metal.line = x;
      metal.canvas.style.maskImage = metal.canvas.style.webkitMaskImage = wide
        ? "linear-gradient(90deg, transparent 224px, black 380px)"
        : "linear-gradient(90deg, transparent 8px, black 96px)";
      metal.paint(() =>
        models.forEach((model, i) => {
          const spots = flat(model, scale);
          drawWire(metal, model, (u, v) => [x + u, wireY(i) + v], { spot: (id) => spots[id], r, bend: 18 * scale, from: -x - 20, side: -9, collar: true });
        }),
      );
    },
    // lineAt and wireY only read `wide`, `row` and `scale`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [models, wide],
  );
  const { host, metal } = useMetal(paint);

  // Light runs along the branches whose tests are running, and only there.
  useEffect(() => {
    const busy = models.flatMap((m, i) => (m.tasks.some((t) => t.mark === "run") ? [i] : []));
    if (!busy.length || stillness()) return;
    const timer = setInterval(() => {
      const made = metal.current;
      if (!made || document.hidden) return;
      const x = lineAt(made.width);
      for (const i of busy) made.light(performance.now() / 1000, [x, wireY(i) - 30, made.width - x, 60]);
    }, 40);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models, wide]);

  useLayoutEffect(() => {
    const scroller = host.current?.closest(".overflow-y-auto");
    if (!scroller) return;
    scroller.scrollTop = scrolled;
    const keep = () => (scrolled = scroller.scrollTop);
    scroller.addEventListener("scroll", keep, { passive: true });
    return () => scroller.removeEventListener("scroll", keep);
  }, [host]);

  function open(event: MouseEvent, i: number) {
    const box = host.current?.getBoundingClientRect();
    if (box && !event.metaKey && !event.ctrlKey) leaveFrom(projects[i].repo, { x: box.left + lineAt(box.width), y: box.top + wireY(i), scale, r });
  }

  return (
    <div ref={host} className="relative -mx-5 bg-ink-950 sm:-mx-8 md:mx-0">
      <div aria-hidden className="relative h-8 text-sm leading-6">
        <span className="absolute -translate-x-1/2 font-semibold text-ultron-300" style={{ left: wide ? "calc(248px + (100% - 248px) * 0.6)" : "56%" }}>
          Live
        </span>
        <span className="absolute right-5 text-ink-400 sm:right-8 md:right-0">Not live yet</span>
      </div>
      <ul className="relative">
        {projects.map((p, i) => {
          const word = projectWord(p);
          return (
            <li key={p.repo}>
              <a
                href={href("projects", "open", p.repo)}
                onClick={(event) => open(event, i)}
                className="flex items-baseline justify-between gap-3 px-5 pt-3 sm:px-8 md:block md:px-0 md:pt-4"
                style={{ height: row }}
              >
                <span className="block min-w-0 truncate font-display text-2xl leading-8 font-semibold text-white md:w-56">{p.repo}</span>
                <span className={`shrink-0 text-sm leading-6 ${word.look ? "text-ultron-300" : "text-ink-400"}`}>{word.text}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A bare wire that stops before the line, and the apps that could be on it. */
function NoProjects({ onAdded }: { onAdded: () => void }) {
  const [options, setOptions] = useState<ProjectOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const paint = useMemo(
    () => (metal: Metal, width: number) => {
      const line = Math.round(width * 0.56);
      metal.resize(width, 176);
      metal.line = line;
      metal.canvas.style.maskImage = metal.canvas.style.webkitMaskImage = "linear-gradient(90deg, transparent, black 96px)";
      metal.paint(() => {
        const end = line - 56;
        metal.tube(polyline([[-20, 96], [end, 96]]), 8);
        metal.tube(polyline([[end - 26, 96], [end - 18, 96]]), 11, { cap: "butt" });
        metal.tube(polyline([[end - 12, 96], [end + 4, 96]]), 12, { cap: "butt" });
      });
    },
    [],
  );
  const { host } = useMetal(paint);

  useEffect(() => {
    projectsApi.options().then(setOptions, () => setOptions(null));
  }, []);
  const found = options?.repos.filter((r) => r.app) ?? [];

  async function addAll() {
    setBusy(true);
    setFailure(null);
    try {
      await projectsApi.create(found.map((r) => ({ repo: r.name, app: r.app, library: false })));
      onAdded();
    } catch (reason: unknown) {
      setFailure(reason instanceof Error ? reason.message : String(reason));
      setBusy(false);
    }
  }

  return (
    <div>
      <div ref={host} className="relative -mx-5 bg-ink-950 h-44 sm:-mx-8 md:mx-0" />
      <h2 className="font-display text-2xl leading-8 font-semibold text-white">No projects yet</h2>
      <p className="mt-2 max-w-[44ch] text-base text-ink-300">
        A project ties a GitHub repo to the app it becomes in your cluster. From there you ask Ultron for changes and decide what goes live.
      </p>
      {found.length > 0 && (
        <div className="settle mt-6 max-w-[44ch] space-y-3">
          <ActionButton onClick={() => void addAll()} disabled={busy}>
            {busy ? "Adding…" : `Add the ${plural(found.length, "app")} Ultron found`}
          </ActionButton>
          <p className="text-sm text-ink-400">{found.map((r) => r.name).join(", ")}</p>
        </div>
      )}
      <ErrorNote errors={failure} />
    </div>
  );
}
