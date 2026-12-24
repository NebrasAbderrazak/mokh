// Creates web/.env.local with fresh secrets if it does not exist yet.
// Prints only which values were written, never the values themselves.
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as webpush from "web-push";

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".env.local");
const have = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
const has = (k) => new RegExp(`^${k}=`, "m").test(have);
const add = [];

if (!has("ENCRYPTION_KEY")) add.push(`ENCRYPTION_KEY=${crypto.randomBytes(32).toString("base64")}`);
if (!has("VAPID_PUBLIC_KEY")) {
  const v = webpush.generateVAPIDKeys();
  add.push(`VAPID_PUBLIC_KEY=${v.publicKey}`, `VAPID_PRIVATE_KEY=${v.privateKey}`);
}
if (!has("VAPID_SUBJECT")) add.push("# Contact for push services. Use a real mailto: or https: address before deploying.", "VAPID_SUBJECT=mailto:owner@elmokh.invalid");
if (!has("AI_PROVIDER")) add.push("# Optional server-wide AI fallback (each user can also set one in Settings):", "# AI_PROVIDER=sidecar   # or anthropic", "# SIDECAR_URL=", "# SIDECAR_KEY=", "# ANTHROPIC_API_KEY=", "# DATABASE_URL=postgres://...   # unset = embedded Postgres in web/.data");

if (add.length) {
  fs.writeFileSync(file, (have && !have.endsWith("\n") ? have + "\n" : have) + add.join("\n") + "\n", { mode: 0o600 });
  console.log(`Wrote ${add.filter((l) => !l.startsWith("#")).map((l) => l.split("=")[0]).join(", ")} to web/.env.local`);
} else console.log("web/.env.local already has everything.");
