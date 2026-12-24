import { BASE } from "@/lib/base";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { COUNTRIES, countryName } from "@/lib/place";
import { HelloForm } from "./HelloForm";

export const dynamic = "force-dynamic";

/** The three questions after signing up. */
export default async function Hello() {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (u.ready) redirect("/");
  const said = (await headers()).get("accept-language")?.slice(0, 5) ?? "";
  const countries = COUNTRIES.map((c) => ({ code: c, name: countryName(c) })).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <main className="app narrow" style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: 20 }}>
      <img className="logo" src={`${BASE}/brand/el-mokh-logo.svg`} alt="el mokh" width={136} height={42} />
      <div className="paper" style={{ padding: 22 }}>
        <h1 className="h1" style={{ fontSize: 28, lineHeight: 1.05 }}>Three quick things.</h1>
        <p style={{ color: "var(--paper-mute)", fontSize: 14, margin: "8px 0 0" }}>So Mokh talks your language and counts in your money.</p>
      </div>
      <HelloForm name={u.name} countries={countries} browser={said} />
    </main>
  );
}
