import { useEffect, useRef, type MouseEvent } from "react";
import { ICONS, Sidebar } from "./components/shell/Sidebar";
import { TabBar } from "./components/shell/TabBar";
import { RunBar } from "./components/shell/RunBar";
import { ChatProvider, useChat } from "./lib/hooks/useChat";
import { LearnModeProvider } from "./lib/hooks/useLearnMode";
import { StatusProvider, useStatus } from "./lib/hooks/useStatus";
import { navigate, useHashRoute } from "./lib/route";
import { AppDetail } from "./pages/AppDetail";
import { Cluster } from "./pages/Cluster";
import { Delivery } from "./pages/Delivery";
import { Jarvis } from "./pages/Jarvis";
import { More } from "./pages/More";
import { NewProject } from "./pages/NewProject";
import { Project } from "./pages/Project";
import { Projects } from "./pages/Projects";
import { Settings } from "./pages/Settings";
import { Status } from "./pages/Status";

/**
 * One section per question: is everything fine (status), what runs (cluster),
 * what is being built (projects), what ships (delivery), and talking to the
 * agent (jarvis). The console sections only look, except projects, where a
 * person can merge and choose the live version; a page hands something to the
 * agent only when a person presses the button for it.
 */
const TABS = [
  { id: "status", label: "status", icon: ICONS.status },
  { id: "cluster", label: "cluster", icon: ICONS.cluster },
  { id: "projects", label: "projects", icon: ICONS.projects },
  { id: "delivery", label: "delivery", icon: ICONS.delivery },
  { id: "jarvis", label: "ultron", icon: ICONS.jarvis },
] as const;

/** The phone's bottom bar: the agent is the eye in the middle, under the thumb,
 * and what the rail keeps in its footer is behind the last one. */
const PHONE_TABS = [TABS[0], TABS[1], TABS[4], TABS[2], { id: "more", label: "more", icon: ICONS.more }] as const;

type Tab = (typeof TABS)[number]["id"] | "settings" | "more";

function Shell() {
  const route = useHashRoute();
  const tab: Tab =
    route.page === "settings" || route.page === "more" || TABS.some((t) => t.id === route.page) ? (route.page as Tab) : "status";
  const [section, sub, extra] = route.segments;
  const { data: status, refresh } = useStatus();
  const { busy, approval } = useChat();
  const run = `${busy} ${approval?.run_id ?? ""}`;

  // The badges count approvals: catch up as soon as a run stops or is decided.
  const seen = useRef(run);
  useEffect(() => {
    if (seen.current === run) return;
    seen.current = run;
    refresh();
  }, [run, refresh]);

  const inChat = tab === "jarvis" && (!section || section === "chat");

  const problems = status?.problems ?? [];
  const badges = {
    status: problems.length
      ? { count: problems.length, tone: problems.some((p) => p.severity === "bad") ? ("bad" as const) : ("warn" as const) }
      : undefined,
    jarvis: status?.counts.approvals ? { count: status.counts.approvals, tone: "warn" as const } : undefined,
  };

  return (
    <div onMouseDown={keepTyping} className="flex h-full flex-col md:flex-row">
      <Sidebar
        items={TABS}
        active={tab === "settings" || tab === "more" ? null : tab}
        onSelect={(id) => navigate(id)}
        badges={badges}
        settings={{ active: tab === "settings", onSelect: () => navigate("settings") }}
        onNewChat={() => navigate("jarvis")}
      />

      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1">
          {tab === "status" && <Status tab={section} />}
          {tab === "cluster" &&
            (section === "apps" && sub && extra ? (
              <AppDetail key={sub} name={sub} tab={extra} component={route.segments[3]} />
            ) : (
              <Cluster tab={section} app={section === "apps" ? sub : undefined} />
            ))}
          {tab === "projects" &&
            (section === "new" && !sub ? (
              <NewProject />
            ) : section === "open" && sub ? (
              <Project key={sub} name={sub} />
            ) : (
              <Projects />
            ))}
          {tab === "delivery" && <Delivery />}
          {tab === "jarvis" && <Jarvis tab={section} />}
          {tab === "settings" && <Settings />}
          {tab === "more" && <More />}
        </div>
        {!inChat && <RunBar />}
      </main>

      <TabBar items={PHONE_TABS} active={tab === "settings" || tab === "delivery" ? "more" : tab} onSelect={(id) => navigate(id)} badges={badges} />
    </div>
  );
}

/**
 * While a text box has the focus the phone hides the tab bar, to leave room for
 * the keyboard. Pressing a button would take the focus, bring the bar back and
 * move the button from under the finger before the tap lands, so presses on
 * buttons and links leave the focus where it is.
 */
function keepTyping(event: MouseEvent) {
  const typing = document.activeElement?.matches("textarea, input");
  if (typing && (event.target as Element).closest("button, a")) event.preventDefault();
}

export default function App() {
  return (
    <LearnModeProvider>
      <StatusProvider>
        <ChatProvider>
          <Shell />
        </ChatProvider>
      </StatusProvider>
    </LearnModeProvider>
  );
}
