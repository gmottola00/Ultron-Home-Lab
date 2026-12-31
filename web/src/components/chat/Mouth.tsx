import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createVoice, type Slat, type VoiceRenderer } from "../../lib/voice/renderer";

/** Matches HoldButton: the slats are all red when the hold is done. */
const HOLD_MS = 900;

export interface MouthProps {
  slats: Slat[];
  /** Shut while he has nothing to say. */
  open: boolean;
  glow: number;
  holding: boolean;
  /** The words under a slat, for a screen reader. Absent when there is nothing to read again. */
  wordsAt?: (slat: number) => string;
  picked: number;
  onPick: (slat: number) => void;
  className?: string;
}

/**
 * His mouth. Each slat is a word of the answer on screen, or a few words of a
 * long one: tall for a long word, red where he names trouble. Slide a finger
 * over them to read the answer again.
 */
export function Mouth({ slats, open, glow, holding, wordsAt, picked, onPick, className = "" }: MouthProps) {
  const host = useRef<HTMLDivElement>(null);
  const voice = useRef<VoiceRenderer | null>(null);
  const [missing, setMissing] = useState(false);
  const hold = useRef(0);
  const look = useRef({ slats, open: 0, glow, picked });
  look.current = { slats, open: open ? 0.235 : 0.075, glow, picked };
  const down = useRef(false);

  useLayoutEffect(() => {
    if (!host.current) return;
    voice.current = createVoice(host.current);
    setMissing(!voice.current);
    return () => {
      voice.current?.destroy();
      voice.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    voice.current?.set({ ...look.current, hold: hold.current });
  }, [slats, open, glow, picked]);

  useEffect(() => {
    if (!holding) return;
    const start = performance.now();
    let frame = 0;
    const step = () => {
      hold.current = Math.min(1, (performance.now() - start) / HOLD_MS);
      voice.current?.set({ ...look.current, hold: hold.current });
      if (hold.current < 1) frame = requestAnimationFrame(step);
    };
    step();
    return () => {
      cancelAnimationFrame(frame);
      hold.current = 0;
      voice.current?.set({ ...look.current, hold: 0 });
    };
  }, [holding]);

  if (missing) return <div className="h-[calc(env(safe-area-inset-top)+4rem)] shrink-0 md:h-0" />;

  const count = wordsAt ? slats.length : 0;
  function point(event: PointerEvent) {
    const box = event.currentTarget.getBoundingClientRect();
    if (down.current || event.pointerType === "mouse") voice.current?.lean(((event.clientX - box.left) / box.width) * 2 - 1);
    if (down.current && count && voice.current) onPick(voice.current.at(event.clientX));
  }
  function release() {
    down.current = false;
    voice.current?.lean(0);
    onPick(-1);
  }
  function keys(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
    if (!step || !count) return;
    event.preventDefault();
    onPick(Math.min(count - 1, Math.max(0, picked < 0 ? 0 : picked + step)));
  }

  return (
    <div
      ref={host}
      {...(count
        ? {
            role: "slider",
            tabIndex: 0,
            "aria-label": "Read the answer again",
            "aria-valuemin": 1,
            "aria-valuemax": count,
            "aria-valuenow": Math.max(picked, 0) + 1,
            "aria-valuetext": wordsAt?.(Math.max(picked, 0)),
          }
        : { "aria-hidden": true })}
      onKeyDown={keys}
      onBlur={() => onPick(-1)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        down.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        point(event);
      }}
      onPointerMove={point}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={() => !down.current && voice.current?.lean(0)}
      className={`relative shrink-0 touch-none overflow-hidden bg-ink-950 -outline-offset-4 select-none ${count ? "cursor-ew-resize" : ""} ${className}`}
    />
  );
}
