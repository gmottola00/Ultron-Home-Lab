import { Activity, Bell, GraduationCap, ListChecks, ShieldCheck, Settings, Siren, Wrench, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { HudPage } from "../components/hud";
import { PushSheet } from "../components/push/PushSheet";
import { useLearnMode } from "../lib/hooks/useLearnMode";
import { useStatus } from "../lib/hooks/useStatus";
import { href } from "../lib/route";

const ROW = "flex min-h-16 w-full items-center gap-4 border-b border-ink-850 py-2 text-left active:bg-ink-900 hover:bg-ink-900";

/** Everything that is not worth a tab on a phone, one tap further away. */
export function More() {
  const learn = useLearnMode();
  const [pushOpen, setPushOpen] = useState(false);
  const counts = useStatus().data?.counts;

  return (
    <HudPage title="More" overlay={<PushSheet open={pushOpen} onClose={() => setPushOpen(false)} />}>
      <div className="max-w-xl">
        <Link icon={ShieldCheck} to={href("jarvis", "approvals")} name="Approvals" line="What Ultron may not do without you" count={counts?.approvals} />
        <Link icon={Siren} to={href("status", "alerts")} name="Alerts" line="What Alertmanager is firing" count={counts?.alerts} />
        <Link icon={ListChecks} to={href("jarvis", "runs")} name="Runs" line="What Ultron did, step by step" />
        <Link icon={Wrench} to={href("jarvis", "tools")} name="Tools" line="What Ultron is able to do" />
        <Link icon={Activity} to={href("cluster", "events")} name="Events" line="The latest from the cluster" />
        <Link icon={Settings} to={href("settings")} name="Models and budget" line="What each app spends, the GPU desktop" />
        <button type="button" onClick={() => setPushOpen(true)} className={ROW}>
          <Label icon={Bell} name="Notifications" line="On this device" />
        </button>
        <button type="button" role="switch" aria-checked={learn.on} onClick={learn.toggle} className={ROW}>
          <Label icon={GraduationCap} name="Learn mode" line="A short lesson next to each panel" />
          <span className={`text-sm font-semibold ${learn.on ? "text-cyan-300" : "text-ink-400"}`}>{learn.on ? "On" : "Off"}</span>
        </button>
      </div>
    </HudPage>
  );
}

function Label({ icon: Icon, name, line }: { icon: LucideIcon; name: string; line: string }): ReactNode {
  return (
    <>
      <Icon aria-hidden className="size-5 shrink-0 text-ink-400" />
      <span className="min-w-0 flex-1">
        <span className="block text-base leading-5 font-medium text-ink-200">{name}</span>
        <span className="block text-sm leading-5 text-ink-400">{line}</span>
      </span>
    </>
  );
}

function Link({ icon, to, name, line, count }: { icon: LucideIcon; to: string; name: string; line: string; count?: number }) {
  return (
    <a href={to} className={ROW}>
      <Label icon={icon} name={name} line={line} />
      {Boolean(count) && <span className="min-w-6 bg-amber-400 px-1.5 text-center text-sm leading-6 font-semibold text-ink-950">{count}</span>}
    </a>
  );
}
