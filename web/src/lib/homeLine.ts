import "server-only";
import { revalidatePath } from "next/cache";
import { captureLine } from "./ai/capture";
import { chat, type Stage } from "./ai/chat";
import { aiConfig } from "./ai/provider";
import { checkBudgets } from "./budgets";

/**
 * One line from the Home box (or the iPhone Shortcut). It goes through the same brain as Talk,
 * so a question, a greeting or "delete that" gets an answer instead of being saved as a note.
 */
export async function homeLine(userId: string, text: string, onStage?: (s: Stage) => void) {
  // No AI connected: captureLine keeps the line as an unfiled note so nothing is lost.
  if (!(await aiConfig(userId))) return captureLine(userId, text);
  const res = await chat(userId, text, false, onStage);
  if (res.type === "filed") {
    await checkBudgets(userId).catch(() => {});
    ["/", "/money", "/reminders", "/memory", "/habits"].forEach((p) => revalidatePath(p));
    return res.filed;
  }
  if (res.changed) ["/", "/money", "/reminders", "/memory", "/habits"].forEach((p) => revalidatePath(p));
  return { captureId: "", reply: res.links?.length ? `${res.answer} 🔗 Talk` : res.answer, items: [], unfiled: false, said: true, changed: !!res.changed };
}
