import { LANGS } from "./place";

/** What Mokh says out loud: the text for the voice, and the language of the voice that must read it. */
/** Azure gives 500,000 free characters a month; Mokh stops before that and uses the phone's voice. */
export const SPEECH_LIMIT = 450_000;

export type SpeakLang = "ar" | "fr" | "en" | "es" | "pt" | "it" | "de" | "nl" | "tr";
export type Speak = { lang: SpeakLang; text: string };

const ARABIC = /[\u0600-\u06FF]/;
const FRENCH = /[éèêàùçœ]|\b(je|tu|est|les|des|une|dans|pour|avec|cette?|ton|tes|rien|dépenses?|aucune?|semaine|mois)\b/i;
const DARIJA = /[a-z][3795][a-z]|\b[3795][a-z]{2,}|\b(sajjalt\w*|ma\s+\w+ch|mte3\w*|bech|chhar|ghodwa|lyoum|ahla|aslema|barcha|chnowa|kifech|fama|w|el|fil)\b/i;

const LETTERS: Record<string, string> = {
  ا: "a", أ: "a", إ: "i", آ: "a", ى: "a", ة: "a", ء: "", ئ: "i", ؤ: "ou", ب: "b", پ: "p", ت: "t", ث: "th", ج: "j", ح: "7", خ: "kh", د: "d", ذ: "dh", ر: "r", ز: "z", س: "s", ش: "ch",
  ص: "s", ض: "dh", ط: "t", ظ: "dh", ع: "3", غ: "gh", ف: "f", ڤ: "v", ق: "9", ڨ: "g", ك: "k", ل: "l", م: "m", ن: "n", ه: "h", و: "w", ي: "y", "،": ",", "؟": "?", "؛": ";",
};
/** Darija is shown in Latin letters. When a few Arabic ones slip into such a line ("nنجمch"), spell them the same way. */
export function latinDarija(raw: string): string {
  const text = raw.replace(/[ʿʻ]/g, "3").replace(/ʾ/g, "2"); // scholarly signs nobody types: "ta9ʿed"
  const arabic = text.match(/[\u0600-\u06FF]/g)?.length ?? 0;
  const blended = /[a-z][\u0600-\u06FF]|[\u0600-\u06FF][a-z]/i.test(text); // both alphabets inside one word
  if (!arabic || (!blended && (text.match(/[a-z]/gi)?.length ?? 0) <= arabic)) return text; // all Latin, or really written in Arabic
  return text.replace(/[\u0600-\u06FF]/g, (c) => LETTERS[c] ?? "");
}

/** For lines that come without a language (older answers, no AI). */
export function guessSpeak(text: string): Speak {
  if (ARABIC.test(text)) return { lang: "ar", text };
  if (FRENCH.test(text) || DARIJA.test(text)) return { lang: "fr", text }; // Latin Darija: French sounds are the closest
  return { lang: "en", text };
}

/** Darija is shown in Latin letters but read from its Arabic spelling, by an Arabic voice. */
export function speakFor(lang: string, text: string, spoken = ""): Speak {
  if (lang === "darija") return ARABIC.test(spoken) ? { lang: "ar", text: spoken } : { lang: ARABIC.test(text) ? "ar" : "fr", text };
  const voice = LANGS.find((l) => l.key === lang)?.voice;
  return voice ? { lang: voice, text } : guessSpeak(text);
}

/** Same words, easier to read aloud: no emojis or quotes, and money as people say it ("2.800 TND" -> "2.8 dinars"). */
export function forVoice({ lang, text }: Speak): string {
  const coin = lang === "ar" ? "دينار" : "dinars";
  return text
    .replace(/(\d+)[.,](\d{3})\s*(?:TND|DT)\b/g, (_, a: string, b: string) => {
      const dec = b.replace(/0+$/, "");
      return `${a}${dec ? (lang === "en" ? "." : ",") + dec : ""} ${coin}`;
    })
    .replace(/\b(?:TND|DT)\b/g, coin)
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D“”"«»*_#]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}
