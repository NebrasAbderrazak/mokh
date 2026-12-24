"use client";
import { logout } from "@/app/(auth)/actions";
import { list } from "@/lib/outbox";

/** Leaves nothing of this person on the device: their notifications stop and lines not sent yet don't go to the next one. */
export function SignOut() {
  return (
    <form action={async () => {
      const left = list().length;
      if (left && !confirm(`${left === 1 ? "One line hasn't" : `${left} lines haven't`} reached Mokh yet. Sign out and lose ${left === 1 ? "it" : "them"}?`)) return;
      localStorage.removeItem("mokh-outbox");
      try {
        const reg = await navigator.serviceWorker?.getRegistration();
        await (await reg?.pushManager?.getSubscription())?.unsubscribe();
      } catch { /* no notifications here */ }
      await logout();
    }}>
      <button className="pill sm">Sign out</button>
    </form>
  );
}
