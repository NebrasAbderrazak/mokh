import { brief, MAX_LINE } from "@/lib/limits";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { recordOf } from "@/lib/queries";
import { decimalsOf, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/format";
import { localText } from "@/lib/time";
import { IBack } from "@/components/Icons";
import { deleteRecord, saveRecord } from "../../actions";

/** Fix a wrong filing. */
export default async function RecordPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ back?: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const back = (await searchParams).back;
  const safeBack = back && back.startsWith("/") && !back.startsWith("//") ? back : "/";
  const r = /^[0-9a-f-]{36}$/.test(id) ? await recordOf(u.id, id) : null;
  if (!r) notFound();
  return (
    <main className="app">
      <header className="top">
        <Link href={safeBack} className="round" aria-label="Back"><IBack /></Link>
        <h1 className="h1" style={{ fontSize: 20 }}>Fix this</h1>
        <span style={{ width: 44 }} />
      </header>
      {r.raw && <p className="note" style={{ margin: "0 4px 10px" }}>You typed “{brief(r.raw)}”.</p>}
      <form action={saveRecord} className="sheet">
        <input type="hidden" name="id" value={r.id} />
        <input type="hidden" name="back" value={safeBack} />
        <label className="field">It is
          <select className="input" name="kind" defaultValue={r.kind}>
            <option value="expense">Expense</option><option value="income">Income</option><option value="debt">Debt</option><option value="sleep">Sleep</option><option value="note">Note</option>
          </select>
        </label>
        <label className="field">Label<input className="input" name="title" defaultValue={r.title} maxLength={80} /></label>
        <label className="field">Category (money)
          <select className="input" name="category" defaultValue={r.category ?? "Other"}>
            <optgroup label="Expense">{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</optgroup>
            <optgroup label="Income">{INCOME_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</optgroup>
          </select>
        </label>
        <label className="field">Amount ({u.place.currency})<input className="input" name="amount" inputMode="decimal" defaultValue={r.amountMillimes != null ? (r.amountMillimes / 1000).toFixed(decimalsOf(u.place.currency)) : ""} /></label>
        <div style={{ display: "flex", gap: 8 }}>
          <label className="field" style={{ flex: 1 }}>Person (debt)<input className="input" name="person" defaultValue={r.person ?? ""} maxLength={60} /></label>
          <label className="field" style={{ flex: 1 }}>Who owes
            <select className="input" name="direction" defaultValue={r.direction ?? "owed_to_me"}><option value="owed_to_me">They owe me</option><option value="i_owe">I owe them</option></select>
          </label>
        </div>
        <label className="field">Hours (sleep)<input className="input" name="hours" inputMode="decimal" defaultValue={r.quantity ?? ""} /></label>
        <label className="field">When<input className="input" name="when" type="datetime-local" defaultValue={localText(r.occurredAt, u.place).replace(" ", "T")} /></label>
        <label className="field">Note<textarea className="input" name="note" defaultValue={r.note} maxLength={MAX_LINE} /></label>
        <button className="pill lime">Save</button>
      </form>
      <form action={deleteRecord} style={{ marginTop: 10 }}>
        <input type="hidden" name="id" value={r.id} />
        <input type="hidden" name="back" value={safeBack} />
        <button className="pill" style={{ width: "100%", color: "var(--red)" }}>Delete</button>
      </form>
    </main>
  );
}
