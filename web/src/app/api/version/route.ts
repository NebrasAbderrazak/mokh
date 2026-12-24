// The build this server runs, so an app left open across a deploy can reload itself.
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json({ id: process.env.NEXT_PUBLIC_DEPLOY_ID ?? "dev" }, { headers: { "Cache-Control": "no-store" } });
}
