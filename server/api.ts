import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import express from "express";
import { z } from "zod";
import { expiredDestination, isNativeAddress } from "../cloud/address.mjs";
import { reactions } from "../src/model.ts";
import { hash } from "./database.ts";
import { address, flush, nativeReady, sendTest, vapid } from "./push.ts";

const label = z.string().trim().min(1).max(80);
const imageData = z.string().max(2800000);
const commentText = z.string().trim().min(1).max(1000);

function validateImageData(image: string) {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(image);
  if (!match) return false;
  const bytes = Buffer.from(match[2], "base64");
  const type = match[1];
  const signature = bytes.subarray(0, 12).toString("hex");
  return (
    bytes.length <= 2097152 &&
    (
      { png: /^89504e470d0a1a0a/, jpeg: /^ffd8ff/, webp: /^52494646.{8}57454250/ } as Record<
        string,
        RegExp
      >
    )[type].test(signature)
  );
}

const adminInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("login") }),
  z.object({ action: z.literal("channel"), name: label.max(38), description: label.max(80) }),
  z.object({
    action: z.literal("updateChannel"),
    id: label,
    name: label.max(38),
    description: label.max(80),
  }),
  z.object({ action: z.literal("deleteChannel"), id: label }),
  z.object({
    action: z.literal("publish"),
    channelId: label,
    title: label,
    text: z.string().trim().min(1).max(3000),
    important: z.boolean(),
    broadcast: z.boolean(),
    notify: z.boolean(),
    image: imageData.optional(),
  }),
  z.object({
    action: z.literal("updatePost"),
    id: label,
    channelId: label,
    title: label,
    text: z.string().trim().min(1).max(3000),
    important: z.boolean(),
    broadcast: z.boolean(),
    image: imageData.optional(),
    removeImage: z.boolean().optional(),
  }),
  z.object({ action: z.literal("deletePost"), id: label }),
  z.object({ action: z.literal("adminDeleteComment"), id: label }),
  z.object({ action: z.literal("flushQueue") }),
]);

