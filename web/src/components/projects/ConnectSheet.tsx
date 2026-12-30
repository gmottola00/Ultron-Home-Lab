import { useEffect, useState } from "react";
import { clusterPrompt, NEEDS, needsPrompt, projectsApi, type ProjectOptions, type ProjectView } from "../../lib/console/projects";
import { askJarvis } from "../../lib/handoff";
import { ActionButton } from "../hud";
import { Pick } from "../ui/Pick";
import { ErrorNote, Loading } from "../ui/primitives";
import { Sheet } from "../ui/Sheet";

/**
 * What a project can be tied to. An app that already runs is one tap; anything
 * that has to be made is a pull request, which Ultron writes in the chat.
 */
export function ConnectSheet({ project: p, onClose, onChanged }: { project: ProjectView; onClose: () => void; onChanged: () => void }) {
  const [options, setOptions] = useState<ProjectOptions | null>(null);
  const [needs, setNeeds] = useState<string[]>([]);
  const [app, setApp] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (p.app) return;
    projectsApi.options().then(setOptions, (reason: unknown) => setFailure(reason instanceof Error ? reason.message : String(reason)));
  }, [p.app]);

  async function connect() {
    setBusy(true);
    setFailure(null);
    try {
      await projectsApi.connect(p.repo, app);
      onChanged();
      onClose();
    } catch (reason: unknown) {
      setFailure(reason instanceof Error ? reason.message : String(reason));
      setBusy(false);
    }
  }

  const missing = NEEDS.filter((n) => !p.uses.includes(n.name));
  const toggle = (name: string) => {
    setApp("");
    setNeeds((all) => (all.includes(name) ? all.filter((n) => n !== name) : [...all, name]));
  };

  return (
    <Sheet
      title={p.app ? "Connect a service" : "Put it in the cluster"}
      onClose={onClose}
      footer={
        <>
          <ErrorNote errors={failure} />
          {app ? (
            <ActionButton look="primary" className="w-full" disabled={busy} onClick={() => void connect()}>
              {busy ? "Connecting…" : `Connect ${app}`}
            </ActionButton>
          ) : (
            (!p.app || missing.length > 0) && (
              <ActionButton
                look="primary"
                className="w-full"
                disabled={Boolean(p.app) && !needs.length}
                onClick={() => askJarvis(p.app ? needsPrompt(p, needs) : clusterPrompt(p, needs))}
              >
                Ask Ultron to prepare it
              </ActionButton>
            )
          )}
        </>
      }
    >
      <p className="text-base text-ink-300">
        {p.app && !missing.length
          ? "Everything the lab offers is already connected."
          : "Ultron opens the pull requests in the chat and tells you which secrets to seal. You merge them."}
      </p>
      {missing.length > 0 && (
        <section className="mt-6">
          {!p.app && <h3 className="font-display text-2xl leading-8 font-semibold text-white">What does it need?</h3>}
          {missing.map((n) => (
            <Pick key={n.id} many on={needs.includes(n.name)} title={n.name} line={n.line} onPick={() => toggle(n.name)} />
          ))}
        </section>
      )}
      {!p.app && (
        <section className="mt-6" role="radiogroup" aria-label="Apps that already run">
          <h3 className="font-display text-2xl leading-8 font-semibold text-white">Or does it already run?</h3>
          {!options && !failure && <Loading label="Looking at the cluster" />}
          {options?.apps.map((name) => (
            <Pick key={name} on={app === name} title={name} onPick={() => setApp(app === name ? "" : name)} />
          ))}
          {options && !options.apps.length && <p className="py-3 text-sm text-ink-400">Every app in the cluster already belongs to a project.</p>}
        </section>
      )}
    </Sheet>
  );
}
