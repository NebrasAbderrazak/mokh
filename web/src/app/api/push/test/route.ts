import { NextResponse } from "next/server";
import { apiUser } from "@/lib/auth";
import { pushConfigured, pushToUser } from "@/lib/push";
import { bad } from "../../_util";

export async function POST() {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  if (!pushConfigured()) return bad("Push keys are missing on the server. Run npm run setup.", 500);
  const sent = await pushToUser(u.id, { title: "Mokh", body: "Ahla! Notifications work.", url: "reminders", tag: "test" });
  return NextResponse.json({ sent });
}
