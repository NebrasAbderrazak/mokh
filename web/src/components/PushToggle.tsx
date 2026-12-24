"use client";
import { BASE } from "@/lib/base";
import { useEffect, useState } from "react";

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Turns web push on for this device. iPhone: only after "Add to Home Screen" (iOS 16.4+). */
export function PushToggle() {
  const [state, setState] = useState<"loading" | "unsupported" | "ios-install" | "off" | "on" | "denied">("loading");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState(ios && !standalone ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      setState((await reg.pushManager.getSubscription()) ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function turnOn() {
    setMsg(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const { publicKey } = await (await fetch(`${BASE}/api/push`)).json();
      if (!publicKey) throw new Error("The server has no push keys yet.");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
      const res = await fetch(`${BASE}/api/push`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      if (!res.ok) throw new Error("Could not save this device.");
      setState("on");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function test() {
    setMsg(null);
    const res = await fetch(`${BASE}/api/push/test`, { method: "POST" });
    const data = await res.json();
    setMsg(res.ok ? (data.sent ? "Sent. It should pop up in a moment." : "No device got it. Turn notifications off and on again.") : data.error);
  }

  async function turnOff() {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await fetch(`${BASE}/api/push`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    setState("off");
  }

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div>
          <b style={{ fontFamily: "var(--head)" }}>Notifications on this device</b>
          <div className="note">
            {state === "on" && "On. Reminders arrive here."}
            {state === "off" && "Off. Turn on to get reminders."}
            {state === "denied" && "Blocked in your browser settings."}
            {state === "unsupported" && "This browser can't receive push."}
            {state === "ios-install" && "On iPhone: Share → Add to Home Screen, then open El Mokh from there (iOS 16.4+)."}
            {state === "loading" && "Checking…"}
          </div>
        </div>
        {state === "off" && <button className="pill lime sm" onClick={turnOn}>Turn on</button>}
        {state === "on" && <button className="pill sm" onClick={turnOff}>Turn off</button>}
      </div>
      {state === "on" && <button className="pill sm" onClick={test} style={{ alignSelf: "flex-start" }}>Send a test</button>}
      {msg && <p className="note" role="status" style={{ margin: 0 }}>{msg}</p>}
    </div>
  );
}
