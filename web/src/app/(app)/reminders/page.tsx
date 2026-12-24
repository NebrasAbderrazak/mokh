import { requireUser } from "@/lib/auth";
import { remindersOf } from "@/lib/queries";
import { examplesFor } from "@/lib/place";
import { fmtTime } from "@/lib/format";
import { PushToggle } from "@/components/PushToggle";
import { Try } from "@/components/Try";
import { addReminder, deleteReminder, finishReminder } from "../actions";

const REPEAT = { none: "", daily: "every day", weekly: "every week", monthly: "every month", yearly: "every year" } as Record<string, string>;

export default async function Reminders() {
  const u = await requireUser();
  const all = await remindersOf(u.id);
  const open = all.filter((r) => !r.done && !r.sent);
  const past = all.filter((r) => r.done || r.sent).slice(-10).reverse();
  return (
    <main className="app">
      <header className="top"><h1 className="h1">Reminders</h1></header>
      <PushToggle />

      <div className="label">Coming up</div>
      <section className="stack">
        {open.map((r, i) => (
          <div key={r.id} className={i === 0 ? "card lime" : "row"} style={i === 0 ? { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 } : undefined}>
            <div className="main" style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, color: i === 0 ? "var(--lime-ink)" : "var(--mute)" }}>{fmtTime(r.dueAt, u.place, true)}{REPEAT[r.repeat] ? ` · ${REPEAT[r.repeat]}` : ""}</div>
              <b style={{ fontFamily: "var(--head)", fontWeight: 600, fontSize: 16, display: "block", overflowWrap: "anywhere" }}>{r.text}</b>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <form action={finishReminder}><input type="hidden" name="id" value={r.id} /><button className={`pill sm ${i === 0 ? "dark" : ""}`}>Done</button></form>
            </div>
          </div>
        ))}
        {!open.length && <div className="empty">Nothing coming up. Tell Mokh, or add one below.<Try lines={[examplesFor(u.place).remind, examplesFor(u.place).weekly]} /></div>}
      </section>

      <form action={addReminder} className="sheet" style={{ marginTop: 12 }}>
        <b style={{ fontFamily: "var(--head)" }}>New reminder</b>
        <input className="input" name="text" placeholder="Pay internet" required maxLength={200} />
        <input className="input" name="when" type="datetime-local" required aria-label="When" />
        <select className="input" name="repeat" aria-label="Repeat">
            <option value="none">Once</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option>
        </select>
        <button className="pill lime">Add</button>
      </form>

      {past.length > 0 && (
        <>
          <div className="label">Sent or done</div>
          <section className="stack">
            {past.map((r) => (
              <div key={r.id} className="row" style={{ opacity: 0.7 }}>
                <div className="main"><b>{r.text}</b><span>{fmtTime(r.dueAt, u.place, true)}</span></div>
                <form action={deleteReminder}><input type="hidden" name="id" value={r.id} /><button className="pill sm">Remove</button></form>
              </div>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
