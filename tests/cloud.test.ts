import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import handler from "../api/[route].ts";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr === "object");
  return `http://127.0.0.1:${addr.port}`;
}
test("migrasi dan fungsi Central dengan mesin PostgreSQL dan layanan Supabase simulasi", async (t) => {
  const pg = new PGlite();
  t.after(async () => {
    await pg.close();
  });
  const admin = randomUUID(),
    member = randomUUID(),
    guest = randomUUID();
  await pg.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
 is_anonymous boolean default false, deleted_at timestamptz, banned_until timestamptz);
 create schema storage; create table storage.buckets(id text,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
 insert into auth.users(id) values ('${admin}'),('${member}'),('${guest}');
 `);
  const inspect = async () =>
    (await pg.query<Record<string, unknown>>(readFileSync("supabase/inspect.sql", "utf8"))).rows[0];
  assert.equal((await inspect()).schema_exists, false);
  await pg.exec(readFileSync("supabase/migrations/001_central.sql", "utf8"));
  assert.equal(((await inspect()).check_table_access as string[]).length, 7);
  await pg.exec(readFileSync("supabase/migrations/002_hardening.sql", "utf8"));
  await t.test("inventaris, RLS, izin RPC dan batas gambar privat", async () => {
    const report = await inspect();
    assert.deepEqual(report.central_tables, [
      "actions",
      "admins",
      "channels",
      "devices",
      "following",
      "posts",
      "queue",
    ]);
    assert.deepEqual(report.central_functions, [
      "central_claim()",
      "central_feed(uuid,uuid)",
      "central_finish(jsonb)",
      "central_write(uuid,uuid,jsonb)",
    ]);
    assert.deepEqual(report.check_rpc_access, []);
    assert.deepEqual(report.check_table_access, []);
    assert.deepEqual(report.direct_schema_access, []);
    assert.deepEqual(report.review_policies, []);
    assert.deepEqual(report.bucket, {
      public: false,
      bytes: 2097152,
      types: ["image/png", "image/jpeg", "image/webp"],
    });
  });
  await t.test(
    "admin pertama harus cocok dengan identitas terverifikasi dan hanya ditetapkan sekali",
    async () => {
      const assign = readFileSync("supabase/first-admin.sql", "utf8")
        .replace("GANTI-DENGAN-UID", admin)
        .replace("GANTI-DENGAN-EMAIL", "owner@example.org");
      await pg.query("update auth.users set email='owner@example.org' where id=$1", [admin]);
      await assert.rejects(pg.exec(assign), /tidak cocok/);
      await pg.query("update auth.users set email_confirmed_at=now() where id=$1", [admin]);
      await assert.rejects(pg.exec(assign.replace("owner@", "other@")), /tidak cocok/);
      await pg.exec(assign);
      await assert.rejects(pg.exec(assign), /sudah ada/);
    },
  );
  await t.test(
    "anon dan authenticated tidak dapat memanggil RPC atau memberi diri hak admin",
    async () => {
      for (const role of ["anon", "authenticated"]) {
        await pg.exec(`set role ${role}`);
        for (const sql of [
          "select public.central_feed(null,null)",
          "select public.central_write(null,null,null)",
          "select public.central_claim()",
          "select public.central_finish(null)",
          "select * from central.admins",
          `insert into central.admins values ('${member}')`,
        ]) {
          await assert.rejects(pg.query(sql), /permission denied/);
        }
        await pg.exec("reset role");
      }
    },
  );
  await pg.exec("set role service_role");
  // Only the Auth and PostgREST HTTP transports are simulated. The functions run as service_role.
  const bucket = {
    public: false,
    file_size_limit: 2097152,
    allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
  };
  const uploads = new Map<string, Buffer>();
  const upstream = createServer(async (req, res) => {
    const route = req.url;
    res.setHeader("Content-Type", "application/json");
    if (route === "/auth/v1/user") {
      const id = req.headers.authorization?.split(" ")[1];
      if (!id || !new Set<string>([admin, member, guest]).has(id)) res.writeHead(401).end("{}");
      else res.end(JSON.stringify({ id, email_confirmed_at: new Date().toISOString() }));
      return;
    }
    const data = [];
    for await (const chunk of req) data.push(chunk);
    if (route === "/storage/v1/bucket/central-images") {
      res.end(JSON.stringify(bucket));
      return;
    }
    if (route === "/rest/v1/rpc/central_claim") {
      res.end(JSON.stringify((await pg.query("select * from public.central_claim()")).rows));
      return;
    }
    const prefix = "/storage/v1/object/central-images/";
    if (route?.startsWith(prefix)) {
      const path = route.slice(prefix.length);
      uploads.set(path, Buffer.concat(data));
      res.end(JSON.stringify({ Key: path }));
      return;
    }
    const body = JSON.parse(Buffer.concat(data).toString() || "{}");
    if (route === "/storage/v1/object/sign/central-images") {
      res.end(
        JSON.stringify(
          body.paths.map((path: string) => ({
            path,
            signedURL:
              uploads.has(path) && body.expiresIn === 3600
                ? `/object/sign/central-images/${path}?token=test`
                : null,
          })),
        ),
      );
      return;
    }
    try {
      const query =
        route === "/rest/v1/rpc/central_feed"
          ? "select public.central_feed($1,$2) as result"
          : route === "/rest/v1/rpc/central_write"
            ? "select public.central_write($1,$2,$3) as result"
            : "";
      if (!query) throw Error(String(route));
      const args = [body.actor, body.installation_id];
      if (body.payload) args.push(JSON.stringify(body.payload));
      const { rows } = await pg.query<{ result: unknown }>(query, args);
      res.end(JSON.stringify(rows[0].result));
    } catch (error) {
      res.writeHead(400).end(JSON.stringify({ code: (error as { code?: string }).code }));
    }
  });
  process.env.VITE_SUPABASE_URL = await listen(upstream);
  process.env.SUPABASE_SECRET_KEY = randomUUID();
  process.env.CRON_SECRET = randomUUID();
  process.env.FIREBASE_SERVICE_ACCOUNT = "";
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    await handler(
      Object.assign(req, {
        body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined,
      }),
      res,
    );
  });
  const root = await listen(api);
  t.after(() => {
    api.close();
    upstream.close();
  });
  const installation = randomUUID();
  async function call(
    actor: string,
    route: string,
    payload?: unknown,
    status = 200,
    device = installation,
  ) {
    const res = await fetch(`${root}/api/${route}`, {
      method: payload ? "POST" : "GET",
      headers: { Authorization: `Bearer ${actor}`, "X-Installation": device },
      body: JSON.stringify(payload),
    });
    assert.equal(res.status, status, route);
    return res.json();
  }
  await t.test("health menolak bucket publik atau batas Storage yang salah", async () => {
    const health = () => fetch(`${root}/api/health`);
    assert.equal((await health()).status, 200);
    bucket.public = true;
    assert.equal((await health()).status, 503);
    bucket.public = false;
    bucket.file_size_limit++;
    assert.equal((await health()).status, 503);
    bucket.file_size_limit--;
    bucket.allowed_mime_types.push("image/svg+xml");
    assert.equal((await health()).status, 503);
    bucket.allowed_mime_types.pop();
  });
  await t.test(
    "dispatch menerima token cron hanya di POST dan menolak akses tanpa token",
    async () => {
      const endpoint = `${root}/api/dispatch`;
      assert.equal((await fetch(endpoint)).status, 405);
      assert.equal((await fetch(endpoint, { method: "POST" })).status, 401);
      assert.deepEqual(await call(process.env.CRON_SECRET ?? "", "dispatch", {}), { processed: 0 });
    },
  );
  await t.test("CORS native, cache privat dan origin lain", async () => {
    for (const origin of ["capacitor://localhost", "https://localhost"]) {
      const r = await fetch(`${root}/api/action`, { method: "OPTIONS", headers: { origin } });
      assert.equal(r.status, 204);
      assert.equal(r.headers.get("access-control-allow-origin"), origin);
      assert.equal(r.headers.get("vary"), "Origin");
    }
    const r = await fetch(`${root}/api/feed`, { headers: { origin: "https://example.org" } });
    assert.equal(r.status, 401);
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    assert.equal(r.headers.get("cache-control"), "private, no-store");
  });
  const create = { action: "channel", name: "Relawan", description: "Koordinasi" };
  await t.test("token, peran admin, dan jalur cron diperiksa di server", async () => {
    await call(randomUUID(), "feed", undefined, 401);
    await call(member, "admin", { ...create, actor: admin }, 403);
    await call(member, "action", create, 400);
    await call(member, "dispatch", {}, 403);
    await call(member, "action", { action: "device", value: { fid: "a".repeat(22) } }, 503);
    assert.equal(
      (await call(member, "action", { action: "testPush", value: { fid: "a".repeat(22) } }, 503))
        .ok,
      false,
    );
    assert.equal(
      (
        await fetch(`${root}/api/action`, {
          method: "POST",
          body: JSON.stringify({ action: "testPush", value: { fid: "a".repeat(22) } }),
        })
      ).status,
      401,
    );
    await call(
      member,
      "action",
      {
        action: "testPush",
        value: { endpoint: "https://example.org", keys: { auth: "YWJj", p256dh: "ZGVm" } },
      },
      400,
    );
    assert.equal((await call(admin, "feed")).isAdmin, true);
    assert.equal((await call(member, "feed")).isAdmin, false);
  });
  const { id } = await call(admin, "admin", create);
  const post = {
    action: "publish",
    title: "Acara",
    text: "Jadwal baru",
    channelId: id,
    important: true,
    broadcast: false,
    notify: false,
  };
  await t.test("pengikut, aksi pribadi, gambar invalid, dan konfirmasi", async () => {
    await call(member, "admin", post, 403);
    await call(member, "action", { action: "follow", id, value: true });
    await call(admin, "admin", { ...post, image: "data:image/png;base64,YWJj" }, 400);
    const { id: postId } = await call(admin, "admin", post);
    assert.equal((await call(guest, "feed")).posts.length, 0);
    await call(guest, "action", { action: "read", id: postId }, 403);
    for (const [action, value] of [
      ["read", true],
      ["save", true],
      ["react", "🔥"],
    ])
      await call(member, "action", { action, id: postId, value });
    const p = (await call(member, "feed")).posts[0];
    assert.equal(p.saved, true);
    assert.equal(p.seen, true);
    assert.equal(p.counts["🔥"], 1);
    const a = (await call(admin, "feed")).posts[0];
    assert.equal(a.readers, 1);
    assert.equal(a.saved, false);
    await call(admin, "admin", { ...post, broadcast: true });
    assert.equal((await call(guest, "feed")).posts.length, 1);
  });
  await t.test("antrean per perangkat, klaim eksklusif, retry, dan pencabutan", async () => {
    const phone = randomUUID();
    const register = (endpoint: string) => ({
      action: "device",
      value: { endpoint, keys: { auth: "YWJj", p256dh: "ZGVm" } },
    });
    await call(member, "action", register("https://example.org"), 400);
    await call(member, "action", register("https://web.push.apple.com/1"));
    await call(member, "action", register("https://web.push.apple.com/2"), 200, phone);
    await call(guest, "action", register("https://web.push.apple.com/3"));
    const write = async (broadcast: boolean) =>
      pg.query("select public.central_write($1,$2,$3)", [
        admin,
        installation,
        JSON.stringify({ ...post, broadcast, notify: true }),
      ]);
    await write(false);
    const claim = async () =>
      (await pg.query<{ lease: string }>("select * from public.central_claim()")).rows;
    const rows = await claim();
    assert.equal(rows.length, 2);
    assert.equal((await claim()).length, 0);
    await pg.query("select public.central_finish($1)", [
      JSON.stringify([
        { ...rows[0], status: "retry" },
        { ...rows[1], status: "expired" },
      ]),
    ]);
    assert.equal((await claim()).length, 0);
    await pg.exec("reset role; update central.queue set due=now(); set role service_role");
    const retry = await claim();
    assert.equal(retry.length, 1);
    assert.notEqual(rows[0].lease, retry[0].lease);
    await pg.query("select public.central_finish($1)", [
      JSON.stringify([
        { ...rows[0], status: "expired" },
        { ...rows[0], status: "sent" },
      ]),
    ]);
    await pg.exec("reset role");
    assert.equal(
      (await pg.query("select 1 from central.queue where lease=$1", [retry[0].lease])).rows.length,
      1,
    );
    await pg.exec("set role service_role");
    await pg.query("select public.central_finish($1)", [
      JSON.stringify([{ ...retry[0], status: "sent" }]),
    ]);
    await write(true);
    assert.equal((await claim()).length, 2);
    await call(member, "action", { action: "follow", id, value: false });
    assert.equal((await call(member, "feed")).posts.length, 2);
  });
  await t.test(
    "hanya admin dapat mengunggah gambar, tautan privat dibatasi sesuai penerima",
    async () => {
      const bytes = readFileSync("public/icon.png");
      const payload = { ...post, image: `data:image/png;base64,${bytes.toString("base64")}` };
      await call(member, "admin", payload, 403);
      bucket.public = true;
      await call(admin, "admin", payload, 503);
      bucket.public = false;
      assert.equal(uploads.size, 0);
      const { id } = await call(admin, "admin", payload);
      assert.equal(uploads.size, 1);
      const [[path, image]] = uploads;
      assert.deepEqual(image, bytes);
      const find = async (actor: string) =>
        (await call(actor, "feed")).posts.find((p: { id: string }) => p.id === id);
      assert.equal(
        (await find(admin)).image,
        process.env.VITE_SUPABASE_URL +
          "/storage/v1/object/sign/central-images/" +
          path +
          "?token=test",
      );
      assert.equal(await find(guest), undefined);
    },
  );
  await t.test(
    "klaim antrean multi-batch menangani lebih dari 40 perangkat tanpa duplikasi",
    async () => {
      const ids: string[] = [];
      for (let i = 0; i < 45; i++) {
        const devInstall = randomUUID();
        ids.push(devInstall);
        await call(
          member,
          "action",
          {
            action: "device",
            value: {
              endpoint: `https://fcm.googleapis.com/fcm/send/batch-${i}`,
              keys: { auth: "YWJj", p256dh: "ZGVm" },
            },
          },
          200,
          devInstall,
        );
      }
      await pg.query("select public.central_write($1,$2,$3)", [
        admin,
        installation,
        JSON.stringify({ ...post, broadcast: true, notify: true }),
      ]);
      const claim = async () =>
        (
          await pg.query<{ device: string; post: string; lease: string; address: unknown }>(
            "select * from public.central_claim()",
          )
        ).rows;
      const firstBatch = await claim();
      assert.equal(firstBatch.length, 40);
      await pg.query("select public.central_finish($1)", [
        JSON.stringify(firstBatch.map((row) => ({ ...row, status: "sent" }))),
      ]);
      const secondBatch = await claim();
      assert.ok(secondBatch.length >= 5);
      const firstSet = new Set(firstBatch.map((r) => r.device));
      for (const row of secondBatch) assert.equal(firstSet.has(row.device), false);
      await pg.query("select public.central_finish($1)", [
        JSON.stringify(secondBatch.map((row) => ({ ...row, status: "sent" }))),
      ]);
      assert.equal((await claim()).length, 0);
    },
  );
});
