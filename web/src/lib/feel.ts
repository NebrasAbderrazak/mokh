"use client";

/**
 * Small touches of feel: a buzz and a sound when something happens. Both are per-device settings
 * (localStorage), sounds off by default, vibration on.
 *
 * Haptics, honestly:
 *  - Android Chrome: navigator.vibrate works, with patterns.
 *  - iPhone: Safari has no vibrate API. iOS 18+ gives a light system tick when a "switch" checkbox
 *    is toggled during a tap, so we toggle a hidden one. One light tick only, no patterns, only
 *    right after a tap (not when an answer arrives later), and Apple may change it.
 *  - Desktop: nothing.
 */
export type Feel = "tap" | "sent" | "filed" | "error" | "celebrate";

const get = (k: string, def: boolean) => {
  try {
    const v = localStorage.getItem(k);
    return v == null ? def : v === "1";
  } catch {
    return def;
  }
};
export const soundsOn = () => get("mokh-sounds", false);
export const hapticsOn = () => get("mokh-haptics", true);
export const setSounds = (on: boolean) => localStorage.setItem("mokh-sounds", on ? "1" : "0");
export const setHaptics = (on: boolean) => localStorage.setItem("mokh-haptics", on ? "1" : "0");

const PATTERNS: Record<Feel, number | number[]> = { tap: 8, sent: 12, filed: [10, 40, 18], error: [30, 60, 30], celebrate: [12, 40, 12, 40, 24] };

let iosSwitch: HTMLLabelElement | null = null;
function iosTick() {
  if (!iosSwitch) {
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
    iosSwitch = label;
  }
  iosSwitch.click();
}

export function buzz(kind: Feel) {
  if (!hapticsOn() || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (typeof navigator.vibrate === "function") navigator.vibrate(PATTERNS[kind]);
  else if (/iPhone|iPad|iPod/.test(navigator.userAgent)) iosTick();
}

// Sounds are made on the fly (no files): short soft tones.
let ctx: AudioContext | null = null;
/** Call from a tap so the phone lets sounds play later (iPhone needs this). */
export function wakeAudio() {
  if (!soundsOn()) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    /* no audio */
  }
}
/** Lets go of the phone's audio before the microphone starts; the next wakeAudio brings it back. */
export function restAudio() {
  if (ctx?.state === "running") void ctx.suspend().catch(() => {});
}
const NOTES: Record<Feel, [number, number][]> = {
  tap: [[880, 0]],
  sent: [[660, 0]],
  filed: [[784, 0], [1175, 0.09]],
  error: [[330, 0], [262, 0.12]],
  celebrate: [[784, 0], [988, 0.08], [1319, 0.16]],
};
export function chime(kind: Feel) {
  if (!soundsOn()) return;
  try {
    ctx ??= new AudioContext();
    const t0 = ctx.currentTime + 0.01;
    for (const [freq, at] of NOTES[kind]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      g.gain.setValueAtTime(0, t0 + at);
      g.gain.linearRampToValueAtTime(0.12, t0 + at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.22);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + at);
      o.stop(t0 + at + 0.25);
    }
  } catch {
    /* no audio */
  }
}

/** Buzz and sound together. */
export function feel(kind: Feel) {
  buzz(kind);
  chime(kind);
}
