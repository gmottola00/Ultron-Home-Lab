import { ChevronDown, Cpu, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ModelCatalog, ModelOption } from "../../lib/types";

/**
 * Which model answers the next message. Claude and local models are grouped,
 * each with a status light. A local model whose GPU machine is off stays
 * pickable: sending to it asks before the fallback answers. A local model not
 * yet in VRAM says so: its first answer waits for it to load.
 *
 * Always shown, even with a single model or before the catalog arrives, so the
 * user always sees which model the next message goes to.
 */
export function ModelPicker({
  catalog,
  value,
  onChange,
  disabled,
}: {
  catalog: ModelCatalog | null;
  value: string;
  onChange: (model: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  if (!catalog) {
    return (
      <span className="flex items-center gap-1.5 rounded-full px-4 py-1 text-sm text-ink-500">
        <Sparkles className="size-3 animate-dot" />
        loading models…
      </span>
    );
  }

  const claude = catalog.models.filter((m) => m.provider === "anthropic");
  const local = catalog.models.filter((m) => m.provider === "local");
  const picked = catalog.models.find((m) => m.id === value);
  const offline = picked?.provider === "local" && !picked.available;
  const cold = picked?.provider === "local" && picked.available && !picked.loaded;

  const option = (m: ModelOption) => (
    <button
      key={m.id}
      type="button"
      role="option"
      aria-selected={m.id === value}
      onClick={() => {
        onChange(m.id);
        setOpen(false);
      }}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left font-mono text-[11px] ${
        m.id === value ? "bg-ultron-500/15 text-ultron-300" : "text-ink-400 hover:bg-ink-850 hover:text-ink-200"
      }`}
    >
      <span className={`size-1.5 shrink-0 rounded-full ${m.available ? "bg-emerald-400" : "bg-ultron-500"}`} />
      <span className="truncate">{m.provider === "local" ? m.id.replace(/^local\//, "") : m.id}</span>
      {m.provider === "local" && !(m.available && m.loaded) && (
        <span className={`ml-auto text-[9px] first-letter:uppercase ${m.available ? "text-ink-500" : "text-ultron-400"}`}>
          {m.available ? "cold" : "offline"}
        </span>
      )}
    </button>
  );

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-label="Model"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        title={
          offline
            ? `GPU offline: sending will ask before ${catalog.fallback} answers`
            : cold
              ? `${value} is not in VRAM yet: the first answer waits for it to load`
              : value
        }
        onClick={() => setOpen((v) => !v)}
        className={`flex max-w-[14rem] min-h-11 items-center gap-2 rounded-full px-4 text-sm transition-colors disabled:opacity-50 ${
          offline ? "text-amber-300" : "text-ink-300 hover:bg-white/6 hover:text-white"
        }`}
      >
        {picked?.provider === "local" ? <Cpu className="size-3 shrink-0" /> : <Sparkles className="size-3 shrink-0" />}
        <span className="truncate">{picked?.provider === "local" ? value.replace(/^local\//, "") : value}</span>
        {offline && <span className="size-1.5 shrink-0 animate-dot rounded-full bg-ultron-500" />}
        <ChevronDown className={`size-3 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute bottom-full left-0 z-30 mb-2 w-72 overflow-hidden rounded-2xl bg-ink-850 py-2 shadow-2xl shadow-black/60"
        >
          <p className="flex items-center gap-1.5 px-3 pt-1.5 pb-1 text-[9px] text-ink-500 first-letter:uppercase">
            <Sparkles className="size-3" /> Claude
          </p>
          {claude.map(option)}
          {local.length > 0 && (
            <>
              <p className="mt-1 flex items-center gap-1.5 border-t border-white/6 px-3 pt-2 pb-1 text-[9px] text-ink-500 first-letter:uppercase">
                <Cpu className="size-3" /> Local · GPU
              </p>
              {local.map(option)}
            </>
          )}
          {catalog.models.length < 2 && (
            <p className="mt-1 border-t border-white/6 px-3 pt-2 pb-1.5 text-[10px] leading-snug text-ink-500">
              Only the default model is available. Set <span className="font-mono">JARVIS_LLM_GATEWAY_URL</span> to pick
              other Claude models or the local GPU ones.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
