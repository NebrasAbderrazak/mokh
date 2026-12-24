"use client";
import { useState } from "react";
import { deleteMemory } from "@/app/(app)/actions";
import { Try } from "./Try";

export function MemoryList({ facts }: { facts: { id: string; text: string; topic: string | null; learned: boolean; day: string }[] }) {
  const [q, setQ] = useState("");
  const shown = q ? facts.filter((f) => `${f.text} ${f.topic ?? ""}`.toLowerCase().includes(q.toLowerCase())) : facts;
  return (
    <>
      <div className="label">{facts.length} {facts.length === 1 ? "fact" : "facts"}</div>
      {facts.length > 4 && <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search memory" style={{ marginBottom: 8 }} />}
      <section className="stack">
        {shown.map((f) => (
          <div key={f.id} className="row" style={{ alignItems: "flex-start" }}>
            <div className="main" style={{ whiteSpace: "normal" }}>
              <div style={{ fontSize: 15, lineHeight: 1.35, overflowWrap: "anywhere" }}>{f.text}</div>
              <span>{f.topic ? `${f.topic} · ` : ""}{f.learned ? "learned in Talk · " : ""}{f.day}</span>
            </div>
            <form action={deleteMemory}><input type="hidden" name="id" value={f.id} /><button className="pill sm" aria-label="Forget this">Forget</button></form>
          </div>
        ))}
        {!facts.length && <div className="empty">Nothing yet. Talk to Mokh about your life, or tell him things worth keeping.<Try lines={["remember my shoe size is 43", "my passport expires in March 2028"]} /></div>}
      </section>
    </>
  );
}
