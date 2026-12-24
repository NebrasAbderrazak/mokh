"use client";
import { useEffect, useRef } from "react";
import type { Mokh, MokhAction, MokhState } from "mokh/Mokh";
import { buzz } from "@/lib/feel";

/**
 * Mounts the 3D Mokh (three.js) in a box. Mokh is loaded only in the browser.
 * Change `state` to switch mood; bump `action.n` to play a one-shot reaction.
 */
export function MokhView({
  state = "idle",
  action,
  background,
  label = "Mokh, your brain",
  className,
  style,
  onReady,
}: {
  state?: MokhState;
  action?: { name: MokhAction; n: number } | null;
  background?: string;
  label?: string;
  className?: string;
  style?: React.CSSProperties;
  onReady?: (m: Mokh) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mokh = useRef<Mokh | null>(null);
  const ready = useRef(onReady);
  ready.current = onReady;
  const first = useRef({ state, background });

  useEffect(() => {
    let dead = false;
    let m: Mokh | null = null;
    import("mokh/Mokh").then(({ Mokh }) => {
      if (dead || !box.current) return;
      try {
        m = new Mokh(box.current, { background: first.current.background, followPointer: false });
      } catch {
        return; // no WebGL: the box just stays empty
      }
      mokh.current = m;
      m.setState(first.current.state);
      ready.current?.(m);
    });
    return () => {
      dead = true;
      m?.dispose();
      mokh.current = null;
    };
  }, []);

  useEffect(() => mokh.current?.setState(state), [state]);
  useEffect(() => {
    if (action && mokh.current) mokh.current.play(action.name);
  }, [action?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className={`mokh-stage ${className ?? ""}`} style={style} role="img" aria-label={label} onPointerDown={() => buzz("tap")} />;
}

export function actionFor(kind: string | undefined): MokhAction {
  switch (kind) {
    case "expense": return "expense";
    case "income": return "income";
    case "reminder": return "reminder";
    case "memory": return "remember";
    case "debt": return "nod";
    case "module_create": return "celebrate";
    case "module_entry": return "filed";
    default: return "filed";
  }
}
