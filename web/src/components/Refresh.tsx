"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reloads the page's data every few seconds while something is still going on. */
export function Refresh({ every }: { every: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) router.refresh(); }, every * 1000);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}
