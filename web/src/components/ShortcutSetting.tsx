"use client";
import { useEffect, useState, useTransition } from "react";
import { newCaptureKey, removeCaptureKey } from "@/app/(app)/actions";
import { usePlace } from "./PlaceProvider";
import { fmtDay } from "@/lib/format";

type Key = { id: string; label: string; createdAt: string; lastUsedAt: string | null };

/**
 * iPhone Shortcut: make a key, then follow the steps. The key is shown once.
 * Android: the Share sheet (installed app) needs nothing here.
 */
export function ShortcutSetting({ keys }: { keys: Key[] }) {
  const p = usePlace();
  const [fresh, setFresh] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const [url, setUrl] = useState("");
  useEffect(() => setUrl(`${location.origin}/app/api/quick`), []);
  const copy = async (t: string) => {
    await navigator.clipboard?.writeText(t).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="sheet" style={{ gap: 10 }}>
      <div>
        <b style={{ fontFamily: "var(--head)" }}>iPhone Shortcut</b>
        <span className="note" style={{ display: "block" }}>Capture without opening the app: tap a Home Screen icon, the Action button, or say “Hey Siri, El Mokh”. iPhone web apps can't appear in the Share sheet, so this is the fast way.</span>
      </div>

      {fresh ? (
        <div style={{ background: "#111", border: "1px solid #333", borderRadius: 16, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          <span className="note" style={{ margin: 0, color: "var(--lime)" }}>Your key. Copy it now: it won't be shown again.</span>
          <code style={{ fontSize: 13, overflowWrap: "anywhere", userSelect: "all" }}>{fresh}</code>
          <button type="button" className="pill sm lime" style={{ alignSelf: "flex-start" }} onClick={() => copy(fresh)}>{copied ? "Copied" : "Copy key"}</button>
        </div>
      ) : (
        <button type="button" className="pill sm" style={{ alignSelf: "flex-start" }} disabled={pending} onClick={() => start(async () => { const r = await newCaptureKey(); setErr(r.error ?? null); setFresh(r.key ?? null); })}>
          {pending ? "…" : "Make a Shortcut key"}
        </button>
      )}
      {err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}

      {keys.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          {keys.map((k) => (
            <div key={k.id} className="row" style={{ minHeight: 0, padding: "10px 12px" }}>
              <div className="main"><b>{k.label}</b><span>Made {fmtDay(k.createdAt, p)} · {k.lastUsedAt ? `last used ${fmtDay(k.lastUsedAt, p)}` : "not used yet"}</span></div>
              <button type="button" className="pill sm" onClick={() => { if (confirm("Remove this key? A Shortcut using it stops working.")) start(() => removeCaptureKey(k.id)); }}>Remove</button>
            </div>
          ))}
        </div>
      )}

      <details>
        <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 14 }}>How to set it up (2 minutes)</summary>
        <ol style={{ margin: "10px 0 0", paddingLeft: 20, fontSize: 14, lineHeight: 1.5, color: "#cfcfcf", display: "flex", flexDirection: "column", gap: 6 }}>
          <li>Make a key above and copy it.</li>
          <li>Open the <b>Shortcuts</b> app, tap <b>+</b>, name it <b>El Mokh</b>.</li>
          <li>Add <b>Ask for Input</b> (Text). Prompt: “Tell Mokh”. For voice, use <b>Dictate Text</b> instead.</li>
          <li>Add <b>Get Contents of URL</b>. URL: <code style={{ overflowWrap: "anywhere" }}>{url || "https://…/app/api/quick"}</code> <button type="button" className="retry-btn" onClick={() => copy(url)}>copy</button>
            <br />Tap the arrow: Method <b>POST</b>; Headers: add <b>Authorization</b> = <code>Bearer </code>+ your key; Request Body <b>JSON</b>: add field <b>text</b> = <i>Provided Input</i>.</li>
          <li>Add <b>Show Result</b> (or <b>Show Notification</b>) with <i>Contents of URL</i>: that's Mokh's reply.</li>
          <li>Run it once and allow the connection. Then add it to your Home Screen (share icon), the Action button, or Back Tap (Settings › Accessibility › Touch).</li>
        </ol>
        <p className="note" style={{ margin: "8px 0 0" }}>The key can only send lines, like the Home box: it can't read your data. Remove it here if your phone is lost.</p>
      </details>
    </div>
  );
}
