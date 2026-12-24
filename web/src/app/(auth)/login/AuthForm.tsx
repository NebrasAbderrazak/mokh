"use client";
import { useActionState, useState } from "react";
import { login, setupOwner, signUp, type AuthState } from "../actions";

/** Your own copy signs in by name; the version open to everyone by email, with sign-up first. */
export function AuthForm({ first, open, code }: { first: boolean; open: boolean; code: boolean }) {
  const [joining, setJoining] = useState(open);
  return (
    <>
      <Fields key={String(joining)} open={open} code={code} fresh={joining || first} action={joining ? signUp : first ? setupOwner : login} />
      {open && (
        <button type="button" onClick={() => setJoining((j) => !j)} style={{ background: "none", border: 0, color: "var(--mute)", fontSize: 14, minHeight: 44 }}>
          {joining ? <>Already have an account? <b style={{ color: "var(--ink)" }}>Sign in</b></> : <>New here? <b style={{ color: "var(--ink)" }}>Create an account</b></>}
        </button>
      )}
    </>
  );
}

function Fields({ open, code, fresh, action: act }: { open: boolean; code: boolean; fresh: boolean; action: (s: AuthState, f: FormData) => Promise<AuthState> }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(act, {});
  const min = !fresh ? 1 : open ? 8 : 10;
  return (
    <form action={action} className="sheet">
      {code && (
        <label className="field">Setup code (the installer showed it)
          <input className="input" name="code" autoComplete="off" autoCapitalize="none" spellCheck={false} required />
        </label>
      )}
      {open ? (
        <label className="field">Email
          <input className="input" name="email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" required maxLength={200} defaultValue={state.email} />
        </label>
      ) : (
        <label className="field">Name
          <input className="input" name="name" autoComplete="username" required minLength={2} autoCapitalize="none" />
        </label>
      )}
      <label className="field">{open && fresh ? "Password (at least 8 characters)" : "Password"}
        <input className="input" name="password" type="password" autoComplete={fresh ? "new-password" : "current-password"} required minLength={min} />
      </label>
      {fresh && !open && (
        <label className="field">Password again
          <input className="input" name="password2" type="password" autoComplete="new-password" required minLength={10} />
        </label>
      )}
      {state.error && <p className="err" role="alert" style={{ margin: 0 }}>{state.error}</p>}
      <button className="pill lime" disabled={pending}>{pending ? "…" : !fresh ? "Sign in" : open ? "Create my account" : "Create my brain"}</button>
    </form>
  );
}
