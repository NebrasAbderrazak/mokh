"use client";
import { BASE } from "@/lib/base";
import Link from "next/link";
import { useState } from "react";
import type { Card, Point } from "@/lib/cards";
import { fmtDay, fmtTime, amountText, toMillimes } from "@/lib/format";
import { chime } from "@/lib/feel";
import { usePlace } from "./PlaceProvider";
import { fixHref, type FiledItem } from "./summary";

const LABEL = { reminder: "Remind me", expense: "Save it", memory: "Remember" } as const;

/** What matters on the photo: his words, then the printed ones, then the day it leads to. */
export function Points({ points }: { points: Point[] }) {
  const p = usePlace();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 4 }}>
      {points.map((x, i) => (
        <div key={i} className="point" style={{ animationDelay: `${0.5 + i * 0.18}s` }}>
          <div style={{ fontFamily: "var(--head)", fontWeight: 600, fontSize: 15 }}>{x.title}</div>
          <div style={{ fontSize: 14, lineHeight: 1.4, marginTop: 2, overflowWrap: "anywhere" }}>{x.note}</div>
          {x.quote && <blockquote dir="auto">“{x.quote}”</blockquote>}
          {x.date && (
            <div style={{ display: "inline-flex", gap: 6, alignItems: "baseline", marginTop: 8, background: "var(--lime)", borderRadius: 12, padding: "6px 11px", fontSize: 13 }}>
              <b style={{ fontFamily: "var(--head)" }}>{fmtDay(`${x.date.day}T12:00:00Z`, p)}</b>
              <span>{x.date.daysLeft > 1 ? `in ${x.date.daysLeft} days` : x.date.daysLeft === 1 ? "tomorrow" : x.date.daysLeft === 0 ? "today" : "already passed"}</span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** Things he offers to keep. Each one is saved by its own tap, never before. */
export function Offers({ cards, onSaved }: { cards: Card[]; onSaved: (kind: Card["kind"]) => void }) {
  return <div className="stack" style={{ gap: 8, marginTop: 4 }}>{cards.map((c) => <Offer key={c.id} card={c} onSaved={onSaved} />)}</div>;
}

function Offer({ card, onSaved }: { card: Card; onSaved: (kind: Card["kind"]) => void }) {
  const p = usePlace();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<FiledItem | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function keep() {
    setBusy(true);
    setErr(null);
    const r = await fetch(`${BASE}/api/keep`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(card) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { item?: FiledItem; error?: string } | null;
    setBusy(false);
    if (!r?.ok || !j?.item) return setErr(j?.error ?? "That didn't reach the server. Try again.");
    chime("filed");
    setSaved(j.item);
    onSaved(card.kind);
  }
  const under = card.kind === "reminder" && card.when ? `${fmtDay(card.when, p)}, ${fmtTime(card.when, p)}` : card.kind === "expense" && card.amount != null ? `${amountText(toMillimes(card.amount), p)} ${p.currency} · ${card.category}` : "In Memory";
  return (
    <div className="row" style={{ minHeight: 0, padding: "11px 12px 11px 14px", borderRadius: 16 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3, overflowWrap: "anywhere" }}>{card.title}</div>
        <div style={{ fontSize: 12.5, color: "var(--paper-mute)", marginTop: 2 }}>{under}</div>
        {err && <div role="alert" style={{ fontSize: 12.5, color: "#a3271b", marginTop: 4 }}>{err}</div>}
      </div>
      {saved ? (
        <Link href={fixHref(saved).replace("back=/", "back=/talk")} style={{ textDecoration: "none", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", padding: "10px 4px" }} aria-live="polite">✓ Saved ›</Link>
      ) : (
        <button type="button" className="pill dark sm" style={{ flex: "none" }} disabled={busy} onClick={keep}>{busy ? "…" : LABEL[card.kind]}</button>
      )}
    </div>
  );
}
