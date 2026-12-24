// Shared by server and client: where a person lives and how they count and talk. Nothing in the app may assume a country.

export type Place = {
  country: string; // ISO code, "TN"
  currency: string; // ISO code, "TND"
  tz: string; // "Africa/Tunis"
  lang: string; // one of LANGS: what Mokh speaks first; he still follows the language they write in
  accounts: string[]; // keys of ACCOUNTS they keep money in
};

/** What Mokh can be asked to speak. voice: the device voice that reads it. */
export const LANGS = [
  { key: "english", label: "English", voice: "en" },
  { key: "french", label: "Français", voice: "fr" },
  { key: "darija", label: "Tounsi (Darija)", voice: "ar" },
  { key: "arabic", label: "العربية", voice: "ar" },
  { key: "spanish", label: "Español", voice: "es" },
  { key: "portuguese", label: "Português", voice: "pt" },
  { key: "italian", label: "Italiano", voice: "it" },
  { key: "german", label: "Deutsch", voice: "de" },
  { key: "dutch", label: "Nederlands", voice: "nl" },
  { key: "turkish", label: "Türkçe", voice: "tr" },
] as const;
export const isLang = (s: string) => LANGS.some((l) => l.key === s);

/** The language by name, for the AI. */
export const languageName = (key: string) => (key === "darija" ? "Tunisian Darija" : key[0].toUpperCase() + key.slice(1));

/** Where money can be kept. only: shown first to people of that country. USDT is off unless they pick it. */
export const ACCOUNTS: { key: string; label: string; only?: string }[] = [
  { key: "cash", label: "Cash" },
  { key: "bank", label: "Bank account" },
  { key: "card", label: "Card" },
  { key: "savings", label: "Savings" },
  { key: "d17", label: "D17", only: "TN" },
  { key: "flouci", label: "Flouci", only: "TN" },
  { key: "usdt", label: "USDT" },
];
export const accountLabel = (key: string) => ACCOUNTS.find((a) => a.key === key)?.label ?? key;
export const accountsFor = (country: string): string[] => (country === "TN" ? ["cash", "bank", "d17", "flouci"] : ["cash", "bank"]);

const CURRENCY: Record<string, string> = Object.fromEntries(
  `EUR:AD AT AX BE BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM VA XK YT BG
USD:US AS EC SV GU MH FM MP PW PR TL TC VG VI IO BQ ZW|TND:TN|DZD:DZ|MAD:MA EH|LYD:LY|EGP:EG|SDG:SD|MRU:MR|SAR:SA|AED:AE|QAR:QA|KWD:KW|BHD:BH|OMR:OM|JOD:JO|LBP:LB|SYP:SY|IQD:IQ|YER:YE|ILS:IL PS|TRY:TR|IRR:IR
GBP:GB GG IM JE|CHF:CH LI|SEK:SE|NOK:NO SJ BV|DKK:DK FO GL|ISK:IS|PLN:PL|CZK:CZ|HUF:HU|RON:RO|RSD:RS|BAM:BA|MKD:MK|ALL:AL|MDL:MD|UAH:UA|BYN:BY|RUB:RU|GEL:GE|AMD:AM|AZN:AZ
CAD:CA|MXN:MX|BRL:BR|ARS:AR|CLP:CL|COP:CO|PEN:PE|UYU:UY|PYG:PY|BOB:BO|VES:VE|GYD:GY|SRD:SR|CRC:CR|GTQ:GT|HNL:HN|NIO:NI|PAB:PA|BZD:BZ|CUP:CU|DOP:DO|HTG:HT|JMD:JM|TTD:TT|BBD:BB|BSD:BS|BMD:BM|KYD:KY|AWG:AW|XCG:CW SX|XCD:AG AI DM GD KN LC MS VC|FKP:FK
XOF:BJ BF CI GW ML NE SN TG|XAF:CM CF TD CG GQ GA|NGN:NG|GHS:GH|GMD:GM|GNF:GN|SLE:SL|LRD:LR|CVE:CV|STN:ST|KES:KE|UGX:UG|TZS:TZ|RWF:RW|BIF:BI|ETB:ET|ERN:ER|DJF:DJ|SOS:SO|SSP:SS|CDF:CD|AOA:AO|ZMW:ZM|MWK:MW|MZN:MZ|MGA:MG|MUR:MU|SCR:SC|KMF:KM|ZAR:ZA|NAD:NA|BWP:BW|LSL:LS|SZL:SZ|SHP:SH
INR:IN|PKR:PK|BDT:BD|LKR:LK|NPR:NP|BTN:BT|MVR:MV|AFN:AF|KZT:KZ|UZS:UZ|KGS:KG|TJS:TJ|TMT:TM|MNT:MN|CNY:CN|HKD:HK|MOP:MO|TWD:TW|JPY:JP|KRW:KR|KPW:KP|VND:VN|LAK:LA|KHR:KH|THB:TH|MMK:MM|MYR:MY|SGD:SG|IDR:ID|PHP:PH|BND:BN
AUD:AU KI NR TV NF CX CC|NZD:NZ CK NU TK PN|FJD:FJ|PGK:PG|SBD:SB|VUV:VU|WST:WS|TOP:TO|XPF:NC PF WF`
    .split(/[|\n]/)
    .flatMap((x) => { const [c, list] = x.split(":"); return list.split(" ").map((k) => [k, c]); }),
);
export const COUNTRIES = Object.keys(CURRENCY);
export const CURRENCIES = [...new Set(Object.values(CURRENCY))].sort();
export const currencyOf = (country: string) => CURRENCY[country] ?? "USD";
export const countryName = (code: string) => new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
export const currencyName = (code: string) => new Intl.DisplayNames(["en"], { type: "currency" }).of(code) ?? code;

