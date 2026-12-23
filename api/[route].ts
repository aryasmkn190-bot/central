import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { waitUntil } from "@vercel/functions";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { sendNotification } from "web-push";
import { z } from "zod";
import { address, expiredDestination } from "../cloud/address.mjs";
import type { Feed } from "../src/model.js";

const id = z.uuid();
const title = z.string().trim().min(1).max(80);
const admin = z.discriminatedUnion("action", [
  z.object({ action: z.literal("channel"), name: title.max(38), description: title }),
  z.object({
    action: z.literal("publish"),
    channelId: id,
    title,
    text: z.string().trim().min(1).max(3000),
    important: z.boolean(),
    broadcast: z.boolean(),
    notify: z.boolean(),
    image: z.string().max(2800000).optional(),
  }),
]);
const member = z.discriminatedUnion("action", [
  z.object({ action: z.literal("follow"), id, value: z.boolean() }),
  z.object({ action: z.literal("save"), id, value: z.boolean() }),
  z.object({ action: z.literal("read"), id }),
  z.object({
    action: z.literal("react"),
    id,
    value: z.enum(["❤️", "🔥", "😍", "👍", "👏", "🎉", "😂", "😮", "😢"]).nullable(),
  }),
  z.object({ action: z.literal("device"), value: address.nullable() }),
  z.object({ action: z.literal("testPush"), value: address }),
]);
const testCooldown = new Map<string, number>();
const TEST_COOLDOWN_MS = 15000;
function checkTestCooldown(key: string) {
  const now = Date.now();
  for (const [k, expiresAt] of testCooldown) {
    if (expiresAt <= now) testCooldown.delete(k);
  }
  const expiresAt = testCooldown.get(key) ?? 0;
  if (expiresAt > now) throw new Failure(429);
}
class Failure extends Error {
  status: number;
  constructor(status: number) {
    super();
    this.status = status;
  }
}
const env = process.env;
async function rpc(db: SupabaseClient, name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await db.rpc(`central_${name}`, args);
  if (error) {
    console.error("Supabase RPC", name, error.code);
    throw new Failure(
      ({ 42501: 403, 23505: 409, 23503: 404 } as Record<string, number>)[error.code] ?? 500,
    );
  }
  return data;
}
type Job = {
  device: string;
  post: string;
  lease: string;
  address: unknown;
  title: string;
  body: string;
  important: boolean;
};
async function send(job: Job) {
  const to = address.parse(job.address);
  const notification = { title: job.title, body: job.body };
  const priority = job.important ? "high" : "normal";
  const tag = job.post || "central-test";
  if ("fid" in to) {
    const app =
      getApps()[0] ??
      initializeApp({ credential: cert(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT ?? "{}")) });
    await getMessaging(app).send({
      ...to,
      notification,
      data: job.post ? { post: job.post, important: job.important ? "1" : "0" } : { test: "1" },
      android: {
        priority,
        notification: {
          sound: "default",
          channelId: job.important ? "central-important" : "central",
          tag,
          icon: "ic_notification",
          color: "#245ff5",
          visibility: "private",
        },
      },
      apns: { headers: { "apns-collapse-id": tag }, payload: { aps: { sound: "default" } } },
    });
  } else {
    await sendNotification(to, JSON.stringify({ ...notification, post: job.post || undefined }), {
      vapidDetails: {
        subject: env.CENTRAL_CONTACT ?? "",
        publicKey: env.VAPID_PUBLIC_KEY ?? "",
        privateKey: env.VAPID_PRIVATE_KEY ?? "",
      },
      TTL: 86400,
      urgency: priority,
      timeout: 10000,
    });
  }
}
async function dispatch(db: SupabaseClient) {
  const jobs: Job[] = await rpc(db, "claim");
  if (!jobs.length) return 0;
  const results = await Promise.all(
    jobs.map(async (job) => {
      const { device, post, lease, address } = job;
      let status = "sent";
      try {
        await send(job);
      } catch (err) {
        const e = err as { statusCode?: number; code?: string };
        status = expiredDestination(e) ? "expired" : "retry";
        console.warn("Central push", status, e.statusCode ?? e.code ?? "provider");
      }
      return { device, post, lease, address, status };
    }),
  );
  await rpc(db, "finish", { results });
  return jobs.length;
}
async function drainQueue(db: SupabaseClient) {
  let total = 0;
  for (let i = 0; i < 5; i++) {
    const count = await dispatch(db);
    total += count;
    if (count < 40) break;
  }
  return total;
}
async function checkBucket(db: SupabaseClient) {
  const { data: bucket, error } = await db.storage.getBucket("central-images");
  const types = bucket?.allowed_mime_types;
  if (
    error ||
    bucket?.public !== false ||
    bucket.file_size_limit !== 2097152 ||
    types?.length !== 3 ||
    !["image/png", "image/jpeg", "image/webp"].every((type) => types.includes(type))
  )
    throw new Failure(503);
}
async function upload(db: SupabaseClient, image: string) {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(image);
  if (!match) throw new Failure(400);
  const bytes = Buffer.from(match[2], "base64");
  const type = match[1];
  const signature = bytes.subarray(0, 12).toString("hex");
  if (
    bytes.length > 2097152 ||
    !(
      { png: /^89504e470d0a1a0a/, jpeg: /^ffd8ff/, webp: /^52494646.{8}57454250/ } as Record<
        string,
        RegExp
      >
    )[type].test(signature)
  )
    throw new Failure(400);
  await checkBucket(db);
  const path = `${randomUUID()}.${type}`;
  const { error } = await db.storage
    .from("central-images")
    .upload(path, bytes, { contentType: `image/${type}` });
  if (error) throw new Failure(502);
  return path;
}
type Req = IncomingMessage & { body?: unknown };
export default async function central(req: Req, res: ServerResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Origin");
  const origin = req.headers.origin;
  if (origin && ["https://localhost", "capacitor://localhost"].includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST,GET,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Installation");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
  }
  function json(status: number, data: unknown) {
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data));
  }
  try {
    const url = new URL(req.url ?? "/", "https://central.invalid");
    const part = url.pathname.split("/").filter(Boolean).pop();
    const route =
      (part === "[route]" || part === "%5Broute%5D" ? url.searchParams.get("route") : part) ?? "";
    const method = ["feed", "health", "vapid"].includes(route) ? "GET" : "POST";
    if (req.method !== method) throw new Failure(405);
    if (!env.VITE_SUPABASE_URL || !env.SUPABASE_SECRET_KEY) throw new Failure(503);
    const db = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    if (route === "health") {
      await checkBucket(db);
      return json(200, { ok: true, nativeConfigured: !!env.FIREBASE_SERVICE_ACCOUNT });
    }
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new Failure(401);
    if (route === "dispatch") {
      if (!env.CRON_SECRET || token !== env.CRON_SECRET) throw new Failure(403);
      return json(200, { processed: await drainQueue(db) });
    }
    const {
      data: { user },
      error,
    } = await db.auth.getUser(token);
    if (error || !user || user.is_anonymous || !user.email_confirmed_at) throw new Failure(401);
    const identity = { actor: user.id, installation_id: id.parse(req.headers["x-installation"]) };
    if (route === "vapid") return json(200, { key: env.VAPID_PUBLIC_KEY });
    if (route === "feed") {
      const feed: Feed = await rpc(db, "feed", identity);
      const images = feed.posts.flatMap((p) => (p.image ? [p.image] : []));
      if (images.length) {
        const { data, error } = await db.storage
          .from("central-images")
          .createSignedUrls(images, 3600);
        if (error) throw new Failure(502);
        const urls = new Map(data.map((row) => [row.path, row.signedUrl]));
        for (const post of feed.posts) if (post.image) post.image = urls.get(post.image) ?? null;
      }
      return json(200, { ...feed, nativeReady: !!env.FIREBASE_SERVICE_ACCOUNT });
    }
    if (route !== "admin" && route !== "action") throw new Failure(404);
    const payload = route === "admin" ? admin.parse(req.body) : member.parse(req.body);
    if (payload.action === "testPush") {
      if ("fid" in payload.value && !env.FIREBASE_SERVICE_ACCOUNT) throw new Failure(503);
      const cooldownKey = `${identity.actor}:${identity.installation_id}`;
      checkTestCooldown(cooldownKey);
      await rpc(db, "write", { ...identity, payload: { action: "device", value: payload.value } });
      testCooldown.set(cooldownKey, Date.now() + TEST_COOLDOWN_MS);
      try {
        await send({
          device: "",
          post: "",
          lease: "",
          address: payload.value,
          title: "Uji Notifikasi Central",
          body: "Notifikasi push aktif untuk akun Anda di perangkat ini.",
          important: false,
        });
      } catch (err) {
        const e = err as { statusCode?: number; code?: string };
        if (expiredDestination(e)) {
          await rpc(db, "write", { ...identity, payload: { action: "device", value: null } });
          throw new Failure(410);
        }
        console.warn("Central test push", e.statusCode ?? e.code ?? "provider");
        throw new Failure(502);
      }
      return json(200, { ok: true });
    }
    if (
      payload.action === "device" &&
      payload.value &&
      "fid" in payload.value &&
      !env.FIREBASE_SERVICE_ACCOUNT
    )
      throw new Failure(503);
    if (payload.action === "publish" && payload.image !== undefined) {
      await rpc(db, "write", { ...identity, payload: { action: "checkAdmin" } });
      payload.image = await upload(db, payload.image);
    }
    const result = await rpc(db, "write", { ...identity, payload });
    if (payload.action === "publish" && payload.notify)
      waitUntil(drainQueue(db).catch(() => console.error("Central dispatch failed")));
    return json(200, { id: result });
  } catch (error) {
    const status =
      error instanceof Failure ? error.status : error instanceof z.ZodError ? 400 : 500;
    json(status, { ok: false });
  }
}
