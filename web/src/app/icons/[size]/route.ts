import { BASE } from "@/lib/base";

// Old icon URLs (installed PWAs, push notifications sent before the new logo) now point at the
// PNGs generated from brand/ by scripts/brand-icons.mjs.
export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const s = Number((await params).size) || 192;
  const file = s <= 96 ? "badge-96.png" : s === 180 ? "apple-touch-icon.png" : s > 192 ? "icon-512.png" : "icon-192.png";
  // Relative Location, so it stays on whatever host the proxy served.
  return new Response(null, { status: 308, headers: { Location: `${BASE}/brand/${file}`, "Cache-Control": "public, max-age=86400" } });
}
