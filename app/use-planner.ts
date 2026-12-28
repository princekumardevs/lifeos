"use client";
import { useEffect, useRef, useState } from "react";
import { localData } from "../lib/local";
import { cloudData, createSync, initialState } from "../lib/sync";
import { ist } from "../lib/tasks";
import { currentDevice, disconnectDevice } from "./push-device";

export function usePlanner(local: boolean) {
  const [clock, setClock] = useState<Date | null>(null);
  const [state, setState] = useState(initialState);
  const [offline, setOffline] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const [cleanupFailed, setCleanupFailed] = useState(false);
  const sessions = useRef<BroadcastChannel | null>(null);
  const controller = useRef<ReturnType<typeof createSync> | null>(null);
  useEffect(() => {
    const sync = createSync(local ? (_, change, before, query) => localData(change, before, query) : cloudData, setState);
    controller.current = sync;
    if (!local && "BroadcastChannel" in window) {
      sessions.current = new BroadcastChannel("lifeos-session");
      sessions.current.onmessage = event => {
        if (event.data === "signed-out") sync.loseAccess(401);
      };
    }
    function connection() {
      if (local) return;
      setOffline(!navigator.onLine);
      if (navigator.onLine) sync.reconnect();
    }
    let day = ist();
    function tick() {
      const now = new Date();
      setClock(now);
      if (day !== ist(now)) {
        day = ist(now);
        void sync.refresh();
      }
    }
    function resume() {
      if (document.visibilityState === "hidden") return;
      tick();
      void sync.focus();
    }
    const initial = setTimeout(() => {
      setOffline(!local && !navigator.onLine);
      resume();
    }, 0);
    const timer = setInterval(() => {
      if (!document.hidden) tick();
    }, 15000);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("offline", connection);
    window.addEventListener("online", connection);
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("offline", connection);
      window.removeEventListener("online", connection);
      document.removeEventListener("visibilitychange", resume);
      sessions.current?.close();
      sessions.current = null;
      sync.dispose();
      controller.current = null;
    };
  }, [local]);
  async function signOut() {
    setSigningOut(true);
    setLogoutFailed(false);
    try {
      const device = currentDevice();
      const body = new URLSearchParams({ logout: "" });
      if (device) body.set("device", device);
      const response = await fetch("/auth", {
        method: "POST", body, cache: "no-store",
        headers: { Prefer: "return=minimal" }, redirect: "manual",
      });
      if (response.status !== 204) {
        setLogoutFailed(true);
        return;
      }
      controller.current?.loseAccess(401);
      sessions.current?.postMessage("signed-out");
      setCleanupFailed(response.headers.get("X-LifeOS-Device") === "unconfirmed");
      if (device) await disconnectDevice().catch(() => setCleanupFailed(true));
    } catch {
      setLogoutFailed(true);
    } finally {
      setSigningOut(false);
    }
  }
  return { clock, state, controller, offline, signingOut, logoutFailed, cleanupFailed, signOut };
}
