import { brief } from "@/lib/limits";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { moneyMonth, subscriptionsOf } from "@/lib/queries";
import { budgetsOf } from "@/lib/budgets";
import { fmtDay, monthKey, monthLabel, shiftMonth, amountText, amountShort } from "@/lib/format";
import { IBack, INext } from "@/components/Icons";
import { MokhView } from "@/components/MokhView";
import { CountUp } from "@/components/CountUp";
import { Try } from "@/components/Try";

/** Counts up to an amount, with as many decimals as amountShort would show. */
const Amount = ({ m }: { m: number }) => <CountUp value={m / 1000} decimals={amountShort(m).split(".")[1]?.length ?? 0} />;
import { addSubscription, saveBudget, settleDebt, stopSubscription } from "../actions";
import { saveBalances } from "./actions";
import { balancesOf, spentLast30 } from "@/lib/balances";
import { ACCOUNTS, examplesFor } from "@/lib/place";

/** Spent against a budget: a thin bar, lime while fine, amber from 80%, red at the limit. */
function BudgetBar({ spent, limit, onLime }: { spent: number; limit: number; onLime?: boolean }) {
  const p = spent / limit;
  const color = p >= 1 ? "#ff6b5e" : p >= 0.8 ? "#ffb547" : onLime ? "var(--paper-ink)" : "var(--lime)";
  return (
    <div role="meter" aria-valuemin={0} aria-valuemax={limit / 1000} aria-valuenow={spent / 1000} aria-label={`${amountShort(spent)} of ${amountShort(limit)} spent`} style={{ height: 5, borderRadius: 3, background: onLime ? "rgba(0,0,0,.15)" : "#333", overflow: "hidden", marginTop: 6 }}>
      <div style={{ width: `${Math.min(100, p * 100)}%`, height: "100%", background: color, borderRadius: 3, transition: "width .6s ease" }} />
    </div>
  );
}

type SP = Promise<{ m?: string; tab?: string; cat?: string }>;

