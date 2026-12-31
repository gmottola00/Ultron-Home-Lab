import type { PendingApproval } from "../../lib/types";
import { ActionButton } from "../hud";
import { HoldButton } from "./HoldButton";
import { questionFor } from "./question";

/**
 * The gate, at the end of the conversation it belongs to.
 *
 * It sits above the composer rather than over the page, so what Ultron found
 * can still be read while deciding. The run is suspended until this is
 * answered: closing the tab does not decline it, it just leaves it pending.
 */
export function ApprovalCard({
  approval,
  busy,
  onDecide,
  onHolding,
}: {
  approval: PendingApproval;
  busy: boolean;
  onDecide: (approved: boolean) => void;
  onHolding?: (holding: boolean) => void;
}) {
  return (
    <section role="alertdialog" aria-label="Approval needed" className="mx-auto w-full max-w-3xl px-5 pt-2 sm:px-8">
      <div className="space-y-2 border-t border-white/8 pt-4">
        <div>
          <h2 className="font-display text-2xl leading-8 font-semibold text-white">{questionFor(approval.tool, approval.args)}</h2>
          {approval.why && <p className="mt-0.5 text-base leading-6 text-ink-300">{approval.why}</p>}
        </div>
        <details>
          <summary className="flex min-h-12 cursor-pointer items-center text-sm text-ink-400 hover:text-ink-200">What will run</summary>
          <pre className="max-h-40 overflow-auto rounded-2xl bg-ink-950 p-4 font-mono text-[13px] leading-5 text-ink-300">
            {approval.tool} {JSON.stringify(approval.args, null, 2)}
          </pre>
        </details>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <HoldButton label="Hold to approve" look="primary" busy={busy} onHolding={onHolding} onConfirm={() => onDecide(true)} />
          <ActionButton onClick={() => onDecide(false)} disabled={busy} className="sm:px-8">
            Decline
          </ActionButton>
        </div>
      </div>
    </section>
  );
}
