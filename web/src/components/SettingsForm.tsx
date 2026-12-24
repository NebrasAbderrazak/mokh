"use client";
import { useActionState, useState } from "react";
import { saveSettings, type SettingsState } from "@/app/(app)/actions";

type S = { aiProvider: string; aiModel: string; sidecarUrl: string; hasSidecarKey: boolean; hasAnthropicKey: boolean; envFallback: string | null; connected: boolean; testMode: boolean };

export function SettingsForm({ s }: { s: S }) {
  const [provider, setProvider] = useState(s.aiProvider);
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveSettings, {});
  return (
    <form action={action} className="sheet">
      <p className="note" style={{ margin: 0 }}>
        {s.testMode ? "Test mode: a fake AI that only knows a few phrases (MOKH_AI=mock, local only). " : s.connected ? "Connected. " : "Not connected. "}
        Keys are stored encrypted on your server and never sent back to this page.
      </p>
      <div className="chips" role="radiogroup" aria-label="Provider">
        {[["none", "None"], ["sidecar", "My sidecar"], ["anthropic", "Anthropic API key"]].map(([v, l]) => (
          <button key={v} type="button" className="chip" role="radio" aria-checked={provider === v} aria-pressed={provider === v} onClick={() => setProvider(v)}>{l}</button>
        ))}
      </div>
      <input type="hidden" name="provider" value={provider} />
      {provider === "sidecar" && (
        <>
          <p className="note" style={{ margin: 0 }}>claude-sidecar: your Claude Code subscription as an API, for personal use. It may stop working if subscription access changes, so keep an API key as a backup option.</p>
          <label className="field">Sidecar URL<input className="input" name="sidecarUrl" defaultValue={s.sidecarUrl} placeholder="https://ai.example.com" inputMode="url" /></label>
          <label className="field">Sidecar key {s.hasSidecarKey && "(saved, leave empty to keep)"}<input className="input" name="sidecarKey" type="password" autoComplete="off" placeholder={s.hasSidecarKey ? "••••••••" : "csk_…"} /></label>
          <label className="field">Model
            <select className="input" name="model" defaultValue={["haiku", "sonnet", "opus"].includes(s.aiModel) ? s.aiModel : "sonnet"}><option value="haiku">haiku (fastest)</option><option value="sonnet">sonnet</option><option value="opus">opus</option></select>
          </label>
        </>
      )}
      {provider === "anthropic" && (
        <>
          <label className="field">API key {s.hasAnthropicKey && "(saved, leave empty to keep)"}<input className="input" name="anthropicKey" type="password" autoComplete="off" placeholder={s.hasAnthropicKey ? "••••••••" : "sk-ant-…"} /></label>
          <label className="field">Model<input className="input" name="model" defaultValue={s.aiModel && s.aiModel.startsWith("claude") ? s.aiModel : "claude-opus-5-5"} /></label>
        </>
      )}
      {(s.hasSidecarKey || s.hasAnthropicKey) && (
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "var(--mute)" }}><input type="checkbox" name="forgetKeys" /> Delete saved keys</label>
      )}
      {s.envFallback && provider === "none" && <p className="note" style={{ margin: 0 }}>The server also has a default AI ({s.envFallback}) set by its owner.</p>}
      {state.ok && <p className="note" role="status" style={{ margin: 0, color: "var(--lime)" }}>{state.ok}</p>}
      {state.error && <p className="err" role="alert" style={{ margin: 0 }}>{state.error}</p>}
      <button className="pill lime" disabled={pending}>{pending ? "Saving and testing…" : "Save and test"}</button>
    </form>
  );
}
