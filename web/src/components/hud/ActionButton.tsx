import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";

const LOOK = {
  /** One per view: what you most likely came to do. */
  primary: "bg-ultron-500 text-ink-950 hover:bg-ultron-400",
  quiet: "border border-ink-700 text-ink-200 hover:border-ink-500",
};
const BASE =
  "flex min-h-12 items-center justify-center gap-2 px-4 text-center font-display text-lg leading-tight font-bold disabled:opacity-50 md:min-h-10 md:text-base";

type Look = { look?: keyof typeof LOOK };

/** A thumb-sized button for the action a view exists for. */
export function ActionButton({ look = "quiet", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & Look) {
  return <button type="button" className={`${BASE} ${LOOK[look]} ${className}`} {...props} />;
}

export function ActionLink({ look = "quiet", className = "", ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & Look) {
  return <a className={`${BASE} ${LOOK[look]} ${className}`} {...props} />;
}
