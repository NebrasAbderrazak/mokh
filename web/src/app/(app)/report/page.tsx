import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { computeFacts, isWeekKey, savedReport, shiftWeek, weekStartOf, type Fact } from "@/lib/report";
import { amountText } from "@/lib/format";
import type { Place } from "@/lib/place";
import { fromLocal } from "@/lib/time";
import { IBack, INext } from "@/components/Icons";
import { WriteButton } from "@/components/WriteButton";
import { writeWeek } from "../actions";

const show = (v: number, unit: string, p: Place) => (unit === p.currency ? `${amountText(Math.round(v * 1000), p)} ${unit}` : unit === "/5" ? `${v}/5` : `${v}${unit === "h" ? "h" : unit ? ` ${unit}` : ""}`);
type Fmt = (v: number, unit: string) => string;
const span = (ws: string) => {
  const f = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const a = new Date(`${ws}T00:00:00Z`), b = new Date(a.getTime() + 6 * 864e5);
  return `${f.format(a)} – ${f.format(b)}`;
};

function Delta({ f, fmt, lowerIsGood = false, ongoing }: { f: Fact; fmt: Fmt; lowerIsGood?: boolean; ongoing: boolean }) {
  const vs = ongoing ? "vs same days last week" : "vs last week";
  if (f.prev == null) return null;
  const diff = Math.round((f.value - f.prev) * 1000) / 1000;
  if (!diff) return <span className="dl">same {ongoing ? "as those days last week" : "as last week"}</span>;
  const up = diff > 0;
  const good = lowerIsGood ? !up : up;
  return <span className={`dl ${good ? "good" : ""}`}>{up ? "▲" : "▼"} {fmt(Math.abs(diff), f.unit)} {vs}</span>;
}

/** The numbers behind a line of Mokh's read, as chips. */
function Cites({ ids, facts, fmt }: { ids: string[]; facts: Fact[]; fmt: Fmt }) {
  return (
    <div className="chips" style={{ marginTop: 6 }}>
      {ids.map((id) => facts.find((f) => f.id === id)).filter((f): f is Fact => !!f).map((f) => (
        <span key={f.id} className="chip cite">
          {f.compare ? `${f.compare.a} ${fmt(f.value, f.unit)} (${f.compare.na}d) · ${f.compare.b} ${fmt(f.prev ?? 0, f.unit)} (${f.compare.nb}d)` : `${f.label}: ${fmt(f.value, f.unit)}${f.prev != null ? ` · last week ${fmt(f.prev, f.unit)}` : ""}`}
        </span>
      ))}
    </div>
  );
}

