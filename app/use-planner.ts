"use client";
import { useEffect, useRef, useState } from "react";
import { localData } from "../lib/local";
import { cloudData, createSync, initialState } from "../lib/sync";

export function usePlanner(local: boolean) {
  const [clock, setClock] = useState<Date | null>(null);
  const [state, setState] = useState(initialState);
  const controller = useRef<ReturnType<typeof createSync> | null>(null);
  useEffect(() => {
    const sync = createSync(local ? (_, change, before) => localData(change, before) : cloudData, setState);
    controller.current = sync;
    function resume() {
      if (document.visibilityState === "hidden") return;
      setClock(new Date());
      void sync.focus();
    }
    const initial = setTimeout(resume, 0);
    const timer = setInterval(() => {
      if (!document.hidden) setClock(new Date());
    }, 15000);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
      sync.dispose();
      controller.current = null;
    };
  }, [local]);
  return { clock, state, controller };
}
