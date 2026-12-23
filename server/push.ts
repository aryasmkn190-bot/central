import type { DatabaseSync } from "node:sqlite";
import { cert, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { z } from "zod";

const provider = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)?push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(
        url.hostname,
      )
    );
  });
export const address = z.union([
  z.object({ fid: z.string().regex(/^[a-zA-Z0-9_-]{22}$/) }),
  z.object({
    endpoint: provider,
    keys: z.object({ auth: z.string().base64url(), p256dh: z.string().base64url() }),
  }),
]);

export function vapid(db: DatabaseSync) {
  const row = db.prepare("SELECT value FROM settings WHERE key='vapid'").get();
  if (row) return JSON.parse(String(row.value)) as ReturnType<typeof generateVAPIDKeys>;
  const keys = generateVAPIDKeys();
  db.prepare("INSERT INTO settings VALUES('vapid',?)").run(JSON.stringify(keys));
  return keys;
}
const keyfile = process.env.CENTRAL_FIREBASE_FILE;
const firebase = keyfile ? getMessaging(initializeApp({ credential: cert(keyfile) })) : null;
export const nativeReady = !!firebase;
type Delivery = {
  address: string;
  post: string;
  title: string;
  text: string;
  important: number;
  member: string;
};
async function deliver(db: DatabaseSync, row: Delivery) {
  const to = address.parse(JSON.parse(row.address));
  const notification = { title: row.title, body: row.text.slice(0, 160) };
  const priority = row.important ? "high" : "normal";
  if ("fid" in to) {
    if (!firebase) throw Error("Firebase belum diatur");
    return firebase.send({
      ...to,
      notification,
      data: { post: row.post },
      android: { priority, notification: { sound: "default" } },
      apns: { payload: { aps: { sound: "default" } } },
    });
  }
  return sendNotification(to, JSON.stringify({ ...notification, post: row.post }), {
    vapidDetails: {
      subject: process.env.CENTRAL_CONTACT || "mailto:admin@example.com",
      ...vapid(db),
    },
    TTL: 86400,
    urgency: priority,
    timeout: 10000,
  });
}
export async function flush(
  db: DatabaseSync,
  send: (db: DatabaseSync, row: Delivery) => Promise<unknown> = deliver,
) {
  const pending = db
    .prepare(
      `SELECT q.post,q.member,d.address,p.title,p.text,p.important FROM queue q JOIN devices d ON d.member=q.member JOIN posts p ON p.id=q.post WHERE attempts<5 AND due<=? LIMIT 20`,
    )
    .all(Date.now()) as Delivery[];
  await Promise.all(
    pending.map(async (row) => {
      try {
        await send(db, row);
        db.prepare("DELETE FROM queue WHERE member=? AND post=?").run(row.member, row.post);
      } catch (error) {
        const e = error as { statusCode?: number; code?: string };
        if (
          e.statusCode === 404 ||
          e.statusCode === 410 ||
          e.code === "messaging/registration-token-not-registered"
        ) {
          db.prepare("DELETE FROM devices WHERE member=? AND address=?").run(
            row.member,
            row.address,
          );
        } else {
          db.prepare(
            "UPDATE queue SET due=?+30000*(1<<attempts),attempts=attempts+1 WHERE member=? AND post=?",
          ).run(Date.now(), row.member, row.post);
          console.warn("Push gagal", e.statusCode ?? e.code ?? "provider");
        }
      }
    }),
  );
}
