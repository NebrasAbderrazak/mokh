"use client";
import { useEffect, useState } from "react";
import { buzz, chime, hapticsOn, setHaptics, setSounds, soundsOn, wakeAudio } from "@/lib/feel";

/** This device's buzz and sound settings. */
export function FeelSettings() {
  const [s, setS] = useState({ sounds: false, haptics: true, ios: false, vibrate: false });
  useEffect(() => setS({ sounds: soundsOn(), haptics: hapticsOn(), ios: /iPhone|iPad|iPod/.test(navigator.userAgent), vibrate: typeof navigator.vibrate === "function" }), []);
  const hapticNote = s.vibrate ? "Short buzzes when Mokh files something." : s.ios ? "iPhone (iOS 18+): a light tick when you tap send. Apple allows no stronger buzz in web apps." : "This device can't vibrate.";
  return (
    <div className="sheet" style={{ gap: 10 }}>
      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <span><b style={{ fontFamily: "var(--head)" }}>Sounds</b><span className="note" style={{ display: "block" }}>Soft tones when a line is sent and filed.</span></span>
        <input type="checkbox" role="switch" checked={s.sounds} onChange={(e) => { setSounds(e.target.checked); setS({ ...s, sounds: e.target.checked }); if (e.target.checked) { wakeAudio(); chime("filed"); } }} className="switch" />
      </label>
      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <span><b style={{ fontFamily: "var(--head)" }}>Vibration</b><span className="note" style={{ display: "block" }}>{hapticNote}</span></span>
        <input type="checkbox" role="switch" checked={s.haptics} onChange={(e) => { setHaptics(e.target.checked); setS({ ...s, haptics: e.target.checked }); if (e.target.checked) buzz("filed"); }} className="switch" />
      </label>
    </div>
  );
}
