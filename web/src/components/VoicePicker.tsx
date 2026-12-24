"use client";
import { useEffect, useState } from "react";
import type { Speak } from "@/lib/speak";

type SpeakLang = "ar" | "fr" | "en"; // the ones this screen lets you choose
import { chooseVoice, chosenVoice, onVoices, speak, voicesFor } from "@/lib/voiceOut";

const ROWS: { lang: SpeakLang; label: string; sample: Speak }[] = [
  { lang: "ar", label: "Darija", sample: { lang: "ar", text: "أهلا، أنا المخ. سجلتلك قهوة بزوز دينارات." } },
  { lang: "fr", label: "Français", sample: { lang: "fr", text: "Salut, je suis Mokh. J'ai noté ton café, deux dinars." } },
  { lang: "en", label: "English", sample: { lang: "en", text: "Hi, I'm Mokh. I saved your coffee, two dinars." } },
];
/** Which language the device's speech recognition expects, on this device. */
export const LISTEN_KEY = "mokh-listen";
const LISTEN = [
  { code: "ar-TN", label: "Darija (mixed is fine)" },
  { code: "fr-FR", label: "Mostly French" },
  { code: "en-US", label: "Mostly English" },
];
type V = { uri: string; name: string };

/** Which of this device's voices Mokh uses for each language. */
export function VoicePicker() {
  const [voices, setVoices] = useState<Record<SpeakLang, V[]> | null>(null);
  const [picked, setPicked] = useState<Record<SpeakLang, string>>({ ar: "", fr: "", en: "" });
  const [listen, setListen] = useState("ar-TN");
  useEffect(() => {
    setListen(localStorage.getItem(LISTEN_KEY) || "ar-TN");
    const load = () => {
      const of = (l: SpeakLang) => voicesFor(l).map((v) => ({ uri: v.voiceURI, name: `${v.name} (${v.lang})` }));
      setVoices({ ar: of("ar"), fr: of("fr"), en: of("en") });
    };
    setPicked({ ar: chosenVoice("ar"), fr: chosenVoice("fr"), en: chosenVoice("en") });
    load();
    return onVoices(load);
  }, []);
  return (
    <div className="sheet" style={{ gap: 12 }}>
      <label className="field">When I talk, I speak
        <select className="input" value={listen} onChange={(e) => { localStorage.setItem(LISTEN_KEY, e.target.value); setListen(e.target.value); }}>
          {LISTEN.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
        </select>
      </label>
      <p className="note" style={{ margin: 0 }}>How Mokh sounds on this device. Phones rarely have a Tunisian voice, so Darija is read by the Arabic one.</p>
      {ROWS.map(({ lang, label, sample }) => (
        <div key={lang} style={{ display: "flex", alignItems: "flex-end", gap: 10 }}>
          <label className="field" style={{ flex: 1, minWidth: 0 }}>{label}
            <select className="input" value={picked[lang]} onChange={(e) => { chooseVoice(lang, e.target.value); setPicked({ ...picked, [lang]: e.target.value }); }}>
              <option value="">Best available</option>
              {voices?.[lang].map((v) => <option key={v.uri} value={v.uri}>{v.name}</option>)}
            </select>
          </label>
          <button type="button" className="pill" aria-label={`Hear the ${label} voice`} onClick={() => speak(sample)}>Play</button>
        </div>
      ))}
      {voices && !voices.ar.length && <p className="note" style={{ margin: 0 }}>This device has no Arabic voice, so Darija is read by the French one.</p>}
    </div>
  );
}
