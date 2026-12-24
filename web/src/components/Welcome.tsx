"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { buzz } from "@/lib/feel";

const STEPS = [
  { title: "Hi, I'm Mokh.", body: "Tell me what you spend, owe, sleep or need to remember, in Darija, French or English. A few words are enough.", example: "kahwa 2.5" },
  { title: "Ask me about it.", body: "I answer only from what you told me, and I show the entries I used.", example: "9adeh srafet had chhar?" },
  { title: "I'll remind you.", body: "Say when, and I'll send a notification to your phone.", example: "fakarni ghodwa 9 nkhallas internet" },
];

/** Three short steps the first time someone opens the app with nothing saved yet. */
export function Welcome({ isNew }: { isNew: boolean }) {
  const [step, setStep] = useState<number | null>(null);
  useEffect(() => {
    if (isNew && !localStorage.getItem("mokh-welcomed")) setStep(0);
  }, [isNew]);
  if (step == null) return null;
  const s = STEPS[step];
  const done = () => {
    localStorage.setItem("mokh-welcomed", "1");
    setStep(null);
    const box = document.getElementById("cap") as HTMLInputElement | null;
    box?.focus();
  };
  const next = () => {
    buzz("tap");
    if (step < STEPS.length - 1) setStep(step + 1);
    else done();
  };
  return (
    <div className="welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
      <div className="sheetw" key={step}>
        <div className="steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>{STEPS.map((_, i) => <i key={i} className={i <= step ? "on" : ""} />)}</div>
        <h2 id="welcome-title" className="h1" style={{ fontSize: 28, lineHeight: 1.05, letterSpacing: "-0.03em", margin: 0 }}>{s.title}</h2>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: "#4a4a4a" }}>{s.body}</p>
        <div style={{ background: "#f2f2f2", borderRadius: 16, padding: "12px 14px", fontFamily: "var(--head)", fontWeight: 600, fontSize: 16 }}>“{s.example}”</div>
        {step === 2 && (
          <p className="note" style={{ margin: 0, color: "#6b6b6b" }}>
            Notifications are set up in <Link href="/reminders" onClick={done} style={{ color: "inherit", fontWeight: 600 }}>Reminders ›</Link>. On iPhone, add El Mokh to your Home Screen first.
          </p>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
          <button type="button" onClick={done} style={{ background: "none", border: 0, color: "#6b6b6b", fontSize: 14, padding: "10px 4px" }}>Skip</button>
          <button type="button" className="pill dark" onClick={next} autoFocus>{step < STEPS.length - 1 ? "Next" : "Start"}</button>
        </div>
      </div>
    </div>
  );
}
