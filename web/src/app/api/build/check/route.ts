import { goodPass } from "@/lib/builder";

/** nginx asks this before every request to the preview address. */
export const dynamic = "force-dynamic";
export function GET(req: Request) {
  const pass = /(?:^|;\s*)mokh_try=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
  return new Response(null, { status: goodPass("cookie", pass) ? 204 : 401 });
}
