"use client";
import { useEffect, useRef, useState } from "react";

/**
 * A number that counts up to its value when it first appears (and between values when it changes).
 * The final text is what screen readers get; instant with reduced motion.
 */
export function CountUp({ value, decimals = 0, ms = 700 }: { value: number; decimals?: number; ms?: number }) {
  const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).replace(/,/g, " ");
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(value);
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setShown(a + (value - a) * e);
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return (
    <>
      <span className="sr">{fmt(value)}</span>
      <span aria-hidden="true" style={{ fontVariantNumeric: "tabular-nums" }}>{fmt(shown)}</span>
    </>
  );
}
