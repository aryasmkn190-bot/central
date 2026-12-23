import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { generateVAPIDKeys } from "web-push";

const keys = generateVAPIDKeys();
writeFileSync(
  ".env.push.local",
  [
    `CRON_SECRET=${randomBytes(32).toString("hex")}`,
    `VAPID_PUBLIC_KEY=${keys.publicKey}`,
    `VAPID_PRIVATE_KEY=${keys.privateKey}`,
    "",
  ].join("\n"),
  { flag: "wx", mode: 0o600 },
);
console.log(
  "Simpan tiga nilai dari .env.push.local di pengelola kata sandi. Jangan bagikan berkas ini.",
);
