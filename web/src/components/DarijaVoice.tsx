"use client";
import { useActionState, useState } from "react";
import { saveSpeechKey, type SettingsState } from "@/app/(app)/actions";
import { SPEECH_LIMIT } from "@/lib/speak";
import { speakDarija, unlockVoice } from "@/lib/voiceOut";

/** Hedi, a Tunisian voice from Microsoft Azure, for Darija answers. The key is write-only. */
export function DarijaVoice({ has, region, used }: { has: boolean; region: string; used: number }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveSpeechKey, {});
  const [note, setNote] = useState("");
  const [where, setWhere] = useState(region); // kept when a save fails
  return (
    <form action={action} className="sheet" id="darija">
      <p className="note" style={{ margin: 0 }}>
        {has ? "Hedi, a Tunisian voice, reads Mokh's Darija answers. " : "Let Hedi, a Tunisian voice, read Mokh's Darija answers for free. "}
        Those answers, amounts included, go to Microsoft to be spoken. French and English stay on this phone.
      </p>
      {!has && (
        <ol className="note" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          <li>On <b>portal.azure.com</b>, create a <b>Speech</b> resource.</li>
          <li>For the pricing tier, pick <b>Free F0</b>.</li>
          <li>Open <b>Keys and Endpoint</b>. Copy KEY 1 and the region here.</li>
        </ol>
      )}
      {has && <p className="note" style={{ margin: 0 }}>{used.toLocaleString("en-US")} of {SPEECH_LIMIT.toLocaleString("en-US")} characters used this month. After that, Mokh uses the phone&apos;s voice until next month.</p>}
      <label className="field">Azure Speech key {has && "(saved, paste a new one to replace)"}<input className="input" name="speechKey" type="password" autoComplete="off" placeholder={has ? "••••••••" : "KEY 1"} /></label>
      <label className="field">Region<input className="input" name="speechRegion" autoComplete="off" autoCapitalize="none" spellCheck={false} value={where} onChange={(e) => setWhere(e.target.value)} placeholder="francecentral" /></label>
      {has && <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "var(--mute)" }}><input type="checkbox" name="forget" /> Stop using Hedi and delete the key</label>}
      {state.ok && <p className="note" role="status" style={{ margin: 0, color: "var(--lime)" }}>{state.ok}</p>}
      {state.error && <p className="err" role="alert" style={{ margin: 0 }}>{state.error}</p>}
      {note && <p className="note" role="status" style={{ margin: 0 }}>{note}</p>}
      <div style={{ display: "flex", gap: 10 }}>
        <button className="pill lime" style={{ flex: 1 }} disabled={pending}>{pending ? "Testing…" : "Save and test"}</button>
        {has && (
          <button type="button" className="pill" onClick={async () => {
            unlockVoice();
            setNote("One second…");
            setNote((await speakDarija("أهلا، أنا المخ. سجلتلك قهوة بزوز دينارات.")) ? "" : "Hedi couldn't talk just now. Mokh uses the phone's Arabic voice when that happens.");
          }}>Hear Hedi</button>
        )}
      </div>
    </form>
  );
}
