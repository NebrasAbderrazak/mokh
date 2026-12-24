"use client";
import { useEffect, useState } from "react";

/** Shows a finished answer word by word (fast), so it reads like Mokh is saying it. Instant with reduced motion. */
export function Reveal({ text, className, style }: { text: string; className?: string; style?: React.CSSProperties }) {
  const parts = text.split(/(\s+)/);
  const [n, setN] = useState(parts.length);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setN(parts.length);
    setN(0);
    let i = 0;
    const step = Math.max(14, Math.min(45, 1300 / Math.max(1, parts.length / 2)));
    const t = setInterval(() => {
      i += 2;
      setN(i);
      if (i >= parts.length) clearInterval(t);
    }, step);
    return () => clearInterval(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={className} style={style}>
      <span className="sr">{text}</span>
      <span aria-hidden="true">{parts.slice(0, n).join("")}</span>
    </div>
  );
}

/** Three dots that breathe, for "Mokh is working". */
export function Dots() {
  return <span className="dots" aria-hidden="true"><i /><i /><i /></span>;
}
