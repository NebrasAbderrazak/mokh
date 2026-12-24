// "name" prints the owner's sign-in name; "set" reads a new password on stdin. Same hash as web/src/lib/crypto.ts.
const crypto = require("node:crypto"), fs = require("node:fs"), { Client } = require("pg");
(async () => {
  const c = new Client(process.env.DATABASE_URL);
  await c.connect();
  const { rows: [owner] } = await c.query("select id, name from users where email is null order by created_at limit 1");
  if (!owner) throw new Error("There is no account yet. Open the app and create it.");
  if (process.argv[2] === "set") {
    const salt = crypto.randomBytes(16), pw = fs.readFileSync(0, "utf8");
    const hash = `scrypt$${salt.toString("base64")}$${crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 }).toString("base64")}`;
    await c.query("update users set password_hash = $1 where id = $2", [hash, owner.id]);
  } else console.log(owner.name);
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
