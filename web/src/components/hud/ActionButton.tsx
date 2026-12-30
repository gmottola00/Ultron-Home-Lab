import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";

const LOOK = {
  /** One per view: what you most likely came to do. */
  primary: "bg-ultron-500 text-ink-950 hover:bg-ultron-400 active:bg-ultron-400",
  quiet: "text-ink-200 inset-ring inset-ring-white/18 hover:bg-white/6 active:bg-white/6",
};
const BASE =
  "flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-center text-base leading-tight font-semibold transition-colors disabled:opacity-50";

type Look = { look?: keyof typeof LOOK };

/** A thumb-sized button for the action a view exists for. */
export function ActionButton({ look = "quiet", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & Look) {
  return <button type="button" className={`${BASE} ${LOOK[look]} ${className}`} {...props} />;
}

export function ActionLink({ look = "quiet", className = "", ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & Look) {
  return <a className={`${BASE} ${LOOK[look]} ${className}`} {...props} />;
}
