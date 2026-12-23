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
 create schema auth; create table auth.users(id uuid primary key);
 create schema storage; create table storage.buckets(id text,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
 insert into auth.users values ('${admin}'),('${member}'),('${guest}');
 `);
  await pg.exec(readFileSync("supabase/migrations/001_central.sql", "utf8"));
  await pg.query("insert into central.admins values ($1)", [admin]);
  await t.test("pengguna tidak bisa memanggil RPC atau membaca tabel langsung", async () => {
    await pg.exec("set role authenticated");
    await assert.rejects(pg.query("select public.central_claim()"), /permission denied/);
    await assert.rejects(pg.query("select * from central.admins"), /permission denied/);
    await pg.exec("reset role; set role service_role");
  });
  // Only the Auth and PostgREST HTTP transports are simulated. The functions run as service_role.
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
    const body = JSON.parse(Buffer.concat(data).toString() || "{}");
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
  const create = { action: "channel", name: "Relawan", description: "Koordinasi" };
  await t.test("token, peran admin, dan jalur cron diperiksa di server", async () => {
    await call(randomUUID(), "feed", undefined, 401);
    await call(member, "admin", { ...create, actor: admin }, 403);
    await call(member, "action", create, 400);
    await call(member, "dispatch", {}, 403);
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
      JSON.stringify([{ ...retry[0], status: "sent" }]),
    ]);
    await write(true);
    assert.equal((await claim()).length, 2);
    await call(member, "action", { action: "follow", id, value: false });
    assert.equal((await call(member, "feed")).posts.length, 2);
  });
});
