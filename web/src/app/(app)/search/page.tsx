import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { searchAll, type Hit } from "@/lib/search";
import { fmtDay, amountText } from "@/lib/format";
import { IBack } from "@/components/Icons";
import { SearchBox } from "@/components/SearchBox";
import { Try } from "@/components/Try";

const GROUPS: { kind: Hit["kind"]; label: string }[] = [
  { kind: "record", label: "Money, sleep and notes" },
  { kind: "habit", label: "Trackers" },
  { kind: "memory", label: "Memory" },
  { kind: "reminder", label: "Reminders" },
  { kind: "subscription", label: "Subscriptions" },
  { kind: "chat", label: "Talk" },
];

export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const u = await requireUser();
  const q = ((await searchParams).q ?? "").slice(0, 100);
  const { hits, total } = await searchAll(u.id, q);
  return (
    <main className="app">
      <header className="top">
        <Link href="/" className="round" aria-label="Back"><IBack /></Link>
        <h1 className="h1" style={{ fontSize: 20 }}>Search</h1>
        <span style={{ width: 44 }} />
      </header>
      <SearchBox initial={q} />
      {!q.trim() ? (
        <div className="empty" style={{ marginTop: 10 }}>
          Finds anything you told Mokh: spending, people, memories, reminders, trackers and what you said in Talk. Try a word, a name or an amount.
        </div>
      ) : !total ? (
        <div className="empty" style={{ marginTop: 10 }} role="status">
          Nothing matches “{q}”. If it isn't saved yet, tell Mokh:
          <Try lines={[q]} />
        </div>
      ) : (
        <>
          <p className="note" role="status" style={{ margin: "10px 4px 0" }}>{total} {total === 1 ? "match" : "matches"}{total > hits.length ? `, showing the first ${hits.length}` : ""}</p>
          {GROUPS.map(({ kind, label }) => {
            const list = hits.filter((h) => h.kind === kind);
            if (!list.length) return null;
            return (
              <section key={kind} aria-label={label}>
                <div className="label">{label} · {list.length}</div>
                <div className="stack">
                  {list.map((h) => (
                    <Link key={h.kind + h.id} href={h.href} className="row">
                      <div className="main" style={{ minWidth: 0 }}>
                        <b>{h.title}</b>
                        <span style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", whiteSpace: "normal" }}>{fmtDay(h.at, u.place)} · {h.detail}</span>
                      </div>
                      {h.amountMillimes != null && <div className="amt">{amountText(h.amountMillimes, u.place)}</div>}
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}
    </main>
  );
}
