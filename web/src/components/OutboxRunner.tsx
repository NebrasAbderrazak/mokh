"use client";
import { BASE } from "@/lib/base";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { isBusy, kick, list, onQueueChange, retryNow, subscribe, type Item } from "@/lib/outbox";

const BUILD = process.env.NEXT_PUBLIC_DEPLOY_ID ?? "dev";

/**
 * Lives on every app screen: keeps the outbox sending (on open, back online, back in view),
 * shows a small note while lines wait, and reloads an app left open across a deploy so its
 * buttons don't hit the old version.
 */
export function OutboxRunner() {
  const router = useRouter();
  const path = usePathname();
  const [items, setItems] = useState<Item[]>([]);
  const [, tick] = useState(0);

  useEffect(() => {
    const refresh = () => setItems(list());
    refresh();
    const offQueue = onQueueChange(refresh);
    const offEvents = subscribe((e) => {
      if (e.type === "done") router.refresh();
    });
    const wake = () => {
      if (document.visibilityState === "visible") {
        kick();
        void checkVersion();
      }
    };
    window.addEventListener("online", kick);
    document.addEventListener("visibilitychange", wake);
    kick();
    const clock = setInterval(() => tick((n) => n + 1), 1000);
    const versions = setInterval(checkVersion, 10 * 60_000);
    return () => {
      offQueue();
      offEvents();
      window.removeEventListener("online", kick);
      document.removeEventListener("visibilitychange", wake);
      clearInterval(clock);
      clearInterval(versions);
    };
  }, [router]);

  // Home shows its own lines and Talk its own; everything else waiting gets a small note above the dock.
  const shownHere = path === "/" ? "capture" : path === "/talk" ? "chat" : null;
  const waiting = items.filter((i) => (i.tries > 0 || i.blocked) && i.route !== shownHere);
  if (!waiting.length) return null;
  const blocked = waiting.find((i) => i.blocked);
  const nextAt = Math.min(...waiting.filter((i) => !i.blocked).map((i) => i.nextAt));
  const secs = Number.isFinite(nextAt) ? Math.max(0, Math.ceil((nextAt - Date.now()) / 1000)) : 0;
  return (
    <div role="status" className="outbox-note">
      <span>
        {waiting.length === 1 ? "1 line" : `${waiting.length} lines`} waiting for Mokh ·{" "}
        {blocked ? blocked.blocked : secs ? `retrying in ${secs}s` : "sending…"}
      </span>
      <button type="button" onClick={retryNow}>Retry now</button>
    </div>
  );
}

async function checkVersion() {
  if (BUILD === "dev") return;
  try {
    const r = await fetch(`${BASE}/api/version`, { cache: "no-store" });
    const { id } = (await r.json()) as { id: string };
    const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
    const unsent = [...document.querySelectorAll<HTMLTextAreaElement>(".capture textarea")].some((t) => t.value.trim());
    if (id && id !== BUILD && !isBusy() && !typing && !unsent) location.reload();
  } catch {
    /* offline: try next time */
  }
}
