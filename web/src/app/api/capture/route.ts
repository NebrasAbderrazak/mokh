// The Home box (see lib/homeLine.ts).
import { NextResponse } from "next/server";
import { apiUser } from "@/lib/auth";
import { homeLine } from "@/lib/homeLine";
import { readLine, streamLine, wantsStream } from "@/lib/lineStream";
import { MAX_LINE } from "@/lib/limits";
import { aiError, bad } from "../_util";

export async function POST(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const line = await readLine(req, MAX_LINE);
  if (!line) return bad("Type something (up to 20,000 characters).");
  if (line.id && wantsStream(req)) return streamLine(u.id, line.id, (onStage) => homeLine(u.id, line.text, onStage));
  try {
    return NextResponse.json(await homeLine(u.id, line.text));
  } catch (e) {
    return aiError(e);
  }
}
