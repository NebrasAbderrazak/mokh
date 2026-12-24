import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { amountText, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "@/lib/format";
import { IBack } from "@/components/Icons";
import { addManual } from "../../actions";

export default async function AddMoney({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  return (
    <main className="app">
      <header className="top">
        <Link href="/money" className="round" aria-label="Back"><IBack /></Link>
        <h1 className="h1" style={{ fontSize: 20 }}>Add by hand</h1>
        <span style={{ width: 44 }} />
      </header>
      <form action={addManual} className="sheet">
        <label className="field">Type
          <select className="input" name="kind" defaultValue="expense"><option value="expense">Expense</option><option value="income">Income</option></select>
        </label>
        <label className="field">Amount ({u.place.currency})
          <input className="input" name="amount" inputMode="decimal" required placeholder={amountText(2500, u.place)} autoFocus />
        </label>
        {sp.error === "amount" && <p className="err">Enter an amount above 0.</p>}
        <label className="field">Category
          <select className="input" name="category" defaultValue="Café">
            <optgroup label="Expense">{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</optgroup>
            <optgroup label="Income">{INCOME_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</optgroup>
          </select>
        </label>
        <label className="field">Label (optional)
          <input className="input" name="title" maxLength={80} placeholder="e.g. Coffee with Sami" />
        </label>
        <label className="field">When (empty = now)
          <input className="input" name="when" type="datetime-local" />
        </label>
        <button className="pill lime">Save</button>
      </form>
    </main>
  );
}
