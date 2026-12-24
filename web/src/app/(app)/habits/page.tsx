import Link from "next/link";
import { CountUp } from "@/components/CountUp";
import { and, desc, eq, gte, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { entriesOf, formatEntry, modulesOf, statsOf, TEMPLATES } from "@/lib/modules";
import { fmtDay } from "@/lib/format";
import { Bars } from "@/components/Bars";
import { addTemplate } from "../actions";

export default async function Habits() {
  const u = await requireUser();
  const mods = await modulesOf(u.id);
  const cards = await Promise.all(mods.map(async (m) => ({ m, st: statsOf(m.def, await entriesOf(u.id, m.id), u.place) })));

  // Sleep is a record kind of its own; show the last 7 nights here.
  const d = await db();
  const sleep = await d
    .select()
    .from(schema.records)
    .where(and(eq(schema.records.userId, u.id), eq(schema.records.kind, "sleep"), isNull(schema.records.deletedAt), gte(schema.records.occurredAt, new Date(Date.now() - 7 * 864e5))))
    .orderBy(desc(schema.records.occurredAt));
  const hours = sleep.map((r) => r.quantity ?? 0).filter((h) => h > 0);
  const avg = hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null;

  const names = new Set(mods.map((m) => m.def.name.toLowerCase()));
  const starters = Object.entries(TEMPLATES).filter(([, t]) => !names.has(t.name.toLowerCase()));

  return (
    <main className="app">
      <header className="top"><h1 className="h1">Habits</h1><Link href="/report" className="pill sm lime">📊 Your week</Link></header>

      <section className="card paper" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <div className="k" style={{ fontSize: 12, color: "var(--paper-mute)" }}>😴 Sleep · last 7 nights</div>
          <div className="big" style={{ fontSize: 34, marginTop: 4 }}>{avg != null ? <><CountUp value={Number(avg)} decimals={Number.isInteger(Number(avg)) ? 0 : 1} /><small> h avg</small></> : "—"}</div>
          <div style={{ fontSize: 13, color: "var(--paper-mute)" }}>{hours.length ? `${hours.length} night${hours.length === 1 ? "" : "s"} logged` : "Tell Mokh “slept 7h”."}</div>
        </div>
        {sleep[0] && <div style={{ textAlign: "right", fontSize: 13, color: "var(--paper-mute)" }}>Last<br /><b style={{ color: "var(--paper-ink)", fontSize: 18 }}>{sleep[0].quantity}h</b><br />{fmtDay(sleep[0].occurredAt, u.place)}</div>}
      </section>

      <div className="grid2" style={{ marginTop: 8 }}>
        {cards.map(({ m, st }) => {
          const goalMet = m.def.goal ? st.doneThisPeriod >= m.def.goal.times : false;
          return (
            <Link key={m.id} href={`/habits/${m.id}`} className={`card tile ${goalMet ? "lime" : ""}`} style={{ height: 156 }}>
              <div>
                <div className="k">{m.def.emoji} {m.def.goal ? `${st.doneThisPeriod}/${m.def.goal.times} ${m.def.goal.per === "day" ? "today" : "this week"}` : `${st.count} logged`}</div>
                <div className="t">{m.def.name}</div>
              </div>
              <Bars series={st.series} tone={goalMet ? "lime" : "dark"} height={34} decorative />
              <div style={{ fontSize: 12, color: goalMet ? "var(--lime-ink)" : "var(--mute)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {m.def.goal ? `🔥 ${st.streak} ${m.def.goal.per}${st.streak === 1 ? "" : "s"} streak` : st.last ? formatEntry(m.def, st.last.data) : "Nothing yet"}
              </div>
            </Link>
          );
        })}
        <Link href="/talk" className="card tile" style={{ height: 156, border: "1.5px dashed #3a3a3a", background: "transparent" }}>
          <div className="t" style={{ fontSize: 16 }}>+ New tracker</div>
          <div style={{ fontSize: 13, color: "var(--mute)", lineHeight: 1.35 }}>Ask Mokh: “track my water, 8 glasses a day”.</div>
        </Link>
      </div>

      {starters.length > 0 && (
        <section style={{ marginTop: 18 }}>
          <div className="k" style={{ fontSize: 13, color: "var(--mute)", marginBottom: 8 }}>Starters, one tap</div>
          <div className="chips">
            {starters.map(([key, t]) => (
              <form key={key} action={addTemplate.bind(null, key)}>
                <button className="chip" style={{ height: 44, fontSize: 15, padding: "0 16px" }}>{t.emoji} {t.name}</button>
              </form>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
