import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { channels, posts } from "./demo.ts";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function openDB(
  path = process.env.CENTRAL_DATA_DIR || "../.central-data",
  demo = process.env.CENTRAL_DEMO !== "0",
) {
  if (path !== ":memory:") mkdirSync(path, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path === ":memory:" ? path : resolve(path, "central.db"));
  db.exec(`
 PRAGMA journal_mode=WAL;
 PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS channels(id TEXT PRIMARY KEY,name TEXT UNIQUE NOT NULL,description TEXT,followers INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY,channelId TEXT REFERENCES channels,title TEXT,text TEXT,image TEXT,time INTEGER,counts TEXT,important INTEGER,broadcast INTEGER,editedAt INTEGER);
 CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS profiles(member TEXT PRIMARY KEY REFERENCES members,fullName TEXT DEFAULT '',identityNumber TEXT DEFAULT '',unit TEXT DEFAULT '',roleTitle TEXT DEFAULT '',phone TEXT DEFAULT '',bio TEXT DEFAULT '',avatar TEXT);
 CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,post TEXT REFERENCES posts ON DELETE CASCADE,member TEXT REFERENCES members,body TEXT NOT NULL,time INTEGER NOT NULL,editedAt INTEGER);
 CREATE TABLE IF NOT EXISTS following(member TEXT REFERENCES members,channel TEXT REFERENCES channels,PRIMARY KEY(member,channel));
 CREATE TABLE IF NOT EXISTS actions(member TEXT REFERENCES members,post TEXT REFERENCES posts,saved INTEGER DEFAULT 0,seen INTEGER DEFAULT 0,reaction TEXT,PRIMARY KEY(member,post));
 CREATE TABLE IF NOT EXISTS devices(member TEXT PRIMARY KEY REFERENCES members,address TEXT UNIQUE);
 CREATE TABLE IF NOT EXISTS queue(member TEXT REFERENCES devices ON DELETE CASCADE,post TEXT REFERENCES posts,attempts INTEGER DEFAULT 0,due INTEGER DEFAULT 0,PRIMARY KEY(member,post));
 `);
  const cols = db.prepare("PRAGMA table_info(posts)").all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === "editedAt")) {
    db.exec("ALTER TABLE posts ADD COLUMN editedAt INTEGER");
  }
  if (demo && !db.prepare("SELECT 1 FROM settings WHERE key='seed'").get()) {
    db.exec("BEGIN");
    for (const channel of channels)
      db.prepare("INSERT INTO channels VALUES(?,?,?,?)").run(...channel);
    for (const [idx, [channel, minutes, text, counts, image]] of posts.entries()) {
      const title =
        [
          "Pengarahan peserta Jelajah Pulau Padar",
          "Pendaftaran kelas AI untuk pemula",
          "Jadwal layanan akhir pekan",
        ][idx] ?? "";
      db.prepare("INSERT INTO posts VALUES(?,?,?,?,?,?,?,?,?,NULL)").run(
        channel,
        channel,
        title,
        text,
        image ?? null,
        Date.now() - minutes * 60000,
        JSON.stringify({ "❤️": counts[0], "🔥": counts[1], "😍": counts[2] }),
        Number(idx < 3),
        1,
      );
    }
    db.exec("INSERT INTO settings VALUES('seed','1');COMMIT");
  }
  return db;
}