const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("follow"), id: label, value: z.boolean() }),
  z.object({ action: z.literal("save"), id: label, value: z.boolean() }),
  z.object({ action: z.literal("read"), id: label }),
  z.object({ action: z.literal("react"), id: label, value: z.enum(reactions).nullable() }),
  z.object({ action: z.literal("device"), value: address.nullable() }),
  z.object({ action: z.literal("testPush"), value: address }),
  z.object({
    action: z.literal("profile"),
    fullName: z.string().trim().min(1).max(80),
    identityNumber: z.string().trim().max(40).default(""),
    unit: z.string().trim().max(60).default(""),
    roleTitle: z.string().trim().max(60).default(""),
    phone: z.string().trim().max(24).default(""),
    bio: z.string().trim().max(160).default(""),
    avatar: imageData.optional(),
    removeAvatar: z.boolean().optional(),
  }),
  z.object({ action: z.literal("comment"), id: label, text: commentText }),
  z.object({ action: z.literal("updateComment"), id: label, text: commentText }),
  z.object({ action: z.literal("deleteComment"), id: label }),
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
  app.use(express.json({ limit: "4mb" }));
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
  function isAdminRequest(req: express.Request) {
    const row = db.prepare("SELECT value FROM settings WHERE key='admin'").get();
    return !!row && row.value === hash(req.get("X-Admin") ?? "");
  }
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
    const allComments = db
      .prepare(
        `SELECT c.id,c.post,c.member,c.body,c.time,c.editedAt,
        pr.fullName,pr.roleTitle,pr.unit,pr.avatar
        FROM comments c LEFT JOIN profiles pr ON pr.member=c.member
        ORDER BY c.time ASC, c.rowid ASC`,
      )
      .all() as Array<Record<string, unknown>>;
    const commentsByPost = new Map<string, Array<Record<string, unknown>>>();
    for (const row of allComments) {
      const pid = String(row.post);
      const list = commentsByPost.get(pid) ?? [];
      list.push({
        id: String(row.id),
        postId: pid,
        memberId: String(row.member),
        authorName: String(row.fullName || "").trim() || "Anggota",
        authorSubtitle: [row.roleTitle, row.unit].filter(Boolean).join(" · "),
        authorAvatar: row.avatar ? String(row.avatar) : null,
        isAdmin: false,
        mine: String(row.member) === member,
        text: String(row.body),
        time: Number(row.time),
        edited: row.editedAt != null,
        editedAt: row.editedAt != null ? Number(row.editedAt) : null,
      });
      commentsByPost.set(pid, list);
    }
    const pr = db.prepare("SELECT * FROM profiles WHERE member=?").get(member) as
      | Record<string, unknown>
      | undefined;
    res.json({
      me: {
        id: member,
        profile: {
          fullName: String(pr?.fullName ?? ""),
          identityNumber: String(pr?.identityNumber ?? ""),
          unit: String(pr?.unit ?? ""),
          roleTitle: String(pr?.roleTitle ?? ""),
          phone: String(pr?.phone ?? ""),
          bio: String(pr?.bio ?? ""),
          avatar: pr?.avatar ? String(pr.avatar) : null,
        },
      },
      channels,
      posts: posts.map((p) => {
        const postComments = commentsByPost.get(String(p.id)) ?? [];
        return {
          ...p,
          important: !!p.important,
          broadcast: !!p.broadcast,
          seen: !!p.seen,
          saved: !!p.saved,
          editedAt: p.editedAt != null ? Number(p.editedAt) : null,
          counts: counts.get(p.id),
          commentCount: postComments.length,
          comments: postComments,
        };
      }),
      subscribed: !!db.prepare("SELECT 1 FROM devices WHERE member=?").get(member),
      nativeReady,
    });
  });
  app.get("/vapid", (_req, res) => res.json({ key: vapid(db).publicKey }));
  app.get("/admin", (req, res) => {
    if (!isAdminRequest(req)) return res.sendStatus(403);
    const member = res.locals.member;
    const channels = db
      .prepare(
        `SELECT c.id,c.name,c.description,
        c.followers+(SELECT count(*) FROM following WHERE channel=c.id) followers,
        (SELECT count(*) FROM posts WHERE channelId=c.id) postCount
        FROM channels c ORDER BY c.rowid ASC`,
      )
      .all();
    const posts = db
      .prepare(
        `SELECT p.id,p.channelId,c.name channelName,p.title,p.text,p.image,p.important,p.broadcast,p.time,p.editedAt,
        (SELECT count(*) FROM actions WHERE seen=1 AND post=p.id) readers,
        (SELECT count(*) FROM comments WHERE post=p.id) commentCount
        FROM posts p JOIN channels c ON c.id=p.channelId ORDER BY p.time DESC, p.rowid DESC`,
      )
      .all()
      .map((p) => ({
        ...p,
        important: !!p.important,
        broadcast: !!p.broadcast,
        editedAt: p.editedAt != null ? Number(p.editedAt) : null,
      }));
    const members = db
      .prepare(
        `SELECT m.id,pr.fullName,pr.identityNumber,pr.unit,pr.roleTitle,pr.phone,pr.bio,pr.avatar,
        (SELECT count(*) FROM devices d WHERE d.member=m.id) devices
        FROM members m LEFT JOIN profiles pr ON pr.member=m.id`,
      )
      .all()
      .map((m) => ({
        id: String(m.id),
        email: `anggota-${String(m.id).slice(0, 6)}@lokal`,
        fullName: String(m.fullName ?? ""),
        identityNumber: String(m.identityNumber ?? ""),
        unit: String(m.unit ?? ""),
        roleTitle: String(m.roleTitle ?? ""),
        phone: String(m.phone ?? ""),
        bio: String(m.bio ?? ""),
        avatar: m.avatar ? String(m.avatar) : null,
        isAdmin: String(m.id) === member,
        isSelf: String(m.id) === member,
        devices: Number(m.devices ?? 0),
      }));
    const comments = db
      .prepare(
        `SELECT cm.id,cm.post postId,p.title postTitle,c.name channelName,cm.member memberId,
        cm.body text,cm.time,cm.editedAt,pr.fullName,pr.avatar
        FROM comments cm
        JOIN posts p ON p.id=cm.post
        JOIN channels c ON c.id=p.channelId
        LEFT JOIN profiles pr ON pr.member=cm.member
        ORDER BY cm.time DESC LIMIT 100`,
      )
      .all()
      .map((cm) => ({
        id: String(cm.id),
        postId: String(cm.postId),
        postTitle: String(cm.postTitle ?? ""),
        channelName: String(cm.channelName ?? ""),
        memberId: String(cm.memberId),
        authorName: String(cm.fullName || "").trim() || "Anggota",
        authorEmail: `anggota-${String(cm.memberId).slice(0, 6)}@lokal`,
        authorAvatar: cm.avatar ? String(cm.avatar) : null,
        text: String(cm.text),
        time: Number(cm.time),
        edited: cm.editedAt != null,
      }));
    res.json({
      stats: {
        posts: posts.length,
        channels: channels.length,
        members: members.length,
        admins: 1,
        devices: Number(
          (db.prepare("SELECT count(*) n FROM devices").get() as { n: number })?.n ?? 0,
        ),
        pendingQueue: Number(
          (db.prepare("SELECT count(*) n FROM queue WHERE attempts<5").get() as { n: number })?.n ??
            0,
        ),
        comments: Number(
          (db.prepare("SELECT count(*) n FROM comments").get() as { n: number })?.n ?? 0,
        ),
      },
      channels,
      posts,
      members,
      comments,
    });
  });
  app.post("/admin", async (req, res) => {
    if (!isAdminRequest(req)) return res.sendStatus(403);
    const data = adminInput.parse(req.body);
    if (data.action === "flushQueue") {
      let processed = 0;
      await flush(db, async () => {
        processed++;
      });
      return res.json({ processed });
    }
    const id = randomUUID();
    if (data.action === "channel") {
      if (
        !db
          .prepare("INSERT OR IGNORE INTO channels(id,name,description) VALUES(?,?,?)")
          .run(id, data.name, data.description).changes
      )
        return res.sendStatus(409);
      db.prepare("INSERT INTO following VALUES(?,?)").run(res.locals.member, id);
    } else if (data.action === "updateChannel") {
      try {
        const changed = db
          .prepare("UPDATE channels SET name=?,description=? WHERE id=?")
          .run(data.name, data.description, data.id).changes;
        if (!changed) return res.sendStatus(404);
      } catch {
        return res.sendStatus(409);
      }
      return res.json({ id: data.id });
    } else if (data.action === "deleteChannel") {
      if (!db.prepare("SELECT 1 FROM channels WHERE id=?").get(data.id)) return res.sendStatus(404);
      db.exec("BEGIN");
      try {
        db.prepare(
          "DELETE FROM comments WHERE post IN (SELECT id FROM posts WHERE channelId=?)",
        ).run(data.id);
        db.prepare(
          "DELETE FROM actions WHERE post IN (SELECT id FROM posts WHERE channelId=?)",
        ).run(data.id);
        db.prepare("DELETE FROM queue WHERE post IN (SELECT id FROM posts WHERE channelId=?)").run(
          data.id,
        );
        db.prepare("DELETE FROM posts WHERE channelId=?").run(data.id);
        db.prepare("DELETE FROM following WHERE channel=?").run(data.id);
        db.prepare("DELETE FROM channels WHERE id=?").run(data.id);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return res.json({ id: data.id });
    } else if (data.action === "publish") {
      if (!db.prepare("SELECT 1 FROM channels WHERE id=?").get(data.channelId))
        return res.sendStatus(404);
      if (data.image !== undefined && !validateImageData(data.image)) return res.sendStatus(400);
      db.exec("BEGIN");
      try {
        db.prepare("INSERT INTO posts VALUES(?,?,?,?,?,?,'{}',?,?,NULL)").run(
          id,
          data.channelId,
          data.title,
          data.text,
          data.image ?? null,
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
    } else if (data.action === "updatePost") {
      if (!db.prepare("SELECT 1 FROM channels WHERE id=?").get(data.channelId))
        return res.sendStatus(404);
      if (data.image !== undefined && !validateImageData(data.image)) return res.sendStatus(400);
      const existing = db.prepare("SELECT image FROM posts WHERE id=?").get(data.id) as
        | { image: string | null }
        | undefined;
      if (!existing) return res.sendStatus(404);
      const nextImage = data.removeImage
        ? null
        : data.image !== undefined
          ? data.image
          : existing.image;
      db.prepare(
        "UPDATE posts SET channelId=?,title=?,text=?,image=?,important=?,broadcast=?,editedAt=? WHERE id=?",
      ).run(
        data.channelId,
        data.title,
        data.text,
        nextImage,
        +data.important,
        +data.broadcast,
        Date.now(),
        data.id,
      );
      return res.json({ id: data.id });
    } else if (data.action === "deletePost") {
      if (!db.prepare("SELECT 1 FROM posts WHERE id=?").get(data.id)) return res.sendStatus(404);
      db.exec("BEGIN");
      try {
        db.prepare("DELETE FROM comments WHERE post=?").run(data.id);
        db.prepare("DELETE FROM actions WHERE post=?").run(data.id);
        db.prepare("DELETE FROM queue WHERE post=?").run(data.id);
        db.prepare("DELETE FROM posts WHERE id=?").run(data.id);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return res.json({ id: data.id });
    } else if (data.action === "adminDeleteComment") {
      if (!db.prepare("DELETE FROM comments WHERE id=?").run(data.id).changes)
        return res.sendStatus(404);
      return res.json({ id: data.id });
    }
    res.json({ id });
  });
  app.post("/action", async (req, res) => {
    const data = input.parse(req.body);
    const m = res.locals.member;
    if (data.action === "profile") {
      if (data.avatar !== undefined && !validateImageData(data.avatar)) return res.sendStatus(400);
      const prev = db.prepare("SELECT avatar FROM profiles WHERE member=?").get(m) as
        | { avatar: string | null }
        | undefined;
      const nextAvatar = data.removeAvatar
        ? null
        : data.avatar !== undefined
          ? data.avatar
          : (prev?.avatar ?? null);
      db.prepare(
        `INSERT INTO profiles(member,fullName,identityNumber,unit,roleTitle,phone,bio,avatar)
         VALUES(?,?,?,?,?,?,?,?)
         ON CONFLICT(member) DO UPDATE SET
           fullName=excluded.fullName,
           identityNumber=excluded.identityNumber,
           unit=excluded.unit,
           roleTitle=excluded.roleTitle,
           phone=excluded.phone,
           bio=excluded.bio,
           avatar=excluded.avatar`,
      ).run(
        m,
        data.fullName,
        data.identityNumber,
        data.unit,
        data.roleTitle,
        data.phone,
        data.bio,
        nextAvatar,
      );
      return res.json({ ok: true });
    }
    if (data.action === "comment") {
      if (
        !db
          .prepare(
            "SELECT 1 FROM posts WHERE id=? AND (broadcast OR channelId IN (SELECT channel FROM following WHERE member=?))",
          )
          .get(data.id, m)
      )
        return res.sendStatus(404);
      const cid = randomUUID();
      db.prepare(
        "INSERT INTO comments(id,post,member,body,time,editedAt) VALUES(?,?,?,?,?,NULL)",
      ).run(cid, data.id, m, data.text, Date.now());
      return res.json({ id: cid });
    }
    if (data.action === "updateComment") {
      const existing = db.prepare("SELECT member FROM comments WHERE id=?").get(data.id) as
        | { member: string }
        | undefined;
      if (!existing) return res.sendStatus(404);
      if (existing.member !== m) return res.sendStatus(403);
      db.prepare("UPDATE comments SET body=?,editedAt=? WHERE id=?").run(
        data.text,
        Date.now(),
        data.id,
      );
      return res.json({ id: data.id });
    }
    if (data.action === "deleteComment") {
      const existing = db.prepare("SELECT member FROM comments WHERE id=?").get(data.id) as
        | { member: string }
        | undefined;
      if (!existing) return res.sendStatus(404);
      if (existing.member !== m && !isAdminRequest(req)) return res.sendStatus(403);
      db.prepare("DELETE FROM comments WHERE id=?").run(data.id);
      return res.json({ id: data.id });
    }
    if (data.action === "testPush") {
      if (isNativeAddress(data.value) && !nativeReady) return res.sendStatus(503);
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
      if (data.value && isNativeAddress(data.value) && !nativeReady) return res.sendStatus(503);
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
