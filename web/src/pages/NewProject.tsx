import { ChevronLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ActionButton, HudPage } from "../components/hud";
import { Bench } from "../components/projects/Bench";
import { Pick } from "../components/ui/Pick";
import { ErrorNote, Loading } from "../components/ui/primitives";
import { projectsApi, type ProjectOptions } from "../lib/console/projects";
import { since } from "../lib/format";
import { href, navigate } from "../lib/route";
import { leaveFrom } from "../lib/wire/stage";

const NEW = "+";
/** Where it runs: an app by name, or one of these. */
const LATER = "+later";
const NOWHERE = "+nowhere";
/** Repositories shown before "Show all". */
const FEW = 6;

const slug = (name: string) => name.trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 100);

/** Two plugs to join: the code, and where it runs. */
export function NewProject() {
  const [options, setOptions] = useState<ProjectOptions | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [repo, setRepo] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [runs, setRuns] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [others, setOthers] = useState(false);
  const [busy, setBusy] = useState(false);
  const bench = useRef<HTMLDivElement>(null);

  useEffect(() => {
    projectsApi.options().then(setOptions, (reason: unknown) => setFailure(reason instanceof Error ? reason.message : String(reason)));
  }, []);

  const picked = options?.repos.find((r) => r.name === repo);
  const title = repo === NEW ? slug(name) : (repo ?? "");
  const taken = repo === NEW && Boolean(options?.repos.some((r) => r.name.toLowerCase() === title.toLowerCase()));
  const app = runs && runs !== LATER && runs !== NOWHERE ? runs : "";
  const ready = Boolean(title) && !taken && Boolean(runs);

  function pickRepo(next: string) {
    const found = options?.repos.find((r) => r.name === next);
    setRepo(next);
    setRuns(found?.app || null);
    setOthers(false);
    setFailure(null);
  }

  async function create() {
    setBusy(true);
    setFailure(null);
    try {
      await projectsApi.create([{ repo: title, app, library: runs === NOWHERE, create_repo: repo === NEW }]);
      const box = bench.current?.getBoundingClientRect();
      if (box) leaveFrom(title, { x: box.left + box.width * 0.74, y: box.top + 84, scale: 1, r: 7 });
      navigate("projects", "open", title);
    } catch (reason: unknown) {
      setFailure(reason instanceof Error ? reason.message : String(reason));
      setBusy(false);
    }
  }

  const repos = options?.repos ?? [];
  // The chosen one stays in sight when the list is short.
  const shown = all ? repos : repos.filter((r, i) => i < FEW || r.name === repo);
  const rest = options?.apps.filter((a) => a !== picked?.app) ?? [];

  return (
    <HudPage
      title="New project"
      back={
        <a href={href("projects")} aria-label="Back to the projects" className="-ml-3 grid size-12 shrink-0 place-items-center rounded-full text-ink-300 hover:bg-white/6 hover:text-white">
          <ChevronLeft className="size-5" />
        </a>
      }
      footer={
        <div className="shrink-0 border-t border-white/6 bg-ink-950 px-5 pt-3 pb-7 sm:px-8 md:pb-6">
          <div className="mx-auto max-w-xl space-y-3">
            <ErrorNote errors={options ? failure : null} />
            <ActionButton look="primary" className="min-h-14! w-full" disabled={!ready || busy} onClick={() => void create()}>
              {busy ? "Creating…" : "Create project"}
            </ActionButton>
          </div>
        </div>
      }
    >
      <div ref={bench}>
        <Bench
          code={repo !== null}
          app={Boolean(app) || runs === LATER}
          left={[repo === null ? "Code" : title || "New repo", repo === null ? "Not connected" : taken ? "This name is taken" : "On GitHub"]}
          right={[
            app || (runs === LATER ? title.toLowerCase() || "New app" : runs === NOWHERE ? "Nowhere" : "Cluster"),
            app ? "Already running" : runs === LATER ? "To prepare" : runs === NOWHERE ? "Only the code" : "Not connected",
          ]}
        />
      </div>

      <div className="mx-auto max-w-xl space-y-10">
        {!options && !failure && <Loading label="Asking GitHub and the cluster" />}
        {!options && <ErrorNote errors={failure} />}
        {options && (
          <section role="radiogroup" aria-labelledby="ask-code">
            <h2 id="ask-code" className="mb-2 font-display text-2xl leading-8 font-semibold text-white">
              Where is the code?
            </h2>
            {shown.map((r) => (
              <Pick
                key={r.name}
                on={repo === r.name}
                title={r.name}
                line={r.app ? `Runs in the cluster as ${r.app}` : r.pushed_at ? `Last push ${since(r.pushed_at)} ago` : "Not in the cluster"}
                onPick={() => pickRepo(r.name)}
              />
            ))}
            {!all && repos.length > shown.length && (
              <button type="button" onClick={() => setAll(true)} className="min-h-12 w-full border-t border-white/8 pl-10 text-left text-base text-ink-300 hover:text-white">
                Show all {repos.length}
              </button>
            )}
            <Pick on={repo === NEW} title="A new GitHub repo" line="Private, created by Ultron" onPick={() => pickRepo(NEW)} />
            {repo === NEW && (
              <label className="settle mt-2 block pl-10 text-sm text-ink-400">
                Name
                <input
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className="mt-1 h-14 w-full rounded-2xl bg-ink-900 px-4 text-base text-white inset-ring inset-ring-white/18 outline-none focus:inset-ring-white/50"
                />
              </label>
            )}
            <ErrorNote errors={options.errors} />
          </section>
        )}
        {repo !== null && (
          <section className="settle" role="radiogroup" aria-labelledby="ask-runs">
            <h2 id="ask-runs" className="mb-2 font-display text-2xl leading-8 font-semibold text-white">
              Where does it run?
            </h2>
            {picked?.app && <Pick on={runs === picked.app} title={`${picked.app}, in the cluster`} line="Found: it runs the images built from this repo" onPick={() => setRuns(picked.app)} />}
            {rest.length > 0 && !others && (
              <Pick on={false} title={picked?.app ? "Another app" : "An app already in the cluster"} line="Choose which one" onPick={() => setOthers(true)} />
            )}
            {others && rest.map((a) => <Pick key={a} on={runs === a} title={a} line="In the cluster" onPick={() => setRuns(a)} />)}
            <Pick on={runs === LATER} title="Not in the cluster yet" line="Put it there from the project, with Ultron" onPick={() => setRuns(LATER)} />
            <Pick on={runs === NOWHERE} title="Nowhere" line="A library or a script, only the code" onPick={() => setRuns(NOWHERE)} />
          </section>
        )}
      </div>
    </HudPage>
  );
}
