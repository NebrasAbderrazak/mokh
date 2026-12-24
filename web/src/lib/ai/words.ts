import "server-only";
import { z } from "zod";
import { accountLabel, languageName, LANGS, tzName, type Place } from "../place";
import { nowLocalText } from "../time";

/** What Mokh is told depends on where the person lives. Every rule is written once; only the examples and local habits differ. */

/** Their everyday language may be Tunisian Darija, which needs its own spelling rules and examples. */
export const tunisian = (p: Place) => p.country === "TN" || p.lang === "darija";
export const pick = (p: Place) => (tn: string, other: string) => (tunisian(p) ? tn : other);

const LANG_KEYS = [...LANGS.map((l) => l.key), "other"] as string[] as [string, ...string[]];
export const langJson = (p: Place, description: string) => ({ type: "string", enum: tunisian(p) ? ["darija", "french", "english", "other"] : LANG_KEYS, description });
export const Lang = z.enum(LANG_KEYS);

export const nowLine = (p: Place) => `Now (${tzName(p.tz)}): ${nowLocalText(p)}`;
/** "cash, D17, Flouci or USDT" */
export function accountWords(p: Place, last = "or", without: string[] = []): string {
  const all = p.accounts.filter((a) => !without.includes(a)).map((a) => (["cash", "bank", "card", "savings"].includes(a) ? accountLabel(a).toLowerCase() : accountLabel(a)));
  return all.length > 1 ? `${all.slice(0, -1).join(", ")} ${last} ${all.at(-1)}` : all[0];
}
export const homeLanguage = (p: Place) => languageName(p.lang);

