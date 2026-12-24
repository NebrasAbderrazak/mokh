"use client";
import { startTransition, useActionState, useEffect, useState } from "react";
import { clockFor, currencyName, currencyOf, LANGS, tzName, zonesOf } from "@/lib/place";
import { savePlace } from "../actions";

const BY_CODE: Record<string, string> = { fr: "french", ar: "arabic", es: "spanish", pt: "portuguese", it: "italian", de: "german", nl: "dutch", tr: "turkish" };

export function HelloForm({ name, countries, browser }: { name: string; countries: { code: string; name: string }[]; browser: string }) {
  const [state, action, pending] = useActionState(savePlace, {});
  const [country, setCountry] = useState("");
  const [lang, setLang] = useState(BY_CODE[browser.slice(0, 2).toLowerCase()] ?? "english");
  const [device, setDevice] = useState("");
  const tz = country ? clockFor(country, device) : device;
  const pick = (c: string) => {
    setCountry(c);
    if (c === "TN") setLang((l) => (l === "arabic" ? "darija" : l));
  };
  const [myName, setMyName] = useState(name);
  // Guess the country from the device's clock and language. Windows names one zone for several countries, so there both must agree.
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    setDevice(zone);
    const region = navigator.language.split("-")[1]?.toUpperCase() ?? "";
    const here = countries.filter((c) => zonesOf(c.code).includes(zone)).map((c) => c.code);
    const guess = here.includes(region) ? region : here.length === 1 && !/Windows/.test(navigator.userAgent) ? here[0] : "";
    if (guess) pick(guess);
  }, [countries]);
  // React clears a form after its action, which puts the old choices back in the lists. Sent this way it stays as it is.
  const keep = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    startTransition(() => action(form));
  };
  return (
    <form action={action} onSubmit={keep} className="sheet">
      <label className="field">What should Mokh call you?
        <input className="input" name="name" autoComplete="given-name" required maxLength={40} value={myName} onChange={(e) => setMyName(e.target.value)} />
      </label>
      <label className="field">Mokh speaks
        <select className="input" name="language" value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select>
      </label>
      <label className="field">You live in
        <select className="input" name="country" required value={country} onChange={(e) => pick(e.target.value)}>
          <option value="" disabled>Pick your country</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </label>
      <input type="hidden" name="tz" value={tz} />
      {country && <p className="note" style={{ margin: 0 }}>Money in {currencyName(currencyOf(country))} ({currencyOf(country)}){device ? `, reminders on ${tzName(tz)}` : ""}. You can change this in Settings.</p>}
      {state.error && <p className="err" role="alert" style={{ margin: 0 }}>{state.error}</p>}
      <button className="pill lime" disabled={pending}>{pending ? "…" : "Start talking to Mokh"}</button>
    </form>
  );
}
