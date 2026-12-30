import { createContext, useContext, useState, type ReactNode } from "react";

const KEY = "jarvis.learn";

interface LearnMode {
  on: boolean;
  toggle: () => void;
}

const Context = createContext<LearnMode>({ on: false, toggle: () => undefined });

function stored(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

/** Whether the console explains itself. Off by default: turned on, it adds a lesson to every panel. */
export function LearnModeProvider({ children }: { children: ReactNode }) {
  const [on, setOn] = useState(stored);

  const toggle = () =>
    setOn((current) => {
      try {
        localStorage.setItem(KEY, current ? "off" : "on");
      } catch {
        /* private window: the switch still works, it just forgets */
      }
      return !current;
    });

  return <Context.Provider value={{ on, toggle }}>{children}</Context.Provider>;
}

export const useLearnMode = () => useContext(Context);
