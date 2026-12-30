import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A sheet for one decision: from the bottom on a phone, under the thumb, and at
 * the right on a desktop. Esc or the backdrop closes it, and the focus goes back
 * to what opened it. Mount it to open it.
 */
export function Sheet({ title, onClose, footer, children }: { title: string; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
      if (event.key !== "Tab" || !panel.current) return;
      const stops = [...panel.current.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled)")];
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement !== edge && document.activeElement !== panel.current) return;
      event.preventDefault();
      (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-40 flex items-end md:items-stretch md:justify-end md:p-4">
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="sheet-veil absolute inset-0 bg-ink-950/70" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="sheet relative flex max-h-[88dvh] w-full flex-col rounded-t-[2rem] bg-ink-900 shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] outline-none md:max-h-none md:w-[30rem] md:rounded-[2rem]"
      >
        <header className="flex items-start gap-4 px-6 pt-6 pb-2">
          <h2 className="min-w-0 flex-1 font-display text-[2rem] leading-10 font-semibold text-balance [overflow-wrap:anywhere] text-white">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="-mt-1 -mr-3 grid size-12 shrink-0 place-items-center rounded-full text-ink-300 hover:bg-white/6 hover:text-white">
            <X className="size-5" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">{children}</div>
        {footer && <div className="space-y-3 px-6 pt-3 pb-[max(env(safe-area-inset-bottom),1.5rem)]">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
