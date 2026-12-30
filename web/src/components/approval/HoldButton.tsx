import { useEffect, useRef, useState } from "react";

const HOLD_MS = 900;

/**
 * A button that has to be held, for the one tap that must not happen by
 * accident. Letting go early does nothing.
 *
 * A keyboard or a screen reader cannot hold, so there it asks twice: the first
 * press arms it for a few seconds, the second one confirms.
 */
export function HoldButton({ label, busy, onConfirm }: { label: string; busy: boolean; onConfirm: () => void }) {
  const [holding, setHolding] = useState(false);
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const release = () => {
    if (!holding) return;
    clearTimeout(timer.current);
    setHolding(false);
  };

  return (
    <button
      type="button"
      disabled={busy}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        setHolding(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          setHolding(false);
          onConfirm();
        }, HOLD_MS);
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => {
        // detail 0: pressed from a keyboard or a screen reader, not a finger or a mouse.
        if (event.detail !== 0) return;
        clearTimeout(timer.current);
        if (armed) {
          setArmed(false);
          onConfirm();
          return;
        }
        setArmed(true);
        timer.current = setTimeout(() => setArmed(false), 5000);
      }}
      className="relative min-h-14 w-full touch-none overflow-hidden border border-ultron-500 bg-ultron-900 font-display text-lg font-bold text-white select-none [-webkit-touch-callout:none] disabled:opacity-50"
    >
      <span
        aria-hidden
        className="absolute inset-0 origin-left bg-ultron-700"
        style={{ transform: `scaleX(${holding ? 1 : 0})`, transition: `transform ${holding ? HOLD_MS : 150}ms linear` }}
      />
      <span className="relative" aria-live="polite">
        {busy ? "Working…" : armed ? "Press again to confirm" : holding ? "Keep holding" : label}
      </span>
    </button>
  );
}
