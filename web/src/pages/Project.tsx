import { ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { HoldButton } from "../components/approval/HoldButton";
import { ActionButton } from "../components/hud";
import { ConnectSheet } from "../components/projects/ConnectSheet";
import { PullSheet } from "../components/projects/PullSheet";
import { ErrorNote, Loading } from "../components/ui/primitives";
import {
  changePrompt,
  MAX_PULLS,
  notLive,
  plural,
  projectsApi,
  projectWord,
  shownPulls,
  useProjects,
  wireOf,
  type ProjectCommit,
  type ProjectView,
  type PullState,
} from "../lib/console/projects";
import { since } from "../lib/format";
import { askJarvis } from "../lib/handoff";
import { href, navigate } from "../lib/route";
import { centre, PAST } from "../lib/wire/scene";
import { WireStage } from "../lib/wire/stage";

const PULL_LINE: Record<PullState, string> = { ready: "Waits for you", testing: "Tests running", failed: "Tests failed", draft: "Draft" };
/** ArgoCD looks at Git every three minutes: past this, waiting is not the explanation any more. */
const PATIENCE_MS = 600_000;

/** One project: ask for a change, merge it, and choose the version that is live. */
export function Project({ name }: { name: string }) {
  const [going, setGoing] = useState<{ sha: string; at: number } | null>(null);
  const { data, error, loading, refresh } = useProjects(going ? 8_000 : undefined);
  const project = data?.projects.find((p) => p.repo === name);

  // The version asked for has arrived, or it is taking too long to still call it "on its way".
  useEffect(() => {
    if (going && (project?.live_sha === going.sha || Date.now() - going.at > PATIENCE_MS)) setGoing(null);
  }, [going, project]);

  if (!project)
    return (
      <div className="space-y-4 px-5 pt-[max(env(safe-area-inset-top),1.25rem)] sm:px-8 md:pt-10">
        <Back />
        {loading && <Loading label="Loading the project" />}
        <ErrorNote errors={error} />
        {data && <p className="text-base text-ink-300">There is no project named {name}.</p>}
      </div>
    );
  return <Open project={project} errors={data?.errors ?? {}} failed={error} going={going?.sha ?? null} onGoing={(sha) => setGoing({ sha, at: Date.now() })} refresh={refresh} />;
}

function Back({ onClick }: { onClick?: () => void }) {
  return (
    <a
      href={href("projects")}
      aria-label="Back to the projects"
      onClick={(event) => {
        if (!onClick || event.metaKey || event.ctrlKey) return;
        event.preventDefault();
        onClick();
      }}
      className="-ml-3 grid size-12 shrink-0 place-items-center rounded-full text-ink-300 hover:bg-white/6 hover:text-white"
    >
      <ChevronLeft className="size-5" />
    </a>
  );
}

function Open({
  project: p,
  errors,
  failed,
  going,
  onGoing,
  refresh,
}: {
  project: ProjectView;
  errors: Record<string, string>;
  failed: string | null;
  going: string | null;
  onGoing: (sha: string) => void;
  refresh: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const eye = useRef<HTMLButtonElement>(null);
  const wire = useRef<WireStage | null>(null);

  /** The version the eye was moved to, not yet confirmed. By sha, so a refresh does not move the choice. */
  const [want, setWant] = useState<string | null>(null);
  const [opened, setOpened] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [merged, setMerged] = useState<number[]>([]);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const commits = useMemo(() => [...p.commits].reverse(), [p.commits]);
  const model = useMemo(() => wireOf(p), [p]);
  const live = model.live;
  const middle = centre(model);
  const oldest = Math.max(0, middle - PAST);
  const eyeOn = going ?? want;
  const chosen = eyeOn ? commits.findIndex((c) => c.sha === eyeOn) : -1;
  const stops = useMemo(
    () => (live < 0 ? [] : commits.flatMap((c, i) => (i === live || (c.built && i >= oldest) ? [i] : []))),
    [commits, live, oldest],
  );
  const moving = Boolean(going);

  useEffect(() => {
    if (!scroller.current || !page.current || !stage.current || !labels.current || !eye.current) return;
    const made = new WireStage(
      { scroller: scroller.current, page: page.current, stage: stage.current, labels: labels.current, eye: eye.current },
      p.repo,
    );
    wire.current = made;
    return () => {
      made.destroy();
      wire.current = null;
    };
  }, [p.repo]);
  useEffect(() => {
    wire.current?.set(model, chosen >= 0 && chosen !== live ? chosen : null, moving);
  }, [model, chosen, live, moving]);
  useEffect(() => {
    if (!wire.current) return;
    wire.current.stops = stops;
    wire.current.onChoose = choose;
  });

  function choose(index: number) {
    if (moving || busy) return;
    setFailure(null);
    setWant(index === live ? null : commits[index].sha);
  }
  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
    if (event.key === "Escape") setWant(null);
    if (!step) return;
    event.preventDefault();
    const next = stops[stops.indexOf(chosen >= 0 ? chosen : live) + step];
    if (next !== undefined) choose(next);
  }

  async function goLive() {
    if (!want) return;
    setBusy(true);
    setFailure(null);
    try {
      await projectsApi.goLive(p.repo, want);
      onGoing(want);
      setWant(null);
      refresh();
    } catch (reason: unknown) {
      setFailure(reason instanceof Error ? reason.message : String(reason));
    }
    setBusy(false);
  }
  async function onMerged(number: number) {
    setOpened(null);
    setMerged((all) => [...all, number]);
    await wire.current?.merge(`pr-${number}`);
    refresh();
  }
  function leave() {
    setLeaving(true);
    const done = () => navigate("projects");
    if (wire.current) wire.current.close(done);
    else done();
  }

  const pulls = shownPulls(p);
  const pull = p.pulls.find((q) => q.number === opened);
  const word = projectWord(p);
  const target = want ? commits.find((c) => c.sha === want) : undefined;

  return (
    <div className="flex h-full flex-col">
      <div ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div ref={page} className="relative mx-auto max-w-[76rem] bg-ink-950 px-5 pt-[max(env(safe-area-inset-top),0.5rem)] sm:px-8 md:pt-8">
          <header className={`relative flex items-center gap-1 transition-opacity ${leaving ? "opacity-0" : ""}`}>
            <Back onClick={leave} />
            <h1 className="min-w-0 flex-1 truncate font-display text-[2rem] leading-10 font-semibold tracking-[-0.01em] text-white md:text-5xl md:leading-14">{p.repo}</h1>
            <span className={`shrink-0 text-sm ${word.look ? "text-ultron-300" : "text-ink-400"}`}>{moving ? "Going live" : word.text}</span>
          </header>

          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
            <div ref={stage} className="relative -mx-5 sm:-mx-8 md:mx-0">
              <div ref={labels}>
                {pulls.map((q) => (
                  <Label key={q.number} id={`pr-${q.number}`} onClick={() => setOpened(q.number)}>
                    <span className="line-clamp-2 text-base leading-5 font-semibold text-white">{q.title}</span>
                    <span className={`text-sm leading-5 ${q.state === "ready" || q.state === "failed" ? "text-ultron-300" : "text-ink-400"}`}>
                      {merged.includes(q.number) ? "Merged" : PULL_LINE[q.state]}
                    </span>
                  </Label>
                ))}
                {live < 0 && (
                  <Label id="nowhere" onClick={p.app || p.library ? undefined : () => setConnecting(true)}>
                    <Nowhere project={p} />
                  </Label>
                )}
                {commits.map((c, i) =>
                  i < oldest ? null : (
                    <Label key={c.sha} id={c.sha} onClick={stops.includes(i) ? () => choose(i) : undefined}>
                      <span
                        className={`line-clamp-2 leading-5 ${i === live ? "text-base font-medium text-white" : `text-sm ${i === chosen ? "text-white" : i < middle ? "text-ink-400" : "text-ink-200"}`}`}
                      >
                        {c.title}
                      </span>
                      <span className={`text-sm leading-5 ${c.state === "failed" ? "text-ultron-300" : "text-ink-400"}`}>{commitLine(c, i, live, p, going)}</span>
                    </Label>
                  ),
                )}
              </div>
              <button
                ref={eye}
                type="button"
                role="slider"
                hidden={live < 0}
                aria-orientation="vertical"
                aria-label="The version that is live. Up is newer, down is older"
                aria-valuemin={0}
                aria-valuemax={Math.max(0, stops.length - 1)}
                aria-valuenow={Math.max(0, stops.indexOf(chosen >= 0 ? chosen : live))}
                aria-valuetext={commits[chosen >= 0 ? chosen : live]?.title}
                aria-disabled={moving || stops.length < 2}
                onKeyDown={onKeyDown}
                onContextMenu={(event) => event.preventDefault()}
                className="absolute top-0 left-0 z-10 -mt-8 -ml-8 size-16 cursor-grab touch-none rounded-full select-none [-webkit-touch-callout:none] active:cursor-grabbing"
              >
                <span aria-hidden className="eye-grip absolute inset-2 rounded-full" />
                {!want && !moving && notLive(p) > 0 && (
                  <span aria-hidden className="absolute -top-2 left-1/2 size-2.5 -translate-x-1/2 rotate-45 border-t-2 border-l-2 border-ultron-300" />
                )}
              </button>
            </div>

            <aside className={`settle relative space-y-4 pt-6 pb-10 transition-opacity md:pt-4 ${leaving ? "opacity-0" : ""}`}>
              <ErrorNote errors={failed} />
              {p.pulls.length > MAX_PULLS && (
                <a href={`${p.url}/pulls`} target="_blank" rel="noreferrer" className="flex min-h-12 items-center text-base text-ink-200 underline underline-offset-4">
                  {p.pulls.length - MAX_PULLS} more open on GitHub
                </a>
              )}
              <h2 className="font-display text-2xl leading-8 font-semibold text-white">Connected</h2>
              <ul className="divide-y divide-white/8">
                <Linked name="Code" value={p.full_name} to={p.url} external />
                {p.app && (
                  <Linked name="App" value={`${p.app}, ${p.pods_ready} of ${plural(p.pods_desired, "pod")} ready`} to={href("cluster", "apps", p.namespace || p.app)} />
                )}
                {p.uses.map((use) => (
                  <Linked key={use} name={use} value={use === "Database" ? "Postgres, shared" : use === "Models" ? "LiteLLM" : "On"} />
                ))}
              </ul>
              {!p.library && <ActionButton className="w-full" onClick={() => setConnecting(true)}>{p.app ? "Connect a service" : "Put it in the cluster"}</ActionButton>}
              <Remove name={p.repo} onRemoved={refresh} />
              {Object.entries(errors).some(([key]) => key.startsWith(`${p.repo}.`) || (p.app && key.includes(p.app))) && (
                <ErrorNote errors={Object.fromEntries(Object.entries(errors).filter(([key]) => key.startsWith(`${p.repo}.`) || (p.app && key.includes(p.app))))} />
              )}
            </aside>
          </div>
        </div>
      </div>

      <div className={`relative z-10 shrink-0 bg-ink-950 px-4 pt-3 pb-7 shadow-[0_-24px_24px_var(--color-ink-950)] transition-opacity sm:px-8 md:pb-8 ${leaving ? "opacity-0" : ""}`}>
        <div className="mx-auto max-w-[72rem] lg:pr-[25rem]">
          {target ? (
            <div className="space-y-3">
              <ErrorNote errors={failure} />
              <p className="px-1 text-base text-ink-200">{consequence(commits, live, chosen)}</p>
              <div className="flex gap-3">
                <ActionButton className="min-h-14!" disabled={busy} onClick={() => setWant(null)}>
                  Cancel
                </ActionButton>
                <HoldButton look="primary" label={chosen > live ? "Hold to go live" : "Hold to go back"} busy={busy} onConfirm={() => void goLive()} />
              </div>
            </div>
          ) : (
            <Ask project={p} />
          )}
        </div>
      </div>

      {pull && <PullSheet key={pull.number} project={p} pull={pull} onClose={() => setOpened(null)} onMerged={() => void onMerged(pull.number)} />}
      {connecting && <ConnectSheet project={p} onClose={() => setConnecting(false)} onChanged={refresh} />}
    </div>
  );
}

/** Text beside the wire; the stage sets its height on the page. */
function Label({ id, onClick, children }: { id: string; onClick?: () => void; children: ReactNode }) {
  const look = "absolute top-0 right-4 left-[9.25rem] flex min-h-12 flex-col justify-center text-left md:right-0 md:left-[11rem]";
  return onClick ? (
    <button type="button" data-id={id} onClick={onClick} className={look}>
      {children}
    </button>
  ) : (
    <div data-id={id} className={look}>
      {children}
    </div>
  );
}

function Nowhere({ project: p }: { project: ProjectView }) {
  const [title, line] = p.library
    ? ["A library", "Nothing to run in the cluster"]
    : !p.app
      ? ["No app yet", "Put it in the cluster to see it live here"]
      : ["Live version not in sight", "The cluster runs one that is not among these"];
  return (
    <>
      <span className="text-base leading-5 font-medium text-white">{title}</span>
      <span className="text-sm leading-5 text-ink-400">{line}</span>
    </>
  );
}

function commitLine(c: ProjectCommit, i: number, live: number, p: ProjectView, going: string | null): string {
  const when = c.at ? `${since(c.at)} ago` : "";
  if (c.sha === going) return "Going live, it takes a few minutes";
  if (i === live) return p.pods_ready === p.pods_desired ? `Live, ${plural(p.pods_ready, "pod")} ready` : `Live, ${p.pods_ready} of ${plural(p.pods_desired, "pod")} ready`;
  if (c.state === "building") return "Building";
  if (c.state === "failed") return "Build failed";
  if (live >= 0 && i > live) return ["Not live yet", when].filter(Boolean).join(", ");
  return when;
}

function consequence(commits: ProjectCommit[], live: number, to: number): string {
  const between = Math.abs(to - live);
  const title = commits[to].title;
  if (to > live) return `${plural(between, "change")} ${between === 1 ? "goes" : "go"} live, up to “${title}”.`;
  return `Back to “${title}”. ${plural(between, "newer change")} ${between === 1 ? "stops" : "stop"} being live, until the next push.`;
}

function Linked({ name, value, to, external = false }: { name: string; value: string; to?: string; external?: boolean }) {
  const inside = (
    <>
      <span className="w-24 shrink-0 text-sm text-ink-400">{name}</span>
      <span className="min-w-0 flex-1 truncate text-base text-ink-200">{value}</span>
      {to && <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-500" />}
    </>
  );
  const look = "flex min-h-14 items-center gap-3";
  return (
    <li>
      {to ? (
        <a href={to} {...(external ? { target: "_blank", rel: "noreferrer" } : {})} className={look}>
          {inside}
        </a>
      ) : (
        <div className={look}>{inside}</div>
      )}
    </li>
  );
}

/** Off the list only, and it asks twice. */
function Remove({ name, onRemoved }: { name: string; onRemoved: () => void }) {
  const [sure, setSure] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  async function remove() {
    if (!sure) return setSure(true);
    try {
      await projectsApi.remove(name);
      onRemoved();
      navigate("projects");
    } catch (reason: unknown) {
      setFailure(reason instanceof Error ? reason.message : String(reason));
      setSure(false);
    }
  }
  return (
    <div>
      <button type="button" onClick={() => void remove()} onBlur={() => setSure(false)} className="min-h-12 w-full text-center text-sm text-ink-400 hover:text-ink-200">
        {sure ? "Press again: the repo and the app stay as they are" : "Remove from the projects"}
      </button>
      <ErrorNote errors={failure} />
    </div>
  );
}

/** The change, in your words. Ultron does it in the chat, where it can ask and you can follow. */
function Ask({ project }: { project: ProjectView }) {
  const [text, setText] = useState("");
  function send(event: FormEvent) {
    event.preventDefault();
    if (text.trim()) askJarvis(changePrompt(project, text.trim()));
  }
  return (
    <form onSubmit={send} className="flex items-center gap-2 rounded-full bg-ink-900 p-1 pl-5 inset-ring inset-ring-white/10 focus-within:inset-ring-white/30">
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label={`What should change in ${project.repo}?`}
        placeholder="What should change?"
        enterKeyHint="send"
        autoComplete="off"
        className="h-12 min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-ink-400"
      />
      <button type="submit" disabled={!text.trim()} aria-label="Ask Ultron" className="grid size-12 shrink-0 place-items-center rounded-full bg-ultron-500 text-ink-950 transition-colors disabled:bg-ink-800 disabled:text-ink-400">
        <ArrowUp className="size-5" />
      </button>
    </form>
  );
}
