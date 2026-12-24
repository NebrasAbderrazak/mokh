"use client";
import { useFormStatus } from "react-dom";

/** Submit button that says Mokh is writing while the report is generated (it takes a few seconds). */
export function WriteButton({ label, className }: { label: string; className: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending} aria-live="polite">
      {pending ? "Mokh is writing…" : label}
    </button>
  );
}
