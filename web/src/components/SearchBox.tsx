"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Dots } from "./Reveal";

/** Searches as you type (after a short pause); the results are rendered by the server. */
export function SearchBox({ initial }: { initial: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [pending, start] = useTransition();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    const t = setTimeout(() => start(() => router.replace(q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : "/search")), 280);
    return () => clearTimeout(t);
  }, [q, router]);
  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); start(() => router.replace(`/search?q=${encodeURIComponent(q.trim())}`)); }} className="capture" style={{ marginTop: 4 }}>
      <label htmlFor="q" className="sr">Search everything</label>
      <input id="q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="kahwa, Ahmed, passport, 45…" autoFocus autoComplete="off" enterKeyHint="search" maxLength={100} />
      <span aria-hidden="true" style={{ width: 28, color: "var(--mute)" }}>{pending ? <Dots /> : null}</span>
    </form>
  );
}
