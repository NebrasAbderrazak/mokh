import { goodPass, makePass } from "@/lib/builder";

/** First stop on the preview address: swaps the short-lived pass in the link for a cookie, then opens the preview. */
export const dynamic = "force-dynamic";
export function GET(req: Request) {
  if (!goodPass("link", new URL(req.url).searchParams.get("k")))
    return new Response("This link has expired. Go back to El Mokh and tap Open it again.", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(null, { status: 303, headers: { Location: "/app", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Set-Cookie": `mokh_try=${makePass("cookie", 60)}; Path=/app; Max-Age=3600; HttpOnly; Secure; SameSite=Lax` } });
}