/** Mokh's own fixed lines, for when the app answers without asking the AI. English when a language is missing. */
type Fixed = { undo1: string; undoN: string; undo0: string; clear: string; clearHome: string; nothing: string; again: string; noText: string; noChange: string; searchOff: string; searchFailed: string };
const FIXED: Record<string, Fixed> = {
  english: {
    undo1: "Done, I removed the last thing you added.", undoN: "Done, I removed the last {n} things you added.", undo0: "Nothing was added in the last 24 hours, so there's nothing to undo.",
    clear: "Clear our whole conversation? Your records (spending, reminders...) stay. Tap the button below to confirm.", clearHome: "To clear our conversation, open Talk and tap Clear chat at the top. Your records stay.",
    nothing: "I searched the internet and found nothing. Can you give me more details?", again: "I didn't quite get that. Can you say it another way?",
    noText: "I don't have that text in our conversation any more. Send it again and I'll read all of it.", noChange: "I didn't change anything: either I couldn't find that entry or it's already like that. Tell me which one and what it should be.",
    searchOff: "Internet search is off on this copy, so I can't look that up, and I won't guess.", searchFailed: "The internet search didn't work just now, so I have no answer for you. Try again in a few minutes.",
  },
  french: {
    undo1: "C'est annulé : ton dernier ajout.", undoN: "C'est annulé : tes {n} derniers ajouts.", undo0: "Rien ajouté ces dernières 24 h, rien à annuler.",
    clear: "Effacer toute la conversation ? Tes données (dépenses, rappels...) restent. Appuie sur le bouton ci-dessous pour confirmer.", clearHome: "Pour effacer la conversation, ouvre Talk et touche « Clear chat » en haut. Tes données restent.",
    nothing: "J'ai cherché sur internet et je n'ai rien trouvé. Tu peux préciser ?", again: "Je n'ai pas bien compris. Tu peux reformuler ?",
    noText: "Je n'ai plus ce texte dans la conversation. Renvoie-le moi et je le lis en entier.", noChange: "Je n'ai rien changé : soit je n'ai pas trouvé cette entrée, soit elle est déjà comme ça. Dis-moi laquelle et la bonne valeur.",
    searchOff: "La recherche internet est désactivée ici, donc je ne peux pas vérifier, et je ne vais pas deviner.", searchFailed: "La recherche internet n'a pas marché cette fois, donc je n'ai pas de réponse. Réessaie dans quelques minutes.",
  },
  darija: {
    undo1: "Fasa5t e5er 7aja zedtha.", undoN: "Fasa5t e5er {n} 7ajet zedthom.", undo0: "Ma l9it chay zedto fil 24 se3a lekhra bech nfasa5ou.",
    clear: "Nfasa5 el chat lkol? El ma3loumet mte3ek (masrouf, tfakir...) ma yetmasouch. Enzel 3al bouton louta bech t2akked.", clearHome: "Bech tfasa5 el chat, 7el Talk w enzel 3al “Clear chat” el fou9. El ma3loumet mte3ek ma yetmasouch.",
    nothing: "Lawejt 3al internet w ma l9it chay. 3awedli b tafasil akther?", again: "Ma fhemtekch mli7. 3awedli b tari9a o5ra?",
    noText: "Ma3adech 3andi el texte fel conversation. 3awed ab3athouli w na9rah el kol.", noChange: "Ma badalt chay: ya ma l9itch el 7aja hedhi, ya hiya déjà hakka. 9olli anehi w 9addech lazem tkoun.",
    searchOff: "El recherche 3al internet msakra houni, donc ma najjamch nlawej, w ma n7ebch n5ammen.", searchFailed: "El recherche 3al internet ma5demtech tawa, donc ma 3andich jaweb. 3awed ba3d chwaya.",
  },
  arabic: {
    undo1: "تم، حذفت آخر شيء أضفته.", undoN: "تم، حذفت آخر {n} أشياء أضفتها.", undo0: "لم تُضف شيئًا خلال آخر 24 ساعة، فلا يوجد ما أتراجع عنه.",
    clear: "هل أمسح المحادثة كلها؟ بياناتك (المصاريف، التذكيرات...) تبقى. اضغط الزر أدناه للتأكيد.", clearHome: "لمسح المحادثة، افتح Talk واضغط Clear chat في الأعلى. بياناتك تبقى.",
    nothing: "بحثت في الإنترنت ولم أجد شيئًا. هل تعطيني تفاصيل أكثر؟", again: "لم أفهم جيدًا. هل يمكنك قولها بطريقة أخرى؟",
    noText: "لم يعد هذا النص في محادثتنا. أرسله مرة أخرى وسأقرؤه كاملًا.", noChange: "لم أغيّر شيئًا: إما أنني لم أجد هذا السجل أو أنه كذلك بالفعل. قل لي أي سجل وما القيمة الصحيحة.",
    searchOff: "البحث في الإنترنت متوقف هنا، فلا أستطيع التحقق من ذلك، ولن أخمّن.", searchFailed: "لم ينجح البحث في الإنترنت الآن، فليس لدي جواب. حاول مرة أخرى بعد دقائق.",
  },
  spanish: {
    undo1: "Hecho, he quitado lo último que añadiste.", undoN: "Hecho, he quitado las últimas {n} cosas que añadiste.", undo0: "No añadiste nada en las últimas 24 horas, así que no hay nada que deshacer.",
    clear: "¿Borro toda la conversación? Tus datos (gastos, recordatorios...) se quedan. Toca el botón de abajo para confirmar.", clearHome: "Para borrar la conversación, abre Talk y toca Clear chat arriba. Tus datos se quedan.",
    nothing: "Busqué en internet y no encontré nada. ¿Me das más detalles?", again: "No te he entendido bien. ¿Me lo dices de otra forma?",
    noText: "Ya no tengo ese texto en la conversación. Envíamelo otra vez y lo leo entero.", noChange: "No he cambiado nada: o no encontré esa entrada o ya está así. Dime cuál es y qué valor debe tener.",
    searchOff: "La búsqueda en internet está desactivada aquí, así que no puedo mirarlo, y no voy a adivinar.", searchFailed: "La búsqueda en internet no ha funcionado ahora, así que no tengo respuesta. Prueba otra vez en unos minutos.",
  },
  portuguese: {
    undo1: "Pronto, removi a última coisa que você adicionou.", undoN: "Pronto, removi as últimas {n} coisas que você adicionou.", undo0: "Nada foi adicionado nas últimas 24 horas, então não há o que desfazer.",
    clear: "Apagar toda a conversa? Seus dados (gastos, lembretes...) ficam. Toque no botão abaixo para confirmar.", clearHome: "Para apagar a conversa, abra Talk e toque em Clear chat no topo. Seus dados ficam.",
    nothing: "Procurei na internet e não encontrei nada. Pode me dar mais detalhes?", again: "Não entendi bem. Pode dizer de outra forma?",
    noText: "Não tenho mais esse texto na conversa. Envie de novo e eu leio tudo.", noChange: "Não mudei nada: ou não encontrei esse registro ou ele já está assim. Diga qual é e qual o valor certo.",
    searchOff: "A busca na internet está desligada aqui, então não posso procurar, e não vou adivinhar.", searchFailed: "A busca na internet não funcionou agora, então não tenho resposta. Tente de novo em alguns minutos.",
  },
  italian: {
    undo1: "Fatto, ho tolto l'ultima cosa che hai aggiunto.", undoN: "Fatto, ho tolto le ultime {n} cose che hai aggiunto.", undo0: "Non hai aggiunto nulla nelle ultime 24 ore, quindi non c'è niente da annullare.",
    clear: "Cancello tutta la conversazione? I tuoi dati (spese, promemoria...) restano. Tocca il pulsante qui sotto per confermare.", clearHome: "Per cancellare la conversazione, apri Talk e tocca Clear chat in alto. I tuoi dati restano.",
    nothing: "Ho cercato su internet e non ho trovato nulla. Mi dai qualche dettaglio in più?", again: "Non ho capito bene. Puoi dirlo in un altro modo?",
    noText: "Non ho più quel testo nella conversazione. Rimandamelo e lo leggo tutto.", noChange: "Non ho cambiato nulla: o non ho trovato quella voce o è già così. Dimmi quale e il valore giusto.",
    searchOff: "La ricerca su internet è disattivata qui, quindi non posso controllare, e non tiro a indovinare.", searchFailed: "La ricerca su internet non ha funzionato adesso, quindi non ho una risposta. Riprova tra qualche minuto.",
  },
  german: {
    undo1: "Erledigt, ich habe deinen letzten Eintrag entfernt.", undoN: "Erledigt, ich habe deine letzten {n} Einträge entfernt.", undo0: "In den letzten 24 Stunden kam nichts dazu, also gibt es nichts rückgängig zu machen.",
    clear: "Unser ganzes Gespräch löschen? Deine Daten (Ausgaben, Erinnerungen...) bleiben. Tippe zum Bestätigen auf den Knopf unten.", clearHome: "Um das Gespräch zu löschen, öffne Talk und tippe oben auf Clear chat. Deine Daten bleiben.",
    nothing: "Ich habe im Internet gesucht und nichts gefunden. Hast du mehr Details?", again: "Das habe ich nicht ganz verstanden. Kannst du es anders sagen?",
    noText: "Diesen Text habe ich nicht mehr im Gespräch. Schick ihn noch mal, dann lese ich ihn ganz.", noChange: "Ich habe nichts geändert: Entweder habe ich den Eintrag nicht gefunden oder er ist schon so. Sag mir, welcher es ist und was richtig wäre.",
    searchOff: "Die Internetsuche ist hier ausgeschaltet, also kann ich das nicht nachsehen, und raten will ich nicht.", searchFailed: "Die Internetsuche hat gerade nicht geklappt, also habe ich keine Antwort. Versuch es in ein paar Minuten noch mal.",
  },
  dutch: {
    undo1: "Klaar, ik heb het laatste wat je toevoegde verwijderd.", undoN: "Klaar, ik heb de laatste {n} dingen die je toevoegde verwijderd.", undo0: "Er is de laatste 24 uur niets toegevoegd, dus er valt niets ongedaan te maken.",
    clear: "Ons hele gesprek wissen? Je gegevens (uitgaven, herinneringen...) blijven. Tik op de knop hieronder om te bevestigen.", clearHome: "Om het gesprek te wissen, open Talk en tik bovenaan op Clear chat. Je gegevens blijven.",
    nothing: "Ik heb op internet gezocht en niets gevonden. Kun je meer details geven?", again: "Dat begreep ik niet helemaal. Kun je het anders zeggen?",
    noText: "Ik heb die tekst niet meer in ons gesprek. Stuur hem opnieuw en ik lees alles.", noChange: "Ik heb niets veranderd: ik kon het niet vinden of het staat al zo. Zeg me welke het is en wat het moet zijn.",
    searchOff: "Zoeken op internet staat hier uit, dus ik kan het niet opzoeken, en ik ga niet gokken.", searchFailed: "Zoeken op internet lukte net niet, dus ik heb geen antwoord. Probeer het over een paar minuten opnieuw.",
  },
  turkish: {
    undo1: "Tamam, eklediğin son şeyi kaldırdım.", undoN: "Tamam, eklediğin son {n} şeyi kaldırdım.", undo0: "Son 24 saatte hiçbir şey eklenmedi, geri alınacak bir şey yok.",
    clear: "Tüm konuşmamızı sileyim mi? Kayıtların (harcamalar, hatırlatıcılar...) kalır. Onaylamak için aşağıdaki düğmeye dokun.", clearHome: "Konuşmayı silmek için Talk'u aç ve üstteki Clear chat'e dokun. Kayıtların kalır.",
    nothing: "İnternette aradım ama bir şey bulamadım. Biraz daha ayrıntı verir misin?", again: "Tam anlayamadım. Başka türlü söyler misin?",
    noText: "O metin artık konuşmamızda yok. Tekrar gönder, hepsini okuyayım.", noChange: "Hiçbir şeyi değiştirmedim: ya o kaydı bulamadım ya da zaten öyle. Hangisi olduğunu ve doğru değeri söyle.",
    searchOff: "İnternet araması burada kapalı, bu yüzden bakamıyorum ve tahmin de etmeyeceğim.", searchFailed: "İnternet araması şu an çalışmadı, bu yüzden cevabım yok. Birkaç dakika sonra tekrar dene.",
  },
};
export const fixed = (lang: string, k: keyof Fixed, n = 0) => (FIXED[lang] ?? FIXED.english)[k].replace("{n}", String(n));