export default async function Report({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const u = await requireUser();
  const current = weekStartOf(u.place);
  const fmt: Fmt = (v, unit) => show(v, unit, u.place);
  const q = (await searchParams).week;
  const ws = isWeekKey(q) && q <= current ? q : current;
  const now = ws === current ? new Date() : fromLocal(`${shiftWeek(ws, 1)}T00:00`, u.place);
  const [live, saved] = await Promise.all([computeFacts(u.id, ws, ws === current ? new Date() : new Date(now.getTime() - 1)), savedReport(u.id, ws)]);
  const facts = live.facts;
  const by = (g: Fact["group"]) => facts.filter((f) => f.group === g);
  const spent = facts.find((f) => f.id === "money.spent");
  const ongoing = ws === current && live.daysElapsed < 7;

  return (
    <main className="app">
      <header className="top">
        <Link href={`/report?week=${shiftWeek(ws, -1)}`} className="round" aria-label="Previous week"><IBack /></Link>
        <div style={{ textAlign: "center" }}>
          <h1 className="h1" style={{ fontSize: 24 }}>Your week</h1>
          <div style={{ fontSize: 13, color: "var(--mute)" }}>{span(ws)}{ongoing ? ` · day ${live.daysElapsed} of 7` : ""}</div>
        </div>
        {ws < current ? <Link href={`/report?week=${shiftWeek(ws, 1)}`} className="round" aria-label="Next week"><INext /></Link> : <span style={{ width: 44 }} />}
      </header>

      <section className="card paper" style={{ padding: 20 }}>
        <div className="k" style={{ fontSize: 12, color: "var(--paper-mute)" }}>Mokh&apos;s read{saved?.text ? ` · written ${new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: u.place.tz }).format(saved.createdAt)}` : ""}</div>
        {saved?.text ? (
          <>
            <h2 className="h1" style={{ fontSize: 24, lineHeight: 1.1, margin: "6px 0 10px" }}>{saved.text.headline}</h2>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 12 }}>
              {saved.text.lines.map((l, i) => (
                <li key={i} style={{ fontSize: 15, lineHeight: 1.4 }}>
                  {l.text}
                  <Cites fmt={fmt} ids={l.fact_ids} facts={saved.facts.facts} />
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p style={{ fontSize: 15, color: "var(--paper-mute)", margin: "6px 0 0" }}>
            {facts.length ? "Mokh writes this every Sunday at 20:00. Want it now?" : "Nothing logged this week yet. Tell Mokh what you spend, sleep and track."}
          </p>
        )}
        {facts.length > 0 && (
          <form action={writeWeek} style={{ marginTop: 14 }}>
            <input type="hidden" name="week" value={ws} />
            <WriteButton label={saved?.text ? "Rewrite with today's numbers" : "Write my week"} className={`pill sm ${saved?.text ? "ghost" : "dark"}`} />
          </form>
        )}
      </section>

      {spent && (
        <section className="card" style={{ marginTop: 8 }}>
          <div className="k">💸 Money{ongoing ? " so far" : ""}</div>
          <div className="big" style={{ fontSize: 30, marginTop: 4 }}>{fmt(spent.value, u.place.currency)}</div>
          <Delta fmt={fmt} f={spent} lowerIsGood ongoing={ongoing} />
          <div style={{ display: "grid", gap: 6, marginTop: 12 }}>
            {by("money").filter((f) => f.id !== "money.spent").map((f) => (
              <div key={f.id} className="row" style={{ background: "var(--card-2)" }}>
                <div><div style={{ fontWeight: 600 }}>{f.label}</div>{f.note && <div style={{ fontSize: 12, color: "var(--mute)" }}>{f.note}</div>}</div>
                <div style={{ textAlign: "right" }}><b>{fmt(f.value, f.unit)}</b><br /><Delta fmt={fmt} f={f} lowerIsGood={f.id.startsWith("money.cat")} ongoing={ongoing} /></div>
              </div>
            ))}
          </div>
        </section>
      )}

      {by("sleep").length > 0 && (
        <section className="card" style={{ marginTop: 8 }}>
          <div className="k">😴 Sleep</div>
          <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
            {by("sleep").map((f) => (
              <div key={f.id} className="row" style={{ background: "var(--card-2)" }}>
                <div><div style={{ fontWeight: 600 }}>{f.label}</div>{f.note && <div style={{ fontSize: 12, color: "var(--mute)" }}>{f.note}</div>}</div>
                <div style={{ textAlign: "right" }}><b>{fmt(f.value, f.unit)}</b><br /><Delta fmt={fmt} f={f} ongoing={ongoing} /></div>
              </div>
            ))}
          </div>
        </section>
      )}

      {by("tracker").length > 0 && (
        <section className="card" style={{ marginTop: 8 }}>
          <div className="k">🔥 Trackers</div>
          <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
            {by("tracker").map((f) => (
              <div key={f.id} className="row" style={{ background: "var(--card-2)" }}>
                <div><div style={{ fontWeight: 600 }}>{f.label}</div>{f.note && <div style={{ fontSize: 12, color: "var(--mute)" }}>{f.note}</div>}</div>
                <div style={{ textAlign: "right" }}><b>{fmt(f.value, f.unit)}</b><br /><Delta fmt={fmt} f={f} ongoing={ongoing} /></div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card" style={{ marginTop: 8 }}>
        <div className="k">🔎 Patterns · last 4 weeks</div>
        {by("pattern").length ? (
          <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
            {by("pattern").map((f) => (
              <div key={f.id} className="row" style={{ background: "var(--card-2)", display: "block" }}>
                <div style={{ fontWeight: 600, marginBottom: 6 }}>{f.label}</div>
                <div style={{ display: "flex", gap: 8 }}>
                  <div style={{ flex: 1 }}><b style={{ fontSize: 20 }}>{fmt(f.value, f.unit)}</b><div style={{ fontSize: 12, color: "var(--mute)" }}>{f.compare!.a} · {f.compare!.na} days</div></div>
                  <div style={{ flex: 1 }}><b style={{ fontSize: 20 }}>{fmt(f.prev ?? 0, f.unit)}</b><div style={{ fontSize: 12, color: "var(--mute)" }}>{f.compare!.b} · {f.compare!.nb} days</div></div>
                </div>
              </div>
            ))}
            <p style={{ fontSize: 12, color: "var(--mute)", margin: "4px 2px 0" }}>Days that go together, not proof of cause. Few days means it&apos;s early.</p>
          </div>
        ) : (
          <p style={{ fontSize: 13, color: "var(--mute)", margin: "6px 0 0" }}>No clear pattern yet. Mokh needs at least 3 days on each side, like sleep and mood logged on the same days.</p>
        )}
      </section>
    </main>
  );
}
