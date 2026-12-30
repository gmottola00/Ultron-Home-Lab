import { useEffect, useState } from "react";
import type { ProjectPull, ProjectView, PullDetail } from "../../lib/console/projects";
import { plural, projectsApi } from "../../lib/console/projects";
import { since } from "../../lib/format";
import { HoldButton } from "../approval/HoldButton";
import { Markdown } from "../chat/Markdown";
import { ActionLink } from "../hud";
import { ErrorNote, Loading } from "../ui/primitives";
import { Sheet } from "../ui/Sheet";

const STATE = {
  ready: "",
  testing: "Its tests are still running.",
  failed: "Its tests failed, so it cannot be merged from here.",
  draft: "It is a draft: it is not finished yet.",
} as const;

/** One pull request, with what it takes to decide on it, and the button that merges exactly that. */
export function PullSheet({ project, pull, onClose, onMerged }: { project: ProjectView; pull: ProjectPull; onClose: () => void; onMerged: () => void }) {
  const [detail, setDetail] = useState<PullDetail | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(0);
  const { repo } = project;
  const { number } = pull;

  useEffect(() => {
    let here = true;
    projectsApi.pull(repo, number).then(
      (found) => here && setDetail(found),
      (reason: unknown) => here && setFailure(reason instanceof Error ? reason.message : String(reason)),
    );
    return () => {
      here = false;
    };
  }, [repo, number, asked]);

  async function merge() {
    if (!detail) return;
    setBusy(true);
    setFailure(null);
    try {
      await projectsApi.merge(repo, number, detail.sha);
      onMerged();
    } catch (reason: unknown) {
      setFailure(reason instanceof Error ? reason.message : String(reason));
      setBusy(false);
      // It may have moved on: show what is there now before asking again.
      setAsked((n) => n + 1);
    }
  }

  const passed = detail?.checks.filter((c) => ["success", "neutral", "skipped"].includes(c.conclusion)).length ?? 0;
  const broken = detail?.checks.filter((c) => c.status === "completed" && !["success", "neutral", "skipped"].includes(c.conclusion)) ?? [];

  return (
    <Sheet
      title={pull.title}
      onClose={onClose}
      footer={
        <>
          <ErrorNote errors={failure} />
          {detail?.state === "ready" && <HoldButton look="primary" label="Hold to merge" busy={busy} onConfirm={() => void merge()} />}
          <ActionLink href={pull.url} target="_blank" rel="noreferrer" className="w-full">
            {detail?.state === "ready" ? "Read the code on GitHub" : "Open on GitHub"}
          </ActionLink>
        </>
      }
    >
      {!detail && !failure && <Loading label="Reading the pull request" />}
      {detail && (
        <div className="space-y-4">
          <p className="text-sm text-ink-400">
            {[
              `#${number}`,
              detail.updated_at && `${since(detail.updated_at)} ago`,
              detail.checks.length ? `${passed} of ${plural(detail.checks.length, "check")} passed` : "no checks",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {STATE[detail.state] && <p className="text-base text-ink-200">{STATE[detail.state]}</p>}
          {broken.length > 0 && <p className="text-sm text-rose-300">{broken.map((c) => c.name).join(", ")}</p>}
          {detail.body.trim() && <Markdown text={detail.body.replace(/<!--[\s\S]*?-->/g, "")} />}
          <ul className="divide-y divide-white/8">
            {detail.files.map((f) => (
              <li key={f.path} className="flex min-h-10 items-center justify-between gap-4 font-mono text-sm">
                <span title={f.path} className="min-w-0 truncate text-ink-200 [direction:rtl]">
                  <bdi>{f.path}</bdi>
                </span>
                <span className="shrink-0 text-steel-300 tabular-nums">
                  +{f.additions} −{f.deletions}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  );
}
