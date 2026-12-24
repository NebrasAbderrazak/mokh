import { revalidatePath } from "next/cache";
import { apiUser } from "@/lib/auth";
import { lookAtPhoto } from "@/lib/ai/photo";
import { checkBudgets } from "@/lib/budgets";
import { MAX_QUESTION } from "@/lib/limits";
import { streamLine } from "@/lib/lineStream";
import { bad, readPhoto } from "../_util";

/** A photo shown in Talk, with or without a question: { id, text, image: { media_type, data } }. The photo itself is not stored. */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const body = (await req.json().catch(() => null)) as { id?: unknown; text?: unknown; image?: unknown } | null;
  const image = readPhoto(body?.image);
  if (image instanceof Response) return image;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (text.length > MAX_QUESTION) return bad("That's a lot of text for one photo. Make it shorter.");
  if (typeof body?.id !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(body.id)) return bad("Send the photo again.");
  return streamLine(u.id, body.id, async (onStage) => {
    const res = await lookAtPhoto(u.id, image, text, onStage);
    if (res.type === "filed") {
      await checkBudgets(u.id).catch(() => {});
      ["/", "/money"].forEach((p) => revalidatePath(p));
    }
    return res;
  });
}
