import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import test, { type TestContext } from "node:test";
import express from "express";
import { expiredDestination } from "../cloud/address.mjs";
import { api } from "../server/api.ts";
import { hash, openDB } from "../server/database.ts";
import { flush } from "../server/push.ts";
import { type Feed, filteredPosts } from "../src/model.ts";

async function fixture(
  t: TestContext,
  options: { testSender?: (db: ReturnType<typeof openDB>, dest: unknown) => Promise<unknown> } = {},
) {
  const db = openDB(":memory:", false);
  const key = randomBytes(32).toString("hex");
  db.prepare("INSERT INTO settings VALUES('admin',?)").run(hash(key));
  const server = express().use("/api", api(db, options)).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    db.close();
  });
  const addr = server.address();
  assert(addr && typeof addr === "object");
  const { port } = addr;
  function member(admin = false) {
    const token = randomBytes(32).toString("hex");
    return async (path: string, body?: unknown, status = 200) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          ...(admin ? { "X-Admin": key } : {}),
        },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, status);
      if (res.ok) return res.json();
    };
  }
  const admin = member(true),
    a = member(),
    b = member();
  const { id } = await admin("admin", {
    action: "channel",
    name: "Program",
    description: "Kegiatan",
  });
  const publish = {
    action: "publish",
    channelId: id,
    title: "Jadwal",
    text: "Mulai jam 9",
    important: true,
    broadcast: true,
    notify: true,
  };
  return { a, b, admin, db, publish };
}

test("hanya admin dapat menerbitkan, input kosong ditolak", async (t) => {
  const { a, admin, publish } = await fixture(t);
  await a("admin", publish, 403);
  await admin("admin", { ...publish, text: " " }, 400);
  assert.equal((await a("feed")).posts.length, 0);
});
test("pengumuman umum menjangkau nonpengikut, status baca, simpan dan reaksi terpisah", async (t) => {
  const { a, b, admin, publish } = await fixture(t);
  const { id } = await admin("admin", publish);
  for (const [action, value] of [
    ["read", true],
    ["save", true],
    ["react", "❤️"],
  ])
    await a("action", { action, id, value });
  const feed: Feed = await a("feed");
  assert.equal(filteredPosts(feed, "unread", false, "").length, 0);
  assert.equal(filteredPosts(feed, "saved", false, "")[0].id, id);
  const other: Feed = await b("feed");
  assert.equal(filteredPosts(other, "unread", false, "")[0].id, id);
  assert.equal(other.posts[0].readers, 1);
  assert.equal(other.posts[0].saved, false);
  assert.equal(other.posts[0].counts["❤️"], 1);
  assert.equal(other.posts[0].reaction, null);
});
test("penerima push mengikuti cakupan saluran dan pilihan admin", async (t) => {
  const { a, b, admin, db, publish } = await fixture(t);
  for (const [i, client] of [a, b].entries())
    await client("action", {
      action: "device",
      value: {
        endpoint: `https://fcm.googleapis.com/fcm/send/${i}`,
        keys: { auth: "YWJj", p256dh: "ZGVm" },
      },
    });
  await a("action", { action: "follow", id: publish.channelId, value: true });
  const { id } = await admin("admin", { ...publish, broadcast: false });
  assert.equal((await a("feed")).posts[0].id, id);
  assert.equal((await b("feed")).posts.length, 0);
  await b("action", { action: "read", id }, 404);
  const all = await admin("admin", publish);
  await admin("admin", { ...publish, notify: false });
  const sent: string[] = [];
  await flush(db, async (_, row) => sent.push(row.post));
  assert.equal(sent.filter((post) => post === id).length, 1);
  assert.equal(sent.filter((post) => post === all.id).length, 2);
  assert.equal(sent.length, 3);
  assert.equal(db.prepare("SELECT * FROM queue").all().length, 0);
});
test("Web Push mempertahankan kunci, membatasi penyedia, mencoba ulang dan menghapus langganan kedaluwarsa", async (t) => {
  const { a, admin, db, publish } = await fixture(t);
  const { key } = await a("vapid");
  assert.equal(key.length, 87);
  assert.equal(key, (await a("vapid")).key);
  const keys = { auth: "YWJj", p256dh: "ZGVm" };
  await a("action", { action: "device", value: { keys, endpoint: "https://example.org" } }, 400);
  await a("action", {
    action: "device",
    value: { keys, endpoint: "https://web.push.apple.com/test" },
  });
  await admin("admin", publish);
  await flush(db, async () => {
    throw Object.assign(Error(), { statusCode: 503 });
  });
  assert.equal(db.prepare("SELECT attempts FROM queue WHERE due>?").get(Date.now())?.attempts, 1);
  db.exec("UPDATE queue SET due=0");
  await flush(db, async () => {
    throw Object.assign(Error(), { statusCode: 410 });
  });
  assert.equal((await a("feed")).subscribed, false);
  assert.equal(db.prepare("SELECT * FROM queue").all().length, 0);
});

