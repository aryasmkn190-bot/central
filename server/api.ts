import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import express from "express";
import { z } from "zod";
import { expiredDestination } from "../cloud/address.mjs";
import { reactions } from "../src/model.ts";
import { hash } from "./database.ts";
import { address, nativeReady, sendTest, vapid } from "./push.ts";

const label = z.string().trim().min(1).max(80);
const adminInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("login") }),
  z.object({ action: z.literal("channel"), name: label.max(38), description: label.max(80) }),
  z.object({
    action: z.literal("publish"),
    channelId: label,
    title: label,
    text: z.string().trim().min(1).max(3000),
    important: z.boolean(),
    broadcast: z.boolean(),
    notify: z.boolean(),
  }),
]);
const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("follow"), id: label, value: z.boolean() }),
  z.object({ action: z.literal("save"), id: label, value: z.boolean() }),
  z.object({ action: z.literal("read"), id: label }),
  z.object({ action: z.literal("react"), id: label, value: z.enum(reactions).nullable() }),
  z.object({ action: z.literal("device"), value: address.nullable() }),
  z.object({ action: z.literal("testPush"), value: address }),
]);
const testCooldown = new Map<string, number>();
const TEST_COOLDOWN_MS = 15000;
function allowTest(member: string) {
  const now = Date.now();
  for (const [k, expiresAt] of testCooldown) {
    if (expiresAt <= now) testCooldown.delete(k);
  }
  if ((testCooldown.get(member) ?? 0) > now) return false;
  return true;
}
export function api(
  db: DatabaseSync,
  options: { testSender?: (db: DatabaseSync, dest: unknown) => Promise<unknown> } = {},
) {
  const deliverTest = options.testSender ?? sendTest;
  const app = express.Router();
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    const origin = req.get("origin");
    if (origin && ["capacitor://localhost", "https://localhost"].includes(origin)) {
      res.set({
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Admin,X-Installation",
      });
      if (req.method === "OPTIONS") return res.sendStatus(204);
    }
    next();
  });
  app.use(express.json({ limit: "32kb" }));
  app.get("/health", (_req, res) =>
    res.json({ ok: !!db.prepare("SELECT 1 FROM posts LIMIT 1").all() }),
  );
  app.use((req, res, next) => {
    const token = req.get("authorization")?.match(/^Bearer ([\da-f]{64})$/)?.[1];
    if (!token) return res.sendStatus(401);
    const member = hash(token);
    res.locals.member = member;
    if (db.prepare("INSERT OR IGNORE INTO members VALUES(?)").run(member).changes) {
      db.prepare(
        "INSERT INTO following SELECT ?,id FROM channels WHERE id IN ('jelajah','tekno','jakarta','kreatif','sport','musik','food')",
      ).run(member);
      db.prepare(
        "INSERT INTO actions(member,post,seen) SELECT ?,id,1 FROM posts WHERE important=0 AND length(id)<36",
      ).run(member);
    }
    next();
  });
  app.get("/feed", (_req, res) => {
    const member = res.locals.member;
    const channels = db
      .prepare(`SELECT id,name,description,followers+(SELECT count(*) FROM following WHERE channel=id) followers,
  EXISTS(SELECT 1 FROM following WHERE channel=id AND member=?) followed FROM channels`)
      .all(member)
      .map((c) => ({ ...c, followed: !!c.followed, verified: true }));
    const posts = db
      .prepare(`SELECT p.*,a.saved,a.seen,a.reaction,
  (SELECT count(*) FROM actions WHERE seen=1 AND post=p.id) readers FROM posts p LEFT JOIN actions a ON a.post=p.id AND a.member=?
  WHERE broadcast OR EXISTS(SELECT 1 FROM following WHERE member=? AND channel=p.channelId) ORDER BY time DESC,p.rowid DESC`)
      .all(member, member);
    const totals = db
      .prepare(
        "SELECT post,reaction,count(*) total FROM actions WHERE reaction IS NOT NULL GROUP BY post,reaction",
      )
      .all();
    const counts = new Map(posts.map((p) => [p.id, JSON.parse(String(p.counts))]));
    for (const r of totals) {
      const c = counts.get(r.post);
      if (c) c[String(r.reaction)] = (c[String(r.reaction)] ?? 0) + Number(r.total);
    }
    res.json({
      channels,
      posts: posts.map((p) => ({
        ...p,
        important: !!p.important,
        broadcast: !!p.broadcast,
        seen: !!p.seen,
        saved: !!p.saved,
        counts: counts.get(p.id),
      })),
      subscribed: !!db.prepare("SELECT 1 FROM devices WHERE member=?").get(member),
      nativeReady,
    });
  });
  app.get("/vapid", (_req, res) => res.json({ key: vapid(db).publicKey }));
  app.post("/admin", (req, res) => {
    const row = db.prepare("SELECT value FROM settings WHERE key='admin'").get();
    if (!row || row.value !== hash(req.get("X-Admin") ?? "")) return res.sendStatus(403);
    const data = adminInput.parse(req.body);
    const id = randomUUID();
    if (data.action === "channel") {
      if (
        !db
          .prepare("INSERT OR IGNORE INTO channels(id,name,description) VALUES(?,?,?)")
          .run(id, data.name, data.description).changes
      )
        return res.sendStatus(409);
      db.prepare("INSERT INTO following VALUES(?,?)").run(res.locals.member, id);
    }
    if (data.action === "publish") {
      if (!db.prepare("SELECT 1 FROM channels WHERE id=?").get(data.channelId))
        return res.sendStatus(404);
      db.exec("BEGIN");
      try {
        db.prepare("INSERT INTO posts VALUES(?,?,?,?,NULL,?,'{}',?,?)").run(
          id,
          data.channelId,
          data.title,
          data.text,
          Date.now(),
          +data.important,
          +data.broadcast,
        );
        if (!data.broadcast)
          db.prepare("INSERT OR IGNORE INTO following VALUES(?,?)").run(
            res.locals.member,
            data.channelId,
          );
        if (data.notify)
          db.prepare(
            `INSERT INTO queue(member,post) SELECT d.member,? FROM devices d WHERE ? OR EXISTS(SELECT 1 FROM following f WHERE f.member=d.member AND channel=?)`,
          ).run(id, +data.broadcast, data.channelId);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    }
    res.json({ id });
  });
  app.post("/action", async (req, res) => {
    const data = input.parse(req.body);
    const m = res.locals.member;
    if (data.action === "testPush") {
      if ("fid" in data.value && !nativeReady) return res.sendStatus(503);
      if (!allowTest(m)) return res.sendStatus(429);
      const serialized = JSON.stringify(data.value);
      db.prepare("DELETE FROM devices WHERE address=? AND member<>?").run(serialized, m);
      db.prepare(
        "INSERT INTO devices VALUES(?,?) ON CONFLICT(member) DO UPDATE SET address=excluded.address",
      ).run(m, serialized);
      testCooldown.set(m, Date.now() + TEST_COOLDOWN_MS);
      try {
        await deliverTest(db, data.value);
      } catch (error) {
        const e = error as { statusCode?: number; code?: string };
        if (expiredDestination(e)) {
          db.prepare("DELETE FROM devices WHERE member=? AND address=?").run(m, serialized);
          return res.sendStatus(410);
        }
        console.warn("Uji push gagal", e.statusCode ?? e.code ?? "provider");
        return res.sendStatus(502);
      }
      return res.json({ ok: true });
    }
    if (data.action === "device") {
      if (data.value && "fid" in data.value && !nativeReady) return res.sendStatus(503);
      if (data.value)
        db.prepare("DELETE FROM devices WHERE address=? AND member<>?").run(
          JSON.stringify(data.value),
          m,
        );
      if (!data.value) db.prepare("DELETE FROM devices WHERE member=?").run(m);
      else
        db.prepare(
          "INSERT INTO devices VALUES(?,?) ON CONFLICT(member) DO UPDATE SET address=excluded.address",
        ).run(m, JSON.stringify(data.value));
    } else if (data.action === "follow") {
      if (!db.prepare("SELECT 1 FROM channels WHERE id=?").get(data.id)) return res.sendStatus(404);
      db.prepare(
        data.value
          ? "INSERT OR IGNORE INTO following VALUES(?,?)"
          : "DELETE FROM following WHERE member=? AND channel=?",
      ).run(m, data.id);
      if (!data.value) {
        db.prepare(
          "DELETE FROM queue WHERE member=? AND post IN (SELECT id FROM posts WHERE channelId=? AND broadcast=0)",
        ).run(m, data.id);
      }
    } else {
      if (
        !db
          .prepare(
            "SELECT 1 FROM posts WHERE id=? AND (broadcast OR channelId IN (SELECT channel FROM following WHERE member=?))",
          )
          .get(data.id, m)
      )
        return res.sendStatus(404);
      db.prepare("INSERT OR IGNORE INTO actions(member,post) VALUES(?,?)").run(m, data.id);
      if (data.action === "read")
        db.prepare("UPDATE actions SET seen=1 WHERE member=? AND post=?").run(m, data.id);
      if (data.action === "save")
        db.prepare("UPDATE actions SET saved=? WHERE member=? AND post=?").run(
          +data.value,
          m,
          data.id,
        );
      if (data.action === "react")
        db.prepare("UPDATE actions SET reaction=? WHERE member=? AND post=?").run(
          data.value,
          m,
          data.id,
        );
    }
    res.json({ ok: true });
  });
  const handleError: express.ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof z.ZodError || error instanceof SyntaxError) return res.sendStatus(400);
    console.error(error.code ?? "API error");
    res.sendStatus(500);
  };
  app.use(handleError);
  return app;
}
