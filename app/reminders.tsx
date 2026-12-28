"use client";
import { useCallback, useEffect, useState } from "react";
import { RequestFailure } from "../lib/access";
import {
  categoryLabels, formatIstInstant, reasonLabels, reminderSettings, reminderSnapshot, stateLabels,
  type ReminderRequest, type ReminderSettings, type ReminderSnapshot,
} from "../lib/reminders";
import { currentDevice, disconnectDevice, permission, subscribeDevice } from "./push-device";

const times = [
  ["taskPlan", "Planned tasks", "Use this time for date-only tasks. Timed plans use their own time."],
  ["habits", "Habits", "On scheduled days, until an outcome is logged."],
  ["morningReview", "Morning reflection", "Skip if already recorded."],
  ["eveningReview", "Evening review", "Skip if the day’s review is saved."],
  ["weeklyReview", "Weekly review", "Sunday, for the week starting Monday."],
] as const;

async function request(body: ReminderRequest, signal?: AbortSignal) {
  const response = await fetch("/api/reminders", {
    method: "POST", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new RequestFailure(response.status, response.headers.get("X-LifeOS-Error") === "origin");
  return reminderSnapshot.parse(await response.json());
}

function Toggle({ label, enabled, change, hint }: {
  label: string; enabled: boolean; change: (value: boolean) => void; hint?: string;
}) {
  return <label className="reminder-switch">
    <input type="checkbox" role="switch" aria-label={label} checked={enabled} onChange={e => change(e.target.checked)} />
    <span>{label}{hint && <small>{hint}</small>}</span>
  </label>;
}

export function Reminders({ offline, busy, setBusy, setDirty, refresh, loseAccess }: {
  offline: boolean; busy: boolean; setBusy: (busy: boolean) => void; setDirty: (dirty: boolean) => void;
  refresh: number; loseAccess: (code: 401 | 403) => void;
}) {
  const [data, setData] = useState<ReminderSnapshot>();
  const [draft, setDraft] = useState<ReminderSettings>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState(permission);
  const [localId, setLocalId] = useState(currentDevice);
  const fail = useCallback((cause: unknown) => {
    if (cause instanceof RequestFailure) {
      if (!cause.originMismatch && (cause.status === 401 || cause.status === 403)) return loseAccess(cause.status);
      if (cause.status === 409) return setError("Settings changed elsewhere. Refresh, then discard your draft to see the latest settings.");
    }
    setError("Couldn’t confirm the reminder request. Check your connection and refresh before trying again.");
  }, [loseAccess]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const read = async () => {
      setLoading(true);
      setError("");
      setMessage("");
      setStatus(permission());
      setLocalId(currentDevice());
      try {
        const snapshot = await request({}, signal);
        if (!signal.aborted) setData(snapshot);
      } catch (cause) {
        if (!signal.aborted) fail(cause);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };
    const timer = setTimeout(read, 0);
    const focus = () => setStatus(permission());
    window.addEventListener("focus", focus);
    return () => {
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener("focus", focus);
    };
  }, [fail, refresh, reload]);

  function edit(value?: ReminderSettings) {
    setDraft(value);
    setDirty(!!value);
    setMessage("");
  }
  const blocked = busy || loading || offline;
  async function change(action: "save" | "register" | "remove" | "test", id?: string) {
    if (blocked || !data) return;
    setBusy(true);
    setMessage("");
    setError("");
    const key = crypto.randomUUID();
    try {
      if (action === "save" && draft) {
        setData(await request({ settings: { item: draft, request: key } }));
        edit();
        setMessage("Reminder settings saved.");
      } else if (action === "register" && data.vapidPublicKey) {
        const item = await subscribeDevice(data.vapidPublicKey);
        if (!item) return setMessage("Permission wasn’t granted. This browser was not registered.");
        setData(await request({ device: { item, request: key } }));
        setMessage("This browser is registered.");
      } else if (action === "remove" && id) {
        setData(await request({ removeDevice: { id, request: key } }));
        if (id === currentDevice()) {
          try { await disconnectDevice(); }
          catch { return setError("Device removed. Check browser settings to finish unsubscribing."); }
        }
        setMessage("Device removed.");
      } else if (action === "test" && id) {
        setData(await request({ testDevice: { id, request: key } }));
        setMessage("Test queued. Refresh delivery history after the next scheduler run.");
      }
    } catch (cause) { fail(cause); }
    finally {
      setStatus(permission());
      setLocalId(currentDevice());
      setBusy(false);
    }
  }
  const prefs = draft ?? data?.settings;
  const devices = data?.devices.filter(device => device.state === "active") ?? [];
  const registered = devices.some(device => device.id === localId);
  const valid = reminderSettings.safeParse(prefs).success;
  return <section className="reminders" aria-labelledby="reminder-heading">
    <div className="page-head">
      <div><h1 id="reminder-heading">Reminders</h1><p>All times in Asia/Kolkata (IST)</p></div>
      <button className="secondary" disabled={blocked} onClick={() => setReload(n => n + 1)}>Refresh reminders</button>
    </div>
    {loading && <p role="status">Loading reminders…</p>}
    {error && <div className="notice" role="alert">{error}</div>}
    {data && prefs && <>
      <fieldset disabled={busy || loading}>
        <div className="reminder-row">
          <Toggle label="Enable reminders" enabled={prefs.enabled} change={enabled => edit({ ...prefs, enabled })}
            hint="Send generic notifications to all registered devices." />
        </div>
        <h2>Schedule</h2>
        {times.map(([key, label, hint]) => <div className="reminder-row" key={key}>
          <Toggle label={label} hint={hint} enabled={prefs[key].enabled}
            change={enabled => edit({ ...prefs, [key]: { ...prefs[key], enabled } })} />
          <input type="time" aria-label={`${label} time`} value={prefs[key].time} required
            onChange={e => edit({ ...prefs, [key]: { ...prefs[key], time: e.target.value } })} />
        </div>)}
        <div className="reminder-row">
          <Toggle label="Task deadlines" enabled={prefs.taskDeadline.enabled}
            hint="Minutes before the deadline. For date-only deadlines, count back from the planned task reminder time."
            change={enabled => edit({ ...prefs, taskDeadline: { ...prefs.taskDeadline, enabled } })} />
          <input type="number" min={0} max={10080} required aria-label="Deadline lead in minutes"
            value={Number.isNaN(prefs.taskDeadline.leadMinutes) ? "" : prefs.taskDeadline.leadMinutes}
            onChange={e => edit({ ...prefs, taskDeadline: { ...prefs.taskDeadline, leadMinutes: e.target.valueAsNumber } })} />
        </div>
        <div className="reminder-row">
          <Toggle label="Quiet hours" enabled={prefs.quietEnabled} change={quietEnabled => edit({ ...prefs, quietEnabled })}
            hint="Defer until quiet hours end. Skip reminders that would expire first." />
          <div className="reminder-actions">
            <label>From<input type="time" value={prefs.quietStart} onChange={e => edit({ ...prefs, quietStart: e.target.value })} /></label>
            <label>To<input type="time" value={prefs.quietEnd} onChange={e => edit({ ...prefs, quietEnd: e.target.value })} /></label>
          </div>
        </div>
        {!valid && <p role="alert">Use valid times, different quiet hour boundaries and a lead of 0–10,080 whole minutes.</p>}
        <div className="reminder-actions">
          <button className="solid" disabled={!draft || blocked || !valid} onClick={() => change("save")}>Save settings</button>
          {draft && <button onClick={() => edit()}>Discard changes</button>}
        </div>
      </fieldset>
      {(message || busy) && <p role="status">{busy ? "Working…" : message}</p>}
      <h2>Devices</h2>
      <div className="reminder-row">
        <div>This browser<small>Permission: {status === "default" ? "Not requested" : status}</small>
          {status === "denied" && <small>Allow notifications in browser site settings to reconnect.</small>}
          {status === "unsupported" && <small>Use Chrome or Edge on a secure connection.</small>}
          {!data.vapidPublicKey && <small>Web Push isn’t configured.</small>}
          {data.devices.some(d => d.id === localId && d.state === "revoked") && <small>Registration revoked.</small>}
        </div>
        <button className="secondary" onClick={() => change("register")}
          disabled={blocked || !data.vapidPublicKey || status === "denied" || status === "unsupported"}>
          {registered ? "Reconnect device" : "Register this device"}
        </button>
      </div>
      {!devices.length ? <p>No registered devices. Register each browser you want to notify.</p> :
        <p>Tests run even during quiet hours or when reminders are off.</p>}
      {devices.map(device => <div key={device.id} className="reminder-row">
        <div>{device.name}{device.id === localId && " · This device"}<small>Added {formatIstInstant(device.createdAt)}</small></div>
        <div className="reminder-actions">
          <button className="secondary" disabled={blocked || (device.id === localId && status === "denied")}
            onClick={() => change("test", device.id)}>Send test</button>
          <button disabled={blocked} onClick={() => change("remove", device.id)}>Remove</button>
        </div>
      </div>)}
      <h2>Scheduler</h2>
      <p>{data.health.healthy ? "Healthy" : "No recent success"} · Last success: {formatIstInstant(data.health.lastSuccessAt)}</p>
      <h2>Delivery history</h2>
      <p>Provider acceptance doesn’t confirm display. Keep a backup for critical deadlines.</p>
      {!data.history.length && <p>No deliveries yet.</p>}
      {data.history.map((row, i) => <div key={i} className="reminder-row">
        <div>{categoryLabels[row.category]} · {row.deviceName}<small>Due {formatIstInstant(row.dueAt)}</small></div>
        <div><span>{stateLabels[row.state]}</span><small>{row.reason && `${reasonLabels[row.reason]} · `}Attempts: {row.attemptCount}</small>
          {row.nextAttemptAt && <small>Next: {formatIstInstant(row.nextAttemptAt)}</small>}</div>
      </div>)}
    </>}
  </section>;
}
