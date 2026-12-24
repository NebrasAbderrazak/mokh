import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { entriesOf, fieldLabel, formatEntry, localDay, moduleOf, statsOf, type ModuleField } from "@/lib/modules";
import { fmtDay, fmtTime } from "@/lib/format";
import { Bars } from "@/components/Bars";
import { IBack } from "@/components/Icons";
import { deleteEntry, logModuleEntry, removeModule } from "../../actions";

/** The one generic screen every module uses: stat, chart, log form, entries. */
export default async function ModulePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const mod = await moduleOf(u.id, id);
  if (!mod) notFound();
  const { def } = mod;
  const entries = await entriesOf(u.id, mod.id);
  const st = statsOf(def, entries, u.place);
  const chartField = def.fields.find((f) => f.key === def.chart.field);
  const chartLabel = chartField ? `${fieldLabel(chartField)}, ${def.chart.agg === "avg" ? "daily average" : def.chart.agg === "max" ? "best of the day" : "per day"}` : "Times per day";
  const goalMet = def.goal ? st.doneThisPeriod >= def.goal.times : false;
  const today = localDay(new Date(), u.place);

  return (
    <main className="app">
      <header className="top">
        <Link href="/habits" className="round" aria-label="Back"><IBack /></Link>
        <h1 className="h1" style={{ fontSize: 24 }}>{def.emoji} {def.name}</h1>
        <span style={{ width: 44 }} />
      </header>

      <section className={`card ${goalMet ? "lime" : "paper"}`} style={{ padding: 20 }}>
        {def.goal ? (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12 }}>
            <div>
              <div style={{ fontSize: 12, opacity: 0.7 }}>Streak</div>
              <div className="big" style={{ fontSize: 44, lineHeight: 1 }}>🔥 {st.streak}<small> {def.goal.per}{st.streak === 1 ? "" : "s"}</small></div>
            </div>
            <div style={{ textAlign: "right", fontSize: 13 }}>
              <b style={{ fontFamily: "var(--head)", fontSize: 22 }}>{st.doneThisPeriod}/{def.goal.times}</b><br />{def.goal.per === "day" ? "today" : "this week"}
            </div>
          </div>
        ) : (
          <div>
            <div style={{ fontSize: 12, opacity: 0.7 }}>Logged</div>
            <div className="big" style={{ fontSize: 44, lineHeight: 1 }}>{st.count}<small> {st.count === 1 ? "time" : "times"}</small></div>
          </div>
        )}
        <div style={{ marginTop: 16 }}><Bars series={st.series} tone={goalMet ? "lime" : "paper"} height={70} /></div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, opacity: 0.6, marginTop: 4 }}><span>{chartLabel}</span><span>14 days</span></div>
        {Object.keys(st.fields).length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
            {def.fields.filter((f) => st.fields[f.key]).map((f) => (
              <span key={f.key} style={{ background: goalMet ? "rgba(11,11,11,0.08)" : "#f2f2f2", borderRadius: 12, padding: "6px 10px", fontSize: 12 }}>
                {f.label}: best {st.fields[f.key].max}{f.unit ? ` ${f.unit}` : ""} · avg {st.fields[f.key].avg}
              </span>
            ))}
          </div>
        )}
      </section>

      <form action={logModuleEntry} className="sheet" style={{ marginTop: 8 }}>
        <input type="hidden" name="moduleId" value={mod.id} />
        <b style={{ fontFamily: "var(--head)" }}>Log {def.name.toLowerCase()}</b>
        {def.fields.length > 0 && (
          <div className="grid2">
            {def.fields.map((f) => <FieldInput key={f.key} f={f} />)}
          </div>
        )}
        <label className="field">Day<input className="input" type="date" name="day" defaultValue={today} max={today} /></label>
        <button className="pill lime">{def.kind === "habit" && !def.fields.length ? "Done ✓" : "Log it"}</button>
        <p className="note" style={{ margin: 0 }}>Or just tell Mokh, like “{example(def.name, def.fields)}”.</p>
      </form>

      <section style={{ marginTop: 16 }}>
        <div className="k" style={{ fontSize: 13, color: "var(--mute)", marginBottom: 8 }}>History</div>
        {entries.length === 0 && <p className="empty">Nothing logged yet.</p>}
        <div className="stack" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {entries.slice(0, 60).map((e) => (
            <div key={e.id} className="row">
              <div className="main">
                <b>{formatEntry(def, e.data)}</b>
                <span>{fmtDay(e.at, u.place)} · {fmtTime(e.at, u.place)}{e.raw ? ` · “${e.raw}”` : ""}</span>
              </div>
              <form action={deleteEntry.bind(null, e.id, mod.id)}>
                <button className="round" aria-label="Delete entry" style={{ width: 36, height: 36, fontSize: 16 }}>×</button>
              </form>
            </div>
          ))}
        </div>
      </section>

      <section className="sheet" style={{ marginTop: 16 }}>
        <div style={{ fontSize: 13, color: "var(--mute)", lineHeight: 1.5 }}>
          {def.kind === "habit" ? "Habit" : "Tracker"}
          {def.goal ? ` · goal ${goalText(def)}` : ""}
          {def.reminder ? ` · reminder ${def.reminder.repeat} at ${def.reminder.time}` : ""}
          {" · "}built {fmtDay(mod.createdAt, u.place)}
        </div>
        <form action={removeModule.bind(null, mod.id)}>
          <button className="pill ghost sm" style={{ color: "var(--ink)", borderColor: "var(--line)" }}>Remove this tracker</button>
        </form>
      </section>
    </main>
  );
}

function FieldInput({ f }: { f: ModuleField }) {
  const name = `f_${f.key}`;
  const label = fieldLabel(f);
  const wide = f.type === "text" ? { gridColumn: "1 / -1" } : undefined;
  if (f.type === "number") return <label className="field">{label}<input className="input" name={name} inputMode="decimal" /></label>;
  if (f.type === "rating")
    return (
      <label className="field" style={{ gridColumn: "1 / -1" }}>{label}
        <select className="input" name={name} defaultValue=""><option value="">—</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} {["😞", "🙁", "😐", "🙂", "😄"][n - 1]}</option>)}</select>
      </label>
    );
  if (f.type === "yesno") return <label className="field">{label}<select className="input" name={name} defaultValue=""><option value="">—</option><option value="yes">Yes</option><option value="no">No</option></select></label>;
  if (f.type === "choice") return <label className="field">{label}<select className="input" name={name} defaultValue=""><option value="">—</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select></label>;
  return <label className="field" style={wide}>{label}<input className="input" name={name} maxLength={300} /></label>;
}

function example(name: string, fields: ModuleField[]) {
  const n = fields.find((f) => f.type === "number");
  const r = fields.find((f) => f.type === "rating");
  if (r) return `${name.toLowerCase()} 4`;
  if (n) return `${name.toLowerCase()} ${n.unit === "min" ? 20 : 2}${n.unit ? ` ${n.unit}` : ""}`;
  return `${name.toLowerCase()} done`;
}

function goalText(def: { goal: { per: string; times: number; field: string | null } | null; fields: ModuleField[] }) {
  if (!def.goal) return "";
  const f = def.fields.find((x) => x.key === def.goal!.field);
  if (f) return `${def.goal.times} ${f.unit ?? f.label.toLowerCase()} a ${def.goal.per}`;
  return def.goal.per === "week" ? `${def.goal.times} days a week` : `${def.goal.times}× a day`;
}
