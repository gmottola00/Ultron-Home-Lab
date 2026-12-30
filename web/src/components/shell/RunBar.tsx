import { ChevronRight } from "lucide-react";
import { useChat } from "../../lib/hooks/useChat";
import { questionFor } from "../approval/question";
import { UltronCore } from "./UltronCore";

/** Ultron at work, or waiting for you, seen from any other page. */
export function RunBar() {
  const { busy, approval, topic } = useChat();
  if (!busy && !approval) return null;
  return (
    <a
      href="#jarvis"
      className={`relative z-20 mx-4 mb-5 flex min-h-14 shrink-0 items-center gap-3 border px-3 py-2 md:absolute md:right-6 md:bottom-6 md:mx-0 md:mb-0 md:w-96 md:shadow-2xl md:shadow-black/60 ${
        approval ? "border-amber-400/50 bg-[#1f170c]" : "border-ultron-700 bg-ultron-900"
      }`}
    >
      <UltronCore size={32} live={!approval} tone={approval ? "warn" : undefined} />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-5 font-medium text-white">{approval ? questionFor(approval.tool, approval.args) : "Ultron is working"}</span>
        <span className="block truncate text-[13px] leading-5 text-ink-300">{approval ? "Waiting for you in the chat" : topic}</span>
      </span>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-300" />
    </a>
  );
}
