import { requireUser } from "@/lib/auth";
import { memoriesOf } from "@/lib/queries";
import { fmtDay } from "@/lib/format";
import { MemoryList } from "@/components/MemoryList";
import { stillReading } from "@/lib/ai/readAll";
import { Refresh } from "@/components/Refresh";
import { addMemory } from "../actions";

export default async function Memory() {
  const u = await requireUser();
  const [facts, reading] = await Promise.all([memoriesOf(u.id), stillReading(u.id)]);
  return (
    <main className="app">
      <header className="top"><h1 className="h1">Memory</h1></header>
      <form action={addMemory} className="sheet">
        <b style={{ fontFamily: "var(--head)" }}>Remember something</b>
        <textarea className="input" name="text" required maxLength={500} placeholder="Shoe size 43. Passport is in the desk drawer." style={{ minHeight: 70 }} />
        <p className="note" style={{ margin: 0 }}>Store hints, not passwords or PIN codes.</p>
        <button className="pill lime">Save</button>
      </form>
      <p className="note" style={{ margin: "14px 4px 0" }}>This is everything Mokh knows about you. He uses it when you talk. Tap Forget to remove anything.</p>
      {reading && <><Refresh every={5} /><p role="status" className="empty" style={{ margin: "14px 0 0" }}>🧠 Still reading your long text. New facts show up here as he goes.</p></>}
      <MemoryList facts={facts.map((f) => ({ ...f, day: fmtDay(f.createdAt, u.place) }))} />
    </main>
  );
}
