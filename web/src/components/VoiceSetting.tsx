"use client";
import { useActionState } from "react";
import { saveVoiceKey, type SettingsState } from "@/app/(app)/actions";

/** Talk's speech-to-text key (Groq). Write-only: the saved key never comes back to this page. */
export function VoiceSetting({ has }: { has: boolean }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveVoiceKey, {});
  return (
    <form action={action} className="sheet" id="voice">
      <p className="note" style={{ margin: 0 }}>
        {has ? "Groq is on: your voice goes there to become text and isn't kept. " : "Optional. Talk uses this phone's own speech recognition. "}
        {!has && "With a Groq key it uses Groq instead: your voice goes there to become text and isn't kept."}
      </p>
      {!has && (
        <ol className="note" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li>Open <b>console.groq.com/keys</b> and sign in (free).</li>
          <li>Tap <b>Create API Key</b>, copy it.</li>
          <li>Paste it here and save.</li>
        </ol>
      )}
      <label className="field">Groq key {has && "(saved, paste a new one to replace)"}<input className="input" name="voiceKey" type="password" autoComplete="off" placeholder={has ? "••••••••" : "gsk_…"} /></label>
      {has && <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "var(--mute)" }}><input type="checkbox" name="forget" /> Stop using Groq and delete the key</label>}
      {state.ok && <p className="note" role="status" style={{ margin: 0, color: "var(--lime)" }}>{state.ok}</p>}
      {state.error && <p className="err" role="alert" style={{ margin: 0 }}>{state.error}</p>}
      <button className="pill lime" disabled={pending}>{pending ? "Testing…" : "Save and test"}</button>
    </form>
  );
}