export default async function Money({ searchParams }: { searchParams: SP }) {
  const u = await requireUser();
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : monthKey(u.place);
  const tab = sp.tab === "subs" ? "subs" : sp.tab === "debts" ? "debts" : "cats";
  const [data, budgets, held, spent30] = await Promise.all([moneyMonth(u.id, month), budgetsOf(u.id), balancesOf(u.id), spentLast30(u.id)]);
  const ex = examplesFor(u.place);
  // One they unticked still shows while there is money in it, so the total always adds up.
  const accounts = ACCOUNTS.filter((a) => u.place.accounts.includes(a.key) || held.some((b) => b.account === a.key && b.amountMillimes > 0));
  const heldTotal = held.reduce((s, b) => s + b.amountMillimes, 0);
  const lasts = spent30.total > 0 && spent30.days >= 7 ? Math.floor(heldTotal / (spent30.total / spent30.days)) : null; // a day or two of spending says nothing yet
  const budgetOf = (cat: string) => budgets.find((b) => b.category === cat)?.limitMillimes ?? null;
  const subs = tab === "subs" ? await subscriptionsOf(u.id) : [];
  const q = (p: Record<string, string>) => "?" + new URLSearchParams({ m: month, ...p }).toString();
  const isNow = month === monthKey(u.place);
  const [my, mm] = month.split("-").map(Number);
  const today = Number(new Intl.DateTimeFormat("en-GB", { timeZone: u.place.tz, day: "numeric" }).format(new Date()));
  const daysLeft = new Date(Date.UTC(my, mm, 0)).getUTCDate() - today;

  if (sp.cat) {
    const list = data.records.filter((r) => r.kind === "expense" && (r.category ?? "Other") === sp.cat);
    const total = list.reduce((s, r) => s + (r.amountMillimes ?? 0), 0);
    return (
      <main className="app">
        <header className="top">
          <Link href={`/money${q({})}`} className="round" aria-label="Back"><IBack /></Link>
          <h1 className="h1" style={{ fontSize: 20 }}>{sp.cat}</h1>
          <span style={{ width: 44 }} />
        </header>
        <div className="card lime" style={{ marginBottom: 10 }}>
          <div className="k" style={{ fontSize: 12, color: "var(--lime-ink)" }}>{monthLabel(month)}</div>
          <div className="big">{amountText(total, u.place)} <small>{u.place.currency}</small></div>
          <div style={{ fontSize: 12, color: "var(--lime-ink)" }}>{list.length} {list.length === 1 ? "entry" : "entries"}{budgetOf(sp.cat) ? ` · budget ${amountShort(budgetOf(sp.cat)!)} ${u.place.currency} (${Math.round((total / budgetOf(sp.cat)!) * 100)}%)` : ""}</div>
          {budgetOf(sp.cat) && <BudgetBar spent={total} limit={budgetOf(sp.cat)!} onLime />}
        </div>
        <form action={saveBudget} className="sheet" style={{ marginBottom: 10, flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <input type="hidden" name="category" value={sp.cat} />
          <label className="field" style={{ flex: 1 }}>Monthly budget ({u.place.currency})
            <input className="input" name="limit" inputMode="decimal" defaultValue={budgetOf(sp.cat) ? budgetOf(sp.cat)! / 1000 : ""} placeholder="e.g. 60, empty for none" />
          </label>
          <button className="pill sm lime" style={{ height: 48 }}>Save</button>
        </form>
        <div className="stack">
          {list.map((r) => (
            <Link key={r.id} href={`/record/${r.id}?back=${encodeURIComponent(`/money${q({ cat: sp.cat! })}`)}`} className="row">
              <div className="main"><b>{r.title}</b><span>{fmtDay(r.occurredAt, u.place)}{r.raw ? ` · “${brief(r.raw)}”` : ""}</span></div>
              <div className="amt">{amountText(r.amountMillimes, u.place)}</div>
            </Link>
          ))}
        </div>
      </main>
    );
  }

  return (
    <main className="app">
      <header className="top">
        <h1 className="h1">Money</h1>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <Link href={`/money${q({ m: shiftMonth(month, -1), tab })}`} className="round" aria-label="Previous month"><IBack size={18} /></Link>
          <span style={{ fontFamily: "var(--head)", fontWeight: 600, fontSize: 14, minWidth: 104, textAlign: "center" }}>{monthLabel(month)}</span>
          {isNow ? <span className="round" style={{ opacity: 0.3 }} aria-hidden><INext size={18} /></span> : <Link href={`/money${q({ m: shiftMonth(month, 1), tab })}`} className="round" aria-label="Next month"><INext size={18} /></Link>}
        </div>
      </header>

      <section className="paper" style={{ padding: 20, minHeight: 200, marginTop: 6 }}>
        <div style={{ fontSize: 13, color: "var(--paper-mute)" }}>Spent {isNow ? "this month" : "in " + monthLabel(month)}</div>
        <div style={{ fontFamily: "var(--head)", fontWeight: 700, fontSize: 52, lineHeight: 1, letterSpacing: "-0.04em", marginTop: 6 }}><Amount m={data.spent} /></div>
        <div style={{ fontFamily: "var(--head)", fontWeight: 600, fontSize: 16, marginTop: 2 }}>{u.place.currency}</div>
        {isNow && <div style={{ fontSize: 13, color: "var(--paper-mute)", marginTop: 8 }}>{daysLeft > 0 ? `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left this month` : "Last day of the month"}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 18, flexWrap: "wrap", maxWidth: "calc(100% - 90px)" }}>
          <div style={{ background: "var(--lime-soft)", borderRadius: 14, padding: "8px 12px", fontSize: 12 }}><div style={{ color: "var(--lime-ink)" }}>Income</div><div style={{ fontWeight: 600, fontSize: 15 }}>+<Amount m={data.income} /></div></div>
          <Link href={`/money${q({ tab: "debts" })}`} style={{ background: "#f2f2f2", borderRadius: 14, padding: "8px 12px", fontSize: 12, textDecoration: "none" }}><div style={{ color: "var(--paper-mute)" }}>Owed to you</div><div style={{ fontWeight: 600, fontSize: 15 }}><Amount m={data.owedToMe} /></div></Link>
        </div>
        <MokhView state="idle" background="#ffffff" style={{ position: "absolute", right: 4, top: 10, width: 96, height: 130 }} />
      </section>

      <section className="card lime" style={{ marginTop: 10 }}>
        <div style={{ fontSize: 12, color: "var(--lime-ink)" }}>Total balance</div>
        {held.length ? (
          <>
            <div className="big">{amountText(heldTotal, u.place)} <small>{u.place.currency}</small></div>
            <div style={{ fontSize: 12, color: "var(--lime-ink)" }}>
              {lasts == null ? "After a week of spending in here, I'll tell you how many days it lasts." : `Lasts about ${lasts} ${lasts === 1 ? "day" : "days"} at your spending of the last ${spent30.days} days.`}
            </div>
          </>
        ) : (
          <div style={{ fontSize: 13, color: "var(--lime-ink)", marginTop: 4 }}>No balances yet. Fill them in below.</div>
        )}
      </section>
      <form action={saveBalances} className="sheet" style={{ marginTop: 10 }}>
        <b style={{ fontFamily: "var(--head)" }}>My balances ({u.place.currency})</b>
        {accounts.map((a) => (
          <label key={a.key} className="field">{a.key === "usdt" ? `USDT (in ${u.place.currency})` : a.label}
            <input className="input" name={a.key} inputMode="decimal" defaultValue={held.find((b) => b.account === a.key) ? held.find((b) => b.account === a.key)!.amountMillimes / 1000 : ""} placeholder="0" />
          </label>
        ))}
        <button className="pill lime">Save</button>
      </form>

      <nav className="tabs" aria-label="View" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
        <Link href={`/money${q({ tab: "cats" })}`} aria-current={tab === "cats" ? "page" : undefined}>Categories</Link>
        <Link href={`/money${q({ tab: "subs" })}`} aria-current={tab === "subs" ? "page" : undefined}>Subscriptions</Link>
        <Link href={`/money${q({ tab: "debts" })}`} aria-current={tab === "debts" ? "page" : undefined}>Debts</Link>
      </nav>

      {tab === "cats" && (
        <section className="grid2" style={{ marginTop: 10 }}>
          {[...data.categories, ...budgets.filter((b) => !data.categories.some((c) => c.name === b.category)).map((b) => ({ name: b.category, total: 0, count: 0 }))].map((c, i) => (
            <Link key={c.name} href={`/money${q({ cat: c.name })}`} className={`card tile ${i === 0 ? "lime" : ""}`}>
              <div className="t">{c.name}</div>
              <div>
                <div className="big" style={{ fontSize: 24 }}><Amount m={c.total} /> {u.place.currency}</div>
                <div className="k">{c.count} {c.count === 1 ? "entry" : "entries"}{budgetOf(c.name) ? ` · of ${amountShort(budgetOf(c.name)!)}` : ""}</div>
                {budgetOf(c.name) && <BudgetBar spent={c.total} limit={budgetOf(c.name)!} onLime={i === 0} />}
              </div>
            </Link>
          ))}
          <Link href="/money/add" className="card tile" style={{ border: "1.5px dashed #3a3a3a", alignItems: "center", justifyContent: "center", fontFamily: "var(--head)", fontWeight: 600 }}>+ Add by hand</Link>
        </section>
      )}

      {tab === "subs" && (
        <section className="stack" style={{ marginTop: 10 }}>
          {subs.length > 0 && (
            <div className="card lime">
              <div style={{ fontSize: 12, color: "var(--lime-ink)" }}>Per month, all subscriptions</div>
              <div className="big">{amountText(subs.reduce((s, x) => s + (x.period === "yearly" ? Math.round(x.amountMillimes / 12) : x.amountMillimes), 0), u.place)} <small>{u.place.currency}</small></div>
            </div>
          )}
          {subs.map((s) => (
            <div key={s.id} className="row">
              <div className="main"><b>{s.name}</b><span>{s.period}</span></div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className="amt">{amountText(s.amountMillimes, u.place)}</span>
                <form action={stopSubscription}><input type="hidden" name="id" value={s.id} /><button className="pill sm" aria-label={`Stop ${s.name}`}>Stop</button></form>
              </div>
            </div>
          ))}
          {!subs.length && <div className="empty">No subscriptions yet. Tell Mokh, or add one here.<Try lines={[ex.subs]} /></div>}
          <form action={addSubscription} className="sheet">
            <b style={{ fontFamily: "var(--head)" }}>Add a subscription</b>
            <input className="input" name="name" placeholder="Name, e.g. Netflix" required maxLength={60} />
            <div style={{ display: "flex", gap: 8 }}>
              <input className="input" name="amount" inputMode="decimal" placeholder={u.place.currency} required style={{ flex: 1 }} />
              <select className="input" name="period" style={{ flex: 1 }}><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select>
            </div>
            <button className="pill lime">Add</button>
          </form>
        </section>
      )}

      {tab === "debts" && (
        <section className="stack" style={{ marginTop: 10 }}>
          {data.iOwe > 0 && <p className="note" style={{ margin: "0 4px" }}>You owe {amountText(data.iOwe, u.place)} {u.place.currency} in total.</p>}
          {data.debts.map((r) => (
            <div key={r.id} className="row">
              <Link href={`/record/${r.id}?back=/money?tab=debts`} className="main" style={{ textDecoration: "none" }}>
                <b>{r.direction === "i_owe" ? `You owe ${r.person ?? "someone"}` : `${r.person ?? "Someone"} owes you`}</b>
                <span>{fmtDay(r.occurredAt, u.place)}</span>
              </Link>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span className={`amt ${r.direction === "owed_to_me" ? "pos" : ""}`}>{amountText(r.amountMillimes, u.place)}</span>
                <form action={settleDebt}><input type="hidden" name="id" value={r.id} /><button className="pill sm">Paid</button></form>
              </div>
            </div>
          ))}
          {!data.debts.length && <div className="empty">No open debts.<Try lines={[ex.owes, ex.iOwe]} /></div>}
        </section>
      )}
    </main>
  );
}