test("token FCM yang dicabut di Firebase dihapus bersama antrean perangkatnya", async (t) => {
  const { db, admin, publish } = await fixture(t);
  db.prepare("INSERT INTO members VALUES(?)").run("phone");
  db.prepare("INSERT INTO devices VALUES(?,?)").run(
    "phone",
    JSON.stringify({ token: `fcm1234:APA91b${"a".repeat(90)}` }),
  );
  await admin("admin", publish);
  assert.equal(db.prepare("SELECT count(*) AS n FROM queue").get()?.n, 1);
  await flush(db, async () => {
    throw Object.assign(Error(), { code: "messaging/registration-token-not-registered" });
  });
  for (const table of ["devices", "queue"])
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n, 0);
});

test("FID yang dicabut di Firebase dihapus bersama antrean perangkatnya", async (t) => {
  const { db, admin, publish } = await fixture(t);
  db.prepare("INSERT INTO members VALUES(?)").run("phone");
  db.prepare("INSERT INTO devices VALUES(?,?)").run(
    "phone",
    JSON.stringify({ fid: "a".repeat(22) }),
  );
  await admin("admin", publish);
  assert.equal(db.prepare("SELECT count(*) AS n FROM queue").get()?.n, 1);
  await flush(db, async () => {
    throw Object.assign(Error(), { code: "messaging/installation-id-not-registered" });
  });
  for (const table of ["devices", "queue"])
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n, 0);
});

test("expiredDestination mengenali invalid-registration-token FCM", () => {
  assert.equal(expiredDestination({ code: "messaging/invalid-registration-token" }), true);
  assert.equal(expiredDestination({ code: "messaging/registration-token-not-registered" }), true);
  assert.equal(expiredDestination({ code: "messaging/installation-id-not-registered" }), true);
  assert.equal(expiredDestination({ statusCode: 410 }), true);
  assert.equal(expiredDestination({ statusCode: 503 }), false);
});

test("testPush memvalidasi autentikasi, alamat, pembatasan laju, dan kedaluwarsa", async (t) => {
  let failWith: unknown = null;
  let calls = 0;
  const { a, b } = await fixture(t, {
    testSender: async () => {
      calls++;
      if (failWith) throw failWith;
    },
  });
  const webSub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/self-test",
    keys: { auth: "YWJj", p256dh: "ZGVm" },
  };
  await a(
    "action",
    { action: "testPush", value: { endpoint: "https://example.org", keys: webSub.keys } },
    400,
  );
  await a("action", { action: "testPush", value: { fid: "a".repeat(22) } }, 503);
  await a(
    "action",
    { action: "testPush", value: { token: `fcm1234:APA91b${"a".repeat(90)}` } },
    503,
  );
  await a("action", { action: "testPush", value: webSub }, 200);
  assert.equal(calls, 1);
  assert.equal((await a("feed")).subscribed, true);
  await a("action", { action: "testPush", value: webSub }, 429);
  failWith = Object.assign(Error(), { statusCode: 410 });
  await b("action", { action: "testPush", value: webSub }, 410);
  assert.equal((await b("feed")).subscribed, false);
});

test("profil, komentar CRUD, dan panel admin CRUD berjalan aman pada server lokal", async (t) => {
  const { a, b, admin, publish } = await fixture(t);
  await a("action", {
    action: "profile",
    fullName: "Rina Putri",
    unit: "XI TKJ",
    roleTitle: "Siswa",
  });
  assert.equal((await a("feed")).me.profile.fullName, "Rina Putri");

  const { id: postId } = await admin("admin", publish);
  const { id: cmId } = await a("action", { action: "comment", id: postId, text: "Terima kasih" });
  await b("action", { action: "updateComment", id: cmId, text: "Bajak" }, 403);
  await b("action", { action: "deleteComment", id: cmId }, 403);
  await a("action", { action: "updateComment", id: cmId, text: "Terima kasih banyak!" });
  const feedA = await a("feed");
  assert.equal(feedA.posts[0].comments[0].text, "Terima kasih banyak!");
  assert.equal(feedA.posts[0].comments[0].edited, true);
  assert.equal(feedA.posts[0].comments[0].authorName, "Rina Putri");

  await a("admin", undefined, 403);
  const overview = await admin("admin");
  assert.equal(overview.stats.posts, 1);
  assert.equal(overview.stats.comments, 1);

  await admin("admin", { action: "adminDeleteComment", id: cmId });
  assert.equal((await a("feed")).posts[0].commentCount, 0);

  await admin("admin", {
    action: "updatePost",
    id: postId,
    channelId: publish.channelId,
    title: "Jadwal Revisi",
    text: "Mulai jam 10",
    important: false,
    broadcast: true,
  });
  assert.equal((await a("feed")).posts[0].title, "Jadwal Revisi");
  await admin("admin", { action: "deletePost", id: postId });
  assert.equal((await a("feed")).posts.length, 0);

  await admin("admin", {
    action: "updateChannel",
    id: publish.channelId,
    name: "Program Baru",
    description: "Kegiatan baru",
  });
  assert.equal((await a("feed")).channels[0].name, "Program Baru");
  await admin("admin", { action: "deleteChannel", id: publish.channelId });
  assert.equal((await a("feed")).channels.length, 0);
});
