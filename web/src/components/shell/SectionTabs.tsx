import type { ReactNode } from "react";
import { ChipTabs } from "../hud";

/**
 * A thin tab strip above a page that has its own layout (the chat is full
 * height, the settings pages are HUD pages): the section picks the view, the
 * view keeps everything else.
 */
export function SectionTabs<T extends string>({
  tabs,
  value,
  onChange,
  phone = true,
  children,
}: {
  tabs: readonly { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  /** False leaves the strip out on a phone, for a view with a header of its own. */
  phone?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className={`${phone ? "" : "hidden md:block"} shrink-0 border-b border-ink-850 bg-ink-950 px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-2 sm:px-8 md:py-2`}>
        <ChipTabs tabs={tabs} value={value} onChange={onChange} />
      </div>
      {/* The strip already clears the notch, so the page under it need not. */}
      <div className="min-h-0 flex-1 [--page-top:1.25rem]">{children}</div>
    </div>
  );
}
