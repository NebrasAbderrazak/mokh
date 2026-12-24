"use client";
import { useCallback, useEffect, useState } from "react";
import { BASE } from "@/lib/base";
import { fmtTime } from "@/lib/format";
import { usePlace } from "./PlaceProvider";
import type { Act, Builder, Feature } from "@/lib/builder";

type Data = (Builder & { pass: string | null }) | null;

const WORKING = ["queued", "waiting", "writing", "checking", "approving", "undoing"];
const DONE = ["live", "undone", "rejected"];
const LABEL: Record<string, string> = {
  queued: "Next in line", waiting: "Waiting for the server", writing: "Writing it", checking: "Testing it", approving: "Putting it in your app", undoing: "Taking it back",
  ready: "Ready to try", live: "In your app", undone: "Undone", rejected: "Thrown away", failed: "Didn't work", refused: "Refused, not safe", declined: "Can't be done", broke: "Put back",
};

/** Features Mokh built himself: try one on made-up data, then put it in the app or throw it away. */
export function BuildList({ first, preview }: { first: Data; preview: string }) {
  const p = usePlace();
  const [d, setD] = useState<Data>(first);
  const [sure, setSure] = useState<string | null>(null); // "<id> <act>" waiting for a second tap
  const [sending, setSending] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    // While a feature goes in, the app restarts for a few seconds: keep what's on screen and ask again.
    const r = await fetch(`${BASE}/api/build`, { cache: "no-store" }).catch(() => null);
    if (r?.ok) setD((await r.json()) as Data);
  }, []);
  const moving = !!d && (d.busy || (!!d.preview && !d.preview.ready) || d.jobs.some((j) => WORKING.includes(j.state)));
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, moving ? 3000 : 20_000);
    return () => clearInterval(t);
  }, [load, moving]);

  async function send(id: string, act: Act) {
    setErr(null);
    setSure(null);
    setSending(`${id} ${act}`);
    const r = await fetch(`${BASE}/api/build`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, act }) }).catch(() => null);
    if (!r?.ok) setErr(((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "That didn't reach the server. Try again.");
    await load();
    setSending(null);
  }

  if (!d) return <div className="empty">Mokh can&apos;t build features here right now. The builder isn&apos;t answering.</div>;

  const button = (j: Feature, act: Act, label: string, look = "", ask?: string) => {
    const k = `${j.id} ${act}`;
    return (
      <button key={act} type="button" className={`pill sm ${look}`} disabled={!!sending || d.busy} onClick={() => (ask && sure !== k ? setSure(k) : void send(j.id, act))}>
        {sending === k ? "…" : sure === k ? ask : label}
      </button>
    );
  };

  const card = (j: Feature) => {
    const trying = d.preview?.id === j.id ? d.preview : null;
    return (
      <div key={j.id} className="sheet" style={{ gap: 10 }}>
        <div>
          <span style={{ fontSize: 11, color: j.state === "ready" ? "var(--lime)" : "var(--mute)" }}>{LABEL[j.state] ?? j.state}{WORKING.includes(j.state) && <span className="dots" aria-hidden><i /><i /><i /></span>}</span>
          <b style={{ fontFamily: "var(--head)", display: "block", fontSize: 16, overflowWrap: "anywhere" }}>{j.title || j.text}</b>
          {j.title && <span className="note" style={{ display: "block", overflowWrap: "anywhere" }}>You asked: {j.text}</span>}
        </div>
        {j.say && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, overflowWrap: "anywhere" }}>{j.say}</p>}
        {j.note && <p className="note" role="status" style={{ margin: 0 }}>{j.note}</p>}
        {j.state === "ready" && j.old && <p className="note" style={{ margin: 0 }}>Your app changed since I built this, so I have to build it again before it can go in.</p>}
        {trying && (
          <p className="note" role="status" style={{ margin: 0 }}>
            {trying.ready ? `Running until ${fmtTime(trying.until, p)}. It shows made-up data, not yours, and Mokh doesn't answer in there.` : "Starting it, about 20 seconds…"}
          </p>
        )}
        {j.state === "ready" && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {trying?.ready && d.pass ? <a className="pill sm lime" target="_blank" rel="noreferrer" href={`${preview}/open?k=${d.pass}`}>Open it</a> : !trying && button(j, "preview", "Try it", "lime")}
            {j.old ? button(j, "again", "Build it again") : button(j, "approve", "Approve", "", "Yes, put it in my app")}
            {button(j, "reject", "Reject", "", "Yes, throw it away")}
          </div>
        )}
        {["failed", "refused", "declined", "broke"].includes(j.state) && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{button(j, "again", "Try again")}{button(j, "reject", "Remove")}</div>}
        {j.state === "live" && j.undo && <div>{button(j, "undo", "Undo", "", "Yes, take it out")}</div>}
        {j.state === "undone" && <div>{button(j, "again", "Build it again")}</div>}
      </div>
    );
  };

  const open = d.jobs.filter((j) => !DONE.includes(j.state)), past = d.jobs.filter((j) => DONE.includes(j.state) && j.state !== "rejected");
  return (
    <>
      <p className="note" style={{ margin: "0 0 12px" }}>Features Mokh built for you. Nothing goes in your app until you approve it.</p>
      {err && <p className="note" role="alert" style={{ color: "#ff8a7a" }}>{err}</p>}
      <section className="stack">{open.map(card)}{!open.length && <div className="empty">Nothing waiting for you. To get something new, ask Mokh in Talk, like “add a line in Money with how much I can still spend”.</div>}</section>
      {past.length > 0 && <><div className="label">Before</div><section className="stack">{past.map(card)}</section></>}
    </>
  );
}
