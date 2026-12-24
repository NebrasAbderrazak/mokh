import { BASE } from "@/lib/base";
import { redirect } from "next/navigation";
import { MokhView } from "@/components/MokhView";
import { currentUser } from "@/lib/auth";
import { isOpen, setupCode } from "@/lib/open";
import { hasUsers } from "../actions";
import { AuthForm } from "./AuthForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  const open = isOpen();
  const first = !open && !(await hasUsers());
  return (
    <main className="app narrow" style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: 20 }}>
      <img className="logo" src={`${BASE}/brand/el-mokh-logo.svg`} alt="el mokh" width={136} height={42} />
      <div className="paper" style={{ padding: 22, ...(open ? { paddingRight: 116, minHeight: 150 } : {}) }}>
        <h1 className="h1" style={{ fontSize: 28, lineHeight: 1.05 }}>{open ? "Tell Mokh. He remembers." : first ? "Make this brain yours." : "Welcome back."}</h1>
        <p style={{ color: "var(--paper-mute)", fontSize: 14, margin: "8px 0 0" }}>
          {open ? "What you spend, who owes you, what to do tomorrow. Say it like you'd text a friend." : first ? "You're the first one here, so you become the owner. Your data stays on this server." : "Sign in to your own brain."}
        </p>
        {open && <MokhView state="idle" background="#ffffff" style={{ position: "absolute", right: 6, top: 10, width: 100, height: 134 }} />}
      </div>
      <AuthForm first={first} open={open} code={first && !!setupCode()} />
    </main>
  );
}
