import {
  Bell,
  GitBranch,
  GraduationCap,
  HeartPulse,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Rocket,
  Settings,
  SquarePen,
  Server,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { useChat } from "../../lib/hooks/useChat";
import { useLearnMode } from "../../lib/hooks/useLearnMode";
import { PushSheet } from "../push/PushSheet";
import { UltronCore } from "./UltronCore";

export interface NavItem<T extends string> {
  id: T;
  label: string;
  icon: LucideIcon;
}

export const ICONS = {
  status: HeartPulse,
  cluster: Server,
  projects: GitBranch,
  delivery: Rocket,
  jarvis: MessageSquare,
  settings: Settings,
  more: Menu,
} satisfies Record<string, LucideIcon>;

const COLLAPSED_KEY = "jarvis.sidebar";

function storedCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "collapsed";
  } catch {
    return false;
  }
}

/**
 * The left rail: is everything fine, what runs, what is being built, what
 * ships, ask Ultron — and settings in the footer. Collapsed it is icons only. A
 * phone has the bottom `TabBar` instead.
 */
export function Sidebar<T extends string>({
  items,
  active,
  onSelect,
  badges = {},
  settings,
  onNewChat,
}: {
  items: readonly NavItem<T>[];
  /** null when the page is not one of `items` (settings). */
  active: T | null;
  onSelect: (id: T) => void;
  /** A count on an item that needs you: problems on status, waiting approvals on jarvis. */
  badges?: Partial<Record<T, { count: number; tone: "bad" | "warn" }>>;
  /** The footer entry for models, the GPU host and the budget. */
  settings: { active: boolean; onSelect: () => void };
  /** After a new conversation has started: go to it. */
  onNewChat: () => void;
}) {
  const [collapsed, setCollapsed] = useState(storedCollapsed);
  const [pushOpen, setPushOpen] = useState(false);
  const learn = useLearnMode();
  const { newChat } = useChat();

  function toggleCollapsed() {
    setCollapsed((current) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, current ? "open" : "collapsed");
      } catch {
        /* the rail still toggles, it just forgets */
      }
      return !current;
    });
  }

  const rail = (narrow: boolean) => (
    <nav className="flex h-full flex-col gap-1 px-3 py-6">
      <div className={`mb-6 flex items-center gap-3 px-3 ${narrow ? "justify-center" : ""}`}>
        <UltronCore size={narrow ? 32 : 36} />
        {!narrow && (
          <div className="leading-none">
            <p className="font-display text-2xl leading-8 font-semibold text-white">Ultron</p>
          </div>
        )}
      </div>

      <button
        type="button"
        title={narrow ? "New chat" : undefined}
        onClick={() => {
          newChat();
          onNewChat();
        }}
        className={`mb-6 flex min-h-12 w-full items-center gap-3 rounded-full font-medium text-white inset-ring inset-ring-white/18 transition-colors hover:bg-white/6 ${
          narrow ? "justify-center px-0" : "px-4"
        }`}
      >
        <SquarePen className="size-4 shrink-0" />
        {!narrow && <span className="text-base">New chat</span>}
      </button>

      {items.map((item) => {
        const Icon = item.icon;
        const current = item.id === active;
        const badge = badges[item.id];
        return (
          <div key={item.id}>
            <button
              type="button"
              title={narrow ? item.label : undefined}
              aria-current={current ? "page" : undefined}
              onClick={() => onSelect(item.id)}
              className={`group relative flex w-full items-center gap-3 min-h-12 rounded-full py-2 text-left transition-colors ${
                narrow ? "justify-center px-0" : "px-4"
              } ${current ? "bg-white/8 font-medium text-white" : "text-ink-400 hover:text-white"}`}
            >
              <Icon className={`size-5 shrink-0 ${current ? "text-ultron-400" : ""}`} />
              {!narrow && <span className="text-base capitalize">{item.label}</span>}
              {badge && badge.count > 0 && (
                <span
                  className={`text-[10px] leading-5 font-semibold ${
                    narrow ? "absolute top-0.5 right-1" : "ml-auto"
                  } rounded-full px-2 py-0.5 ${badge.tone === "bad" ? "bg-rose-500/20 text-rose-300" : "bg-amber-400/15 text-amber-300"}`}
                >
                  {badge.count}
                </span>
              )}
            </button>
          </div>
        );
      })}

      <div className="mt-auto space-y-1 pt-2">
        <button
          type="button"
          onClick={() => settings.onSelect()}
          aria-current={settings.active ? "page" : undefined}
          title="Models, GPU host and budget"
          className={`flex w-full items-center gap-3 min-h-10 rounded-full py-2 ${narrow ? "justify-center" : "px-4"} ${
            settings.active ? "text-white" : "text-ink-400 hover:text-white"
          }`}
        >
          <Settings className="size-4 shrink-0" />
          {!narrow && <span className="text-sm first-letter:uppercase">settings</span>}
        </button>
        <button
          type="button"
          onClick={() => setPushOpen(true)}
          title="Notifications on this device"
          className={`flex w-full items-center gap-3 min-h-10 rounded-full py-2 text-ink-400 hover:text-ink-300 ${
            narrow ? "justify-center" : "px-4"
          }`}
        >
          <Bell className="size-4 shrink-0" />
          {!narrow && <span className="text-sm first-letter:uppercase">notifications</span>}
        </button>
        <button
          type="button"
          onClick={learn.toggle}
          aria-pressed={learn.on}
          title="Show the explanation next to each panel"
          className={`flex w-full items-center gap-3 min-h-10 rounded-full py-2 ${narrow ? "justify-center" : "px-4"} ${
            learn.on ? "text-white" : "text-ink-400 hover:text-white"
          }`}
        >
          <GraduationCap className="size-4 shrink-0" />
          {!narrow && <span className="text-sm first-letter:uppercase">learn {learn.on ? "on" : "off"}</span>}
        </button>
        <button
          type="button"
          onClick={toggleCollapsed}
          title={narrow ? "Expand" : "Collapse"}
          className={`hidden w-full items-center gap-3 min-h-10 rounded-full py-2 text-ink-400 hover:text-ink-300 md:flex ${
            narrow ? "justify-center" : "px-4"
          }`}
        >
          {narrow ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          {!narrow && <span className="text-sm first-letter:uppercase">collapse</span>}
        </button>
      </div>
    </nav>
  );

  return (
    <>
      {/* Desktop: a rail that collapses to icons. */}
      <aside className={`hidden shrink-0 bg-ink-950 transition-[width] duration-200 md:block ${collapsed ? "w-18" : "w-60"}`}>
        {rail(collapsed)}
      </aside>

      <PushSheet open={pushOpen} onClose={() => setPushOpen(false)} />
    </>
  );
}
