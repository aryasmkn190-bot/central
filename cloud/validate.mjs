const env = process.env;
const required = [
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "CRON_SECRET",
  "VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "CENTRAL_CONTACT",
];
for (const name of required) if (!env[name]?.trim()) throw Error(`Variabel belum diisi: ${name}`);
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.VITE_SUPABASE_URL))
  throw Error("Gunakan Project URL Supabase tanpa garis miring akhir");
if (
  !env.VITE_SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_") ||
  !env.SUPABASE_SECRET_KEY.startsWith("sb_secret_")
)
  throw Error("Pilih Publishable key dan Secret key baru dari Supabase");
if (env.CRON_SECRET.length < 32 || !env.CENTRAL_CONTACT.startsWith("mailto:"))
  throw Error("Periksa CRON_SECRET dan CENTRAL_CONTACT");
if (env.VITE_API_ORIGIN) throw Error("Kosongkan VITE_API_ORIGIN di Vercel");
if (env.FIREBASE_SERVICE_ACCOUNT) {
  let valid = false;
  try {
    const info = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
    valid = !!(info.project_id && info.client_email && info.private_key);
  } catch {}
  if (!valid) throw Error("Format FIREBASE_SERVICE_ACCOUNT tidak valid");
}

// Fail the preview build if the public key does not match the signing key.
const { createECDH } = await import("node:crypto");
const { setVapidDetails } = await import("web-push");
try {
  setVapidDetails(env.CENTRAL_CONTACT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  const pair = createECDH("prime256v1");
  pair.setPrivateKey(Buffer.from(env.VAPID_PRIVATE_KEY, "base64url"));
  if (pair.getPublicKey().toString("base64url") !== env.VAPID_PUBLIC_KEY) throw Error();
} catch {
  throw Error("Periksa pasangan kunci VAPID dan alamat CENTRAL_CONTACT");
}
