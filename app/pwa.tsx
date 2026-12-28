import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { Download, RefreshCw } from "lucide-react";

// A modal makes the workspace's normal connection status inaccessible.
export const Offline = createContext(false);
export function EditorConnection() {
  return useContext(Offline) && <p role="status">Offline. Reconnect before saving.</p>;
}

type InstallPrompt = Event & {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
};

function instructions() {
  const agent = navigator.userAgent;
  if (/Android/.test(agent))
    return "In Chrome, open ⋮ → Add to Home screen → Install.";
  if (/Edg\//.test(agent))
    return "In Edge, use the install icon in the address bar or open … → Apps and choose Install this site as an app.";
  if (/iPhone|iPad/.test(agent))
    return "In Safari, choose Share → Add to Home Screen.";
  return "In Chrome, use the install icon in the address bar or ⋮ → Cast, save, and share → Install page as app.";
}

// Listen while the workspace is still loading, even if the menu never opens.
export function useInstall(local: boolean) {
  const [visible, setVisible] = useState(false);
  const [prompt, setPrompt] = useState<InstallPrompt>();
  const [help, setHelp] = useState("");
  useEffect(() => {
    if (local || process.env.NODE_ENV !== "production") return;
    const standalone = matchMedia("(display-mode: standalone), (display-mode: window-controls-overlay)");
    let installed = false;
    function display() {
      setVisible(!installed && !standalone.matches && !(navigator as Navigator & { standalone?: boolean }).standalone);
    }
    function complete() {
      installed = true;
      setPrompt(undefined);
      display();
    }
    function offer(event: Event) {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
      setHelp("");
    }
    display();
    standalone.addEventListener("change", display);
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", complete);
    return () => {
      standalone.removeEventListener("change", display);
      window.removeEventListener("beforeinstallprompt", offer);
      window.removeEventListener("appinstalled", complete);
    };
  }, [local]);

  async function install() {
    if (!prompt) return setHelp(help ? "" : instructions());
    setPrompt(undefined);
    try {
      const result = await prompt.prompt();
      if (result.outcome === "accepted") setVisible(false);
    } catch {
      setHelp(instructions());
    }
  }

  return visible && <>
    <button type="button" onClick={install}><Download />{prompt ? "Install LifeOS" : "How to install"}</button>
    {help && <p role="status">{help} If unavailable, use a regular browser window over HTTPS.</p>}
  </>;
}

export function UpdateNotice({ blocked = false }: { blocked?: boolean }) {
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState<"idle" | "ready" | "applying" | "failed">("idle");
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const activation = useRef<number | undefined>(undefined);

  // Another tab can activate a worker at any time. Only the tab that asked
  // may reload, and only if it is still safe when activation finishes.
  const activated = useEffectEvent(() => {
    if (activation.current !== undefined) {
      clearTimeout(activation.current);
      activation.current = undefined;
      if (!blocked && navigator.onLine && !document.querySelector("dialog[open]")) {
        location.reload();
        return;
      }
    }
    setStatus("ready");
  });

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const workers = navigator.serviceWorker;
    let controlled = !!workers.controller;
    const events = new AbortController();
    const { signal } = events;
    function failed() {
      if (!signal.aborted) setStatus("failed");
    }
    workers.addEventListener("controllerchange", () => {
      if (controlled) activated();
      controlled = !!workers.controller;
    }, { signal });
    workers.register("/sw.js", { updateViaCache: "none" }).then(reg => {
      if (signal.aborted) return;
      registration.current = reg;
      function observe() {
        const worker = reg.installing;
        if (!worker) return;
        const changed = () => {
          if (worker.state === "installed" && reg.active) setStatus("ready");
          if (worker.state === "redundant" && !reg.waiting) failed();
          // A healthy worker also becomes redundant when a later build replaces it.
          if (worker.state === "activated") worker.removeEventListener("statechange", changed);
        };
        worker.addEventListener("statechange", changed, { signal });
      }
      observe();
      reg.addEventListener("updatefound", observe, { signal });
      if (reg.waiting) setStatus("ready");
      let checked = Date.now();
      function check() {
        if (document.hidden || !navigator.onLine || Date.now() - checked < 60000) return;
        checked = Date.now();
        reg.update().catch(failed);
      }
      document.addEventListener("visibilitychange", check, { signal });
      window.addEventListener("focus", check, { signal });
      window.addEventListener("online", check, { signal });
      if (attempt && !reg.waiting && !reg.installing) reg.update().catch(failed);
    }).catch(failed);
    return () => {
      events.abort();
      clearTimeout(activation.current);
      activation.current = undefined;
    };
  }, [attempt]);

  function apply() {
    if (status === "failed") {
      setStatus("idle");
      retry(n => n + 1);
      return;
    }
    if (blocked || !navigator.onLine || document.querySelector("dialog[open]") || activation.current !== undefined) return;
    setStatus("applying");
    const waiting = registration.current?.waiting;
    if (!waiting) return location.reload();
    activation.current = window.setTimeout(() => {
      activation.current = undefined;
      setStatus("failed");
    }, 10000);
    try {
      waiting.postMessage("lifeos:activate");
    } catch {
      clearTimeout(activation.current);
      activation.current = undefined;
      setStatus("failed");
    }
  }

  if (status === "idle") return null;
  return <div className="notice" role="status">
    <span>{status === "failed" ? "App update check failed." : status === "applying" ? "Updating…" : "Update available."}</span>
    <button type="button" disabled={blocked || status === "applying"} onClick={apply}>
      <RefreshCw />{status === "failed" ? "Retry update" : "Update and reload"}
    </button>
  </div>;
}
