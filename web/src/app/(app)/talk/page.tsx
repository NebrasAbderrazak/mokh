import { requireUser } from "@/lib/auth";
import { chatHistory, settingsOf } from "@/lib/queries";
import { isOpen } from "@/lib/open";
import { Talk } from "@/components/Talk";

export default async function TalkPage() {
  const u = await requireUser();
  const [s, history] = await Promise.all([settingsOf(u.id), chatHistory(u.id)]);
  return <Talk connected={s.connected} voice={s.hasVoiceKey} hedi={s.hasSpeechKey} open={isOpen()} history={history} />;
}