export function isTz(tz: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return !!tz; } catch { return false; }
}
/** "Europe/Paris" -> "Paris time". */
export const tzName = (tz: string) => `${tz.split("/").at(-1)!.replace(/_/g, " ")} time`;

/** Used until someone answers the setup questions. */
export const NOWHERE: Place = { country: "US", currency: "USD", tz: "UTC", lang: "english", accounts: ["cash", "bank"] };

/** What their microphone should listen for. */
export const listenTag = (p: Place) =>
  ({ darija: "ar-TN", arabic: "ar-SA", french: "fr-FR", spanish: "es-ES", portuguese: p.country === "PT" ? "pt-PT" : "pt-BR", italian: "it-IT", german: "de-DE", dutch: "nl-NL", turkish: "tr-TR" } as Record<string, string>)[p.lang] ?? (p.country === "GB" ? "en-GB" : "en-US");

/** Example lines in their own language, for empty screens: they can be tapped and sent as they are. */
type Examples = { coffee: string; slept: string; owes: string; iOwe: string; remind: string; weekly: string; subs: string; ask: string };
const EXAMPLES: Record<string, Examples> = {
  english: { coffee: "coffee 2.5", slept: "slept 7h", owes: "Ahmed owes me 50", iOwe: "I owe Sami 20", remind: "remind me tomorrow at 9 to pay the internet", weekly: "remind me every sunday at 20:00 to plan the week", subs: "netflix 12 every month", ask: "how much did I spend this month?" },
  darija: { coffee: "kahwa 2.5", slept: "slept 7h", owes: "Ahmed owes me 50", iOwe: "I owe Sami 20", remind: "fakarni ghodwa 9 nkhallas internet", weekly: "remind me every sunday 20:00 to plan the week", subs: "netflix 30 kol chhar", ask: "9adeh srafet had chhar?" },
  french: { coffee: "café 2,50", slept: "dormi 7h", owes: "Ahmed me doit 50", iOwe: "je dois 20 à Sami", remind: "rappelle-moi demain à 9h de payer internet", weekly: "rappelle-moi chaque dimanche à 20h de préparer la semaine", subs: "netflix 14 par mois", ask: "combien j'ai dépensé ce mois-ci ?" },
  arabic: { coffee: "قهوة 2.5", slept: "نمت 7 ساعات", owes: "أحمد مدين لي بـ 50", iOwe: "أنا مدين لسامي بـ 20", remind: "ذكّرني غدًا الساعة 9 بدفع الإنترنت", weekly: "ذكّرني كل أحد الساعة 20:00 بتخطيط الأسبوع", subs: "نتفليكس 12 كل شهر", ask: "كم صرفت هذا الشهر؟" },
  spanish: { coffee: "café 2,50", slept: "dormí 7h", owes: "Ahmed me debe 50", iOwe: "le debo 20 a Sami", remind: "recuérdame mañana a las 9 pagar internet", weekly: "recuérdame cada domingo a las 20:00 planear la semana", subs: "netflix 13 al mes", ask: "¿cuánto he gastado este mes?" },
  portuguese: { coffee: "café 2,50", slept: "dormi 7h", owes: "Ahmed me deve 50", iOwe: "devo 20 ao Sami", remind: "me lembra amanhã às 9 de pagar a internet", weekly: "me lembra todo domingo às 20:00 de planejar a semana", subs: "netflix 12 por mês", ask: "quanto gastei este mês?" },
  italian: { coffee: "caffè 1,50", slept: "dormito 7h", owes: "Ahmed mi deve 50", iOwe: "devo 20 a Sami", remind: "ricordami domani alle 9 di pagare internet", weekly: "ricordami ogni domenica alle 20:00 di pianificare la settimana", subs: "netflix 13 al mese", ask: "quanto ho speso questo mese?" },
  german: { coffee: "Kaffee 2,50", slept: "7h geschlafen", owes: "Ahmed schuldet mir 50", iOwe: "ich schulde Sami 20", remind: "erinnere mich morgen um 9, das Internet zu bezahlen", weekly: "erinnere mich jeden Sonntag um 20:00, die Woche zu planen", subs: "Netflix 14 im Monat", ask: "wie viel habe ich diesen Monat ausgegeben?" },
  dutch: { coffee: "koffie 2,50", slept: "7u geslapen", owes: "Ahmed is me 50 schuldig", iOwe: "ik ben Sami 20 schuldig", remind: "herinner me morgen om 9 aan het internet betalen", weekly: "herinner me elke zondag om 20:00 aan de weekplanning", subs: "netflix 14 per maand", ask: "hoeveel heb ik deze maand uitgegeven?" },
  turkish: { coffee: "kahve 90", slept: "7 saat uyudum", owes: "Ahmed bana 500 borçlu", iOwe: "Sami'ye 200 borcum var", remind: "yarın 9'da internet faturasını ödememi hatırlat", weekly: "her pazar 20:00'de haftayı planlamamı hatırlat", subs: "netflix her ay 230", ask: "bu ay ne kadar harcadım?" },
};
export const examplesFor = (p: Place) => EXAMPLES[p.lang] ?? EXAMPLES.english;

/** The time zones of a country. Empty where the browser doesn't know. */
export function zonesOf(country: string): string[] {
  try {
    const l = new Intl.Locale(`und-${country}`) as Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] };
    return l.getTimeZones?.() ?? l.timeZones ?? [];
  } catch {
    return [];
  }
}
const hourIn = (tz: string, at: number) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(at);
/**
 * The device's clock, by the name of the country's own zone when both show the same time all year: Windows says
 * "Lagos" in Tunis and "Paris" in Madrid. Someone travelling keeps the clock of their device.
 */
export function clockFor(country: string, device: string): string {
  const zones = zonesOf(country);
  if (!device) return zones[0] ?? "UTC";
  if (zones.includes(device)) return device;
  const year = new Date().getUTCFullYear(), months = [0, 3, 6, 9].map((m) => Date.UTC(year, m, 15, 12));
  return zones.find((z) => months.every((t) => hourIn(z, t) === hourIn(device, t))) ?? device;
}
