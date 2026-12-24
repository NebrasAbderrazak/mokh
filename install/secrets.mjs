// Prints fresh secrets for the .env file. Run once, by ./elmokh install.
import crypto from "node:crypto";
const push = crypto.createECDH("prime256v1"); // the key pair web push needs
push.generateKeys();
const letters = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i
const word = () => Array.from({ length: 4 }, () => letters[crypto.randomInt(letters.length)]).join("");
console.log(`POSTGRES_PASSWORD=${crypto.randomBytes(24).toString("hex")}
ENCRYPTION_KEY=${crypto.randomBytes(32).toString("base64")}
VAPID_PUBLIC_KEY=${push.getPublicKey("base64url")}
VAPID_PRIVATE_KEY=${Buffer.from(push.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url")}
SETUP_CODE=${word()}-${word()}-${word()}`);
