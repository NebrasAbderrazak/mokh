import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { canBuild } from "@/lib/open";
import { requireUser } from "@/lib/auth";
import { builder, makePass, PREVIEW_PORT } from "@/lib/builder";
import { BuildList } from "@/components/BuildList";
import { IBack } from "@/components/Icons";

export default async function Build() {
  await requireUser();
  if (!canBuild()) notFound();
  const b = await builder();
  const host = ((await headers()).get("host") ?? "localhost").replace(/:\d+$/, "");
  return (
    <main className="app">
      <header className="top">
        <Link href="/settings" className="round" aria-label="Back"><IBack /></Link>
        <h1 className="h1" style={{ fontSize: 20 }}>New features</h1>
        <span style={{ width: 44 }} />
      </header>
      <BuildList first={b && { ...b, pass: b.preview?.ready ? makePass("link", 10) : null }} preview={`https://${host}:${PREVIEW_PORT}`} />
    </main>
  );
}
