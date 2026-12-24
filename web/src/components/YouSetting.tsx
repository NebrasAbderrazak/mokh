"use client";
import { startTransition, useActionState, useEffect, useState } from "react";
import { savePlace } from "@/app/(auth)/actions";
import { ACCOUNTS, clockFor, currencyOf, LANGS, tzName, type Place } from "@/lib/place";

/** Name, language, country, and what follows from them. */
export function YouSetting({ name, place, countries, currencies }: { name: string; place: Place; countries: { code: string; name: string }[]; currencies: { code: string; name: string }[] }) {
  const [state, action, pending] = useActionState(savePlace, {});
  const [v, setV] = useState({ name, lang: place.lang, country: place.country, currency: place.currency, tz: place.tz, accounts: place.accounts });
  const [here, setHere] = useState("");
  useEffect(() => setHere(Intl.DateTimeFormat().resolvedOptions().timeZone || ""), []);
  const change = (to: Partial<typeof v>) => setV((now) => ({ ...now, ...to }));
  const mine = here && clockFor(v.country, here);
  const shown = ACCOUNTS.filter((a) => !a.only || a.only === v.country || v.accounts.includes(a.key));
  // React clears a form after its action, which puts the old choices back in the lists. Sent this way it stays as it is.
  const keep = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    startTransition(() => action(form));
  };
  return (
    <form action={action} onSubmit={keep} className="sheet" id="you">
      <label className="field">Name
        <input className="input" name="name" required maxLength={40} value={v.name} onChange={(e) => change({ name: e.target.value })} />
      </label>
      <label className="field">Mokh speaks
        <select className="input" name="language" value={v.lang} onChange={(e) => change({ lang: e.target.value })}>{LANGS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select>
      </label>
      <label className="field">Country
        <select className="input" name="country" value={v.country} onChange={(e) => change({ country: e.target.value, currency: currencyOf(e.target.value), tz: clockFor(e.target.value, here || v.tz) })}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
      </label>
      <label className="field">Money in
        <select className="input" name="currency" value={v.currency} onChange={(e) => change({ currency: e.target.value })}>{currencies.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}</select>
      </label>
      {v.currency !== place.currency && <p className="note" style={{ margin: 0 }}>What you already saved keeps its numbers: 10 {place.currency} becomes 10 {v.currency}. Nothing is converted.</p>}
      <input type="hidden" name="tz" value={v.tz} />
      <div className="field">Clock
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 44 }}>
          <span style={{ color: "var(--ink)", fontSize: 15 }}>{tzName(v.tz)}</span>
          {mine && mine !== v.tz && <button type="button" className="pill sm" onClick={() => change({ tz: mine })}>Use {tzName(mine)}</button>}
        </div>
      </div>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={{ padding: 0, marginBottom: 6 }}>Where you keep money</legend>
        <div className="chips">
          {shown.map((a) => {
            const on = v.accounts.includes(a.key);
            return (
              <label key={a.key} className="chip pick">
                <input type="checkbox" name="accounts" value={a.key} checked={on} onChange={() => change({ accounts: on ? v.accounts.filter((k) => k !== a.key) : [...v.accounts, a.key] })} />{a.label}
              </label>
            );
          })}
        </div>
      </fieldset>
      {state.error && <p className="err" role="alert" style={{ margin: 0 }}>{state.error}</p>}
      {state.ok && !pending && <p className="note" role="status" style={{ margin: 0 }}>{state.ok}</p>}
      {/* Not before the page is awake: a new country would keep the old currency. */}
      <button className="pill lime" disabled={pending || !here}>{pending ? "…" : "Save"}</button>
    </form>
  );
}
