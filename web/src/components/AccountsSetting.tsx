"use client";
import { useActionState, useTransition } from "react";
import { addAccount, removeAccount, type SettingsState } from "@/app/(app)/accounts";

/** The owner's extra accounts for themself: separate data, the same AI. */
export function AccountsSetting({ accounts, max }: { accounts: { id: string; signIn: string }[]; max: number }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(addAccount, {});
  const [removing, start] = useTransition();
  return (
    <div className="sheet">
      <p className="note" style={{ margin: 0 }}>For your own use, like one for your phone and one for your PC. Each has its own data. They all use the AI you set up here and share its daily limit.</p>
      {accounts.map((a) => (
        <div key={a.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 44 }}>
          <b style={{ overflowWrap: "anywhere" }}>{a.signIn}</b>
          <button type="button" className="pill sm" disabled={removing} onClick={() => {
            if (confirm(`Delete the account "${a.signIn}" and everything saved in it? This can't be undone.`)) start(() => removeAccount(a.id));
          }}>Delete</button>
        </div>
      ))}
      {accounts.length < max - 1 && (
        <form action={action} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <label className="field">Name to sign in with
            <input className="input" name="signIn" required minLength={2} maxLength={40} autoCapitalize="none" autoComplete="off" placeholder="pc" defaultValue={state.signIn} />
          </label>
          <label className="field">Password (at least 10 characters)
            <input className="input" name="password" type="password" required minLength={10} maxLength={200} autoComplete="new-password" />
          </label>
          {state.error && <p className="err" role="alert" style={{ margin: 0 }}>{state.error}</p>}
          {state.ok && !pending && <p className="note" role="status" style={{ margin: 0 }}>{state.ok}</p>}
          <button className="pill lime" disabled={pending}>{pending ? "…" : "Add an account"}</button>
        </form>
      )}
    </div>
  );
}
