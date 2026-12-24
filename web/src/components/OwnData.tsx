"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { eraseMyData } from "@/app/(app)/actions";
import { BASE } from "@/lib/base";

const phone = () => /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Take a copy of everything, or erase everything. */
export function OwnData({ shared }: { shared: boolean }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [making, setMaking] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [word, setWord] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function make(as: "csv" | "json") {
    setMaking(as);
    setMsg(null);
    setFile(null);
    const res = await fetch(`${BASE}/api/export?as=${as}`).catch(() => null);
    setMaking(null);
    if (!res?.ok) return setMsg("Couldn't make the file. Check your connection and try again.");
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `el-mokh.${as}`;
    const f = new File([await res.blob()], name, { type: as === "csv" ? "text/csv" : "application/json" });
    // A home-screen app has no download bar: phones save through the share sheet, which needs its own tap.
    if (phone() && navigator.canShare?.({ files: [f] })) return setFile(f);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    setMsg(`Saved as ${name}.`);
  }

  return (
    <div className="sheet" style={{ gap: 12 }}>
      <div>
        <b style={{ fontFamily: "var(--head)" }}>Take a copy</b>
        <span className="note" style={{ display: "block" }}>Everything you saved, in a file you keep. It is readable by anyone who has it, so put it somewhere safe. {shared ? "Your password is" : "Keys and passwords are"} not in it.</span>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="pill sm" disabled={!!making} onClick={() => make("csv")}>{making === "csv" ? "Making it…" : "Records for Excel"}</button>
        <button type="button" className="pill sm" disabled={!!making} onClick={() => make("json")}>{making === "json" ? "Making it…" : "Everything"}</button>
      </div>
      {file && (
        <button type="button" className="pill sm lime" style={{ alignSelf: "flex-start" }} onClick={() => navigator.share({ files: [file] }).then(() => setFile(null)).catch(() => {})}>Save {file.name}</button>
      )}
      {msg && <p className="note" role="status" style={{ margin: 0 }}>{msg}</p>}

      <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
        <b style={{ fontFamily: "var(--head)" }}>Delete all my data</b>
        <span className="note" style={{ display: "block" }}>Erases your records, reminders, habits, chat and everything Mokh knows about you. Your account and settings stay.</span>
      </div>
      {!open ? (
        <button type="button" className="pill sm" style={{ alignSelf: "flex-start", color: "#ff8a7a" }} onClick={() => { setOpen(true); setMsg(null); }}>Delete all my data</button>
      ) : (
        <form
          style={{ display: "flex", flexDirection: "column", gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            setErr(null);
            const f = new FormData();
            f.set("password", pw);
            f.set("word", word);
            start(async () => {
              const r = await eraseMyData(f).catch(() => ({ error: "Couldn't reach El Mokh. Nothing was deleted." }));
              if (r.error) return setErr(r.error);
              localStorage.removeItem("mokh-outbox"); // lines still waiting to be sent would come back
              setOpen(false);
              setPw("");
              setWord("");
              setMsg("Done. Everything is erased and Mokh starts fresh.");
              router.refresh();
            });
          }}
        >
          <p className="empty" style={{ margin: 0, borderColor: "#ff6b57", color: "var(--ink)" }}>This can&apos;t be undone from the app. Take a copy first if you might want it. {shared ? "Our safety copies can still hold the old data for a while." : "Nightly backups on your server still hold the old data until they expire (14 days); copies you made elsewhere stay until you delete them."}</p>
          <label className="field">Your password
            <input className="input" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </label>
          <label className="field">Type DELETE to confirm
            <input className="input" value={word} onChange={(e) => setWord(e.target.value)} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} />
          </label>
          {err && <p className="note" role="alert" style={{ margin: 0, color: "#ff8a7a" }}>{err}</p>}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="pill sm" onClick={() => { setOpen(false); setPw(""); setWord(""); setErr(null); }}>Keep my data</button>
            <button className="pill sm" style={{ background: "#ff6b57", color: "#111" }} disabled={pending || !pw || word.trim().toUpperCase() !== "DELETE"}>{pending ? "Erasing…" : "Erase everything"}</button>
          </div>
        </form>
      )}
    </div>
  );
}
