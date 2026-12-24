import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { settingsOf } from "@/lib/queries";
import { IBack } from "@/components/Icons";
import { SettingsForm } from "@/components/SettingsForm";
import { FeelSettings } from "@/components/FeelSettings";
import { BriefSetting } from "@/components/BriefSetting";
import { ShortcutSetting } from "@/components/ShortcutSetting";
import { VoiceSetting } from "@/components/VoiceSetting";
import { VoicePicker } from "@/components/VoicePicker";
import { DarijaVoice } from "@/components/DarijaVoice";
import { keysOf } from "@/lib/captureKeys";
import { OwnData } from "@/components/OwnData";
import { SignOut } from "@/components/SignOut";
import { YouSetting } from "@/components/YouSetting";
import { canBuild, isOpen } from "@/lib/open";
import { extraAccounts, isOwner, MAX_ACCOUNTS } from "@/lib/owner";
import { AccountsSetting } from "@/components/AccountsSetting";
import { COUNTRIES, countryName, CURRENCIES, currencyName } from "@/lib/place";

export default async function Settings() {
  const u = await requireUser();
  const open = isOpen();
  const countries = COUNTRIES.map((c) => ({ code: c, name: countryName(c) })).sort((a, b) => a.name.localeCompare(b.name));
  const [s, keys, owner] = await Promise.all([settingsOf(u.id), keysOf(u.id), isOwner(u.id)]);
  const accounts = owner ? await extraAccounts() : [];
  return (
    <main className="app">
      <header className="top">
        <Link href="/" className="round" aria-label="Back"><IBack /></Link>
        <h1 className="h1" style={{ fontSize: 20 }}>Settings</h1>
        <span style={{ width: 44 }} />
      </header>
      <div className="label" style={{ marginTop: 4 }}>You</div>
      <YouSetting name={u.name} place={u.place} countries={countries} currencies={CURRENCIES.map((c) => ({ code: c, name: currencyName(c) }))} />
      {/* Open to everyone: no keys, no server, nothing to set up. An extra account uses the owner's keys. */}
      {owner && <>
      <div className="label">Your accounts</div>
      <AccountsSetting accounts={accounts} max={MAX_ACCOUNTS} />
      <div className="label">Your AI</div>
      <SettingsForm s={s} />
      </>}
      {!open && <>
      <div className="label">Mokh&apos;s voice</div>
      <VoicePicker />
      </>}
      {owner && <>
      <div className="label">Tunisian voice</div>
      <DarijaVoice has={s.hasSpeechKey} region={s.speechRegion} used={s.speechChars} />
      <div className="label">Listening</div>
      <VoiceSetting has={s.hasVoiceKey} />
      </>}
      <div className="label">Notifications</div>
      <BriefSetting hour={s.briefHour} />
      {!open && <>
      <div className="label">Faster capture</div>
      <ShortcutSetting keys={keys} />
      {canBuild() && <><div className="label">New features</div>
      <Link href="/build" className="row"><div className="main"><b style={{ fontFamily: "var(--head)" }}>What Mokh built</b><div className="note">Try a feature, then approve or reject it</div></div></Link></>}
      <div className="label">Feel (this device)</div>
      <FeelSettings />
      </>}
      <div className="label">Your data</div>
      <OwnData shared={open} />
      <div className="label">Account</div>
      <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div><b style={{ fontFamily: "var(--head)" }}>{u.email ?? u.name}</b><div className="note">{s.devices} {s.devices === 1 ? "device gets" : "devices get"} reminders</div></div>
        <SignOut />
      </div>
    </main>
  );
}
