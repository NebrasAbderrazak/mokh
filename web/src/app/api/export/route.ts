import { apiUser } from "@/lib/auth";
import { exportAll, recordsCsv } from "@/lib/ownData";
import { localDay } from "@/lib/modules";
import { bad } from "../_util";

/** A copy of the user's own data. ?as=csv gives the records only, for Excel; otherwise everything as JSON. */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = await apiUser();
  if (!u) return bad("Sign in first.", 401);
  const csv = new URL(req.url).searchParams.get("as") === "csv";
  try {
    const all = await exportAll(u.id);
    const name = `el-mokh-${localDay(new Date(), u.place)}.${csv ? "csv" : "json"}`;
    return new Response(csv ? recordsCsv(all.records) : JSON.stringify(all, null, 2), {
      headers: {
        "Content-Type": csv ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("export failed", (e as Error).name); // never the data
    return bad("Couldn't make the file. Try again in a moment.", 500);
  }
}
