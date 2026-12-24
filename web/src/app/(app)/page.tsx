import { brief } from "@/lib/limits";
import { BASE } from "@/lib/base";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { lastCapture, nextReminder, settingsOf, todayRecords, upcomingReminders } from "@/lib/queries";
import { fmtTime, amountText } from "@/lib/format";
import { isOpen } from "@/lib/open";
import { examplesFor, type Place } from "@/lib/place";
import { HomeHero } from "@/components/HomeHero";
import { Welcome } from "@/components/Welcome";
import { Try } from "@/components/Try";
import { IBell, IGear, IMic, ISearch, IStar } from "@/components/Icons";
import type { RecordView } from "@/lib/queries";

export default async function Home() {
  const u = await requireUser();
  const ex = examplesFor(u.place);
  const [last, today, next, s, upcoming] = await Promise.all([lastCapture(u.id), todayRecords(u.id), nextReminder(u.id), settingsOf(u.id), upcomingReminders(u.id)]);
  return (
    <main className="app">
      <header className="top">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <img className="logo" src={`${BASE}/brand/el-mokh-logo.svg`} alt="el mokh" width={97} height={30} />
          <Link href="/settings" className="round" aria-label="Settings" style={{ width: 36, height: 36, background: "transparent", color: "var(--mute)" }}><IGear size={18} /></Link>
          <Link href="/memory" className="round" aria-label="Memory" style={{ width: 36, height: 36, background: "transparent", color: "var(--mute)", marginLeft: -6 }}><IStar size={18} /></Link>
          <Link href="/search" className="round" aria-label="Search" style={{ width: 36, height: 36, background: "transparent", color: "var(--mute)", marginLeft: -6 }}><ISearch size={18} /></Link>
        </div>
        <Link href="/talk" className="pill lime" aria-label="Talk to Mokh"><IMic size={16} />Talk<span className="hide-narrow">&nbsp;to Mokh</span></Link>
      </header>

      <HomeHero last={last} connected={s.connected} open={isOpen()} />

      <div className="label">Earlier today</div>
      {today.length ? (
        <section className="grid2">
          {today.slice(0, 6).map((r) => <Tile key={r.id} r={r} p={u.place} />)}
        </section>
      ) : (
        <div className="empty">
          Nothing yet today. Type anything above, or tap one to try:
          <Try lines={[ex.coffee, ex.slept, ex.owes, ex.remind]} />
        </div>
      )}

      {next && (
        <Link href="/reminders" className="card lime" style={{ marginTop: 8, display: "flex", alignItems: "center", justifyContent: "space-between", textDecoration: "none", minHeight: 70 }}>
          <div>
            <div style={{ fontSize: 11, color: "var(--lime-ink)" }}>Reminder · {fmtTime(next.dueAt, u.place, true)}</div>
            <div style={{ fontFamily: "var(--head)", fontWeight: 600, fontSize: 17 }}>{next.text}</div>
          </div>
          <IBell />
        </Link>
      )}
      <div className="label">Coming up</div>
      {upcoming.length ? (
        <section className="stack">
          {upcoming.map((r) => {
            const n = daysUntil(r.dueAt, u.place);
            return (
              <Link key={r.id} href="/reminders" className="row">
                <div className="main"><b>{r.text}</b><span>{fmtTime(r.dueAt, u.place, true)}</span></div>
                <span className="amt">{n === 0 ? "Today" : n === 1 ? "1 day" : `${n} days`}</span>
              </Link>
            );
          })}
        </section>
      ) : (
        <div className="empty">No upcoming reminders.</div>
      )}
      {!isOpen() && <Welcome isNew={!last && !today.length} />}
    </main>
  );
}

/** Whole calendar days from today to the due day, where they live. */
function daysUntil(iso: string, p: Place): number {
  const key = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: p.tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return Math.round((Date.parse(key(new Date(iso))) - Date.parse(key(new Date()))) / 86400000);
}

function Tile({ r, p }: { r: RecordView; p: Place }) {
  const kind = { expense: r.category ?? "Expense", income: "Income", debt: "Debt", sleep: "Sleep", note: "Note" }[r.kind] ?? r.kind;
  return (
    <Link href={`/record/${r.id}?back=/`} className="card tile">
      <div>
        <div className="k">{kind} · {fmtTime(r.occurredAt, p)}</div>
        <div className="t">{r.kind === "note" ? brief(r.note || r.raw, 60) : r.title}</div>
      </div>
      {r.kind === "sleep" ? (
        <div className="big">{r.quantity} <small>h</small></div>
      ) : r.amountMillimes != null ? (
        <div className={`big ${r.kind === "income" || (r.kind === "debt" && r.direction === "owed_to_me") ? "pos" : ""}`}>
          {r.kind === "income" || (r.kind === "debt" && r.direction === "owed_to_me") ? "+" : r.kind === "debt" ? "-" : ""}
          {amountText(r.amountMillimes, p)} <small>{p.currency}</small>
        </div>
      ) : null}
    </Link>
  );
}
