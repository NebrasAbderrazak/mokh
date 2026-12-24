"use client";
import { useState, useTransition } from "react";
import { saveBrief, sendBriefNow } from "@/app/(app)/actions";

const HOURS = [null, 8, 9, 13, 18, 21] as const;

/** Mokh's one message a day: off or an hour, and a button to get one now. */
export function BriefSetting({ hour }: { hour: number | null }) {
  const [h, setH] = useState(hour);
  const hours = hour != null && !HOURS.some((v) => v === hour) ? [...HOURS, hour].sort((a, b) => (a ?? 0) - (b ?? 0)) : HOURS;
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const pick = (v: number | null) => {
    setH(v);
    const f = new FormData();
    f.set("hour", v == null ? "" : String(v));
    start(() => saveBrief(f));
  };
  return (
    <div className="sheet" style={{ gap: 10 }}>
      <div>
        <b style={{ fontFamily: "var(--head)" }}>Mokh writes first</b>
        <span className="note" style={{ display: "block" }}>One notification a day at most, about something real: today's plans, a project, someone who owes you. If he has nothing worth saying, he stays quiet. The text shows on your lock screen.</span>
      </div>
      <div className="chips" role="radiogroup" aria-label="Time of Mokh's message">
        {hours.map((v) => (
          <button key={String(v)} type="button" className="chip" role="radio" aria-checked={h === v} aria-pressed={h === v} onClick={() => pick(v)}>
            {v == null ? "Off" : `${v}:00`}
          </button>
        ))}
      </div>
      <button type="button" className="pill sm" style={{ alignSelf: "flex-start" }} disabled={pending} onClick={() => start(async () => setMsg(await sendBriefNow()))}>
        {pending ? "…" : "Send me one now"}
      </button>
      {msg && <p className="note" role="status" style={{ margin: 0 }}>{msg}</p>}
    </div>
  );
}
