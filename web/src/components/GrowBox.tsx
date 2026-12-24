"use client";
import { useLayoutEffect, useRef } from "react";
import { MAX_LINE } from "@/lib/limits";

/** The message box: one line that grows with pasted text and keeps its line breaks. Enter sends, Shift+Enter breaks. */
export function GrowBox({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "44px";
    if (value) el.style.height = `${Math.min(150, Math.max(44, el.scrollHeight))}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      id={id}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
      placeholder={placeholder}
      autoComplete="off"
      enterKeyHint="send"
    />
  );
}

/** Never cut a message quietly: say how much is too much, and keep it all in the box. */
export function TooLong({ text }: { text: string }) {
  const over = text.trim().length - MAX_LINE;
  if (over <= 0) return null;
  return <p role="alert" className="note" style={{ margin: "0 auto", padding: "8px 14px", borderRadius: 16, background: "#2b1a17", color: "#ffb3a7", position: "relative" }}>Too long by {over.toLocaleString("en")} characters. Send it in two parts.</p>;
}
export const tooLong = (text: string) => text.trim().length > MAX_LINE;
