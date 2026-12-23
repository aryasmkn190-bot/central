import { randomBytes } from "node:crypto";
import { hash, openDB } from "./database.ts";

if (!process.stdout.isTTY) throw Error("Jalankan di terminal pribadi.");
const db = openDB();
const key = randomBytes(32).toString("base64url");
db.prepare("INSERT OR REPLACE INTO settings VALUES('admin',?)").run(hash(key));
console.log("Kunci admin baru (kunci lama dinonaktifkan). Simpan di pengelola kata sandi.\n", key);
db.close();
