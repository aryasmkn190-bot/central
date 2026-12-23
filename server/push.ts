import type { DatabaseSync } from "node:sqlite";
import { cert, initializeApp } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { address, expiredDestination } from "../cloud/address.mjs";

export { address };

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
async function sendPayload(
  db: DatabaseSync,
  dest: unknown,
  post: string,
  title: string,
  body: string,
  important: boolean,
) {
  const to = address.parse(dest);
  const notification = { title, body: body.slice(0, 160) };
  const priority = important ? "high" : "normal";
  const tag = post || "central-test";
  if ("token" in to || "fid" in to) {
    if (!firebase) throw Error("Firebase belum diatur");
    const target = "token" in to ? { token: to.token } : { fid: to.fid };
    return firebase.send({
      ...target,
      notification,
      data: post ? { post, important: important ? "1" : "0" } : { test: "1" },
      android: {
        priority: "high",
        notification: {
          sound: "default",
          channelId: important ? "central-important" : "central-alerts",
          tag,
          icon: "ic_notification",
          color: "#245ff5",
          visibility: "private",
          priority: "high",
          defaultVibrateTimings: true,
        },
      },
      apns: { headers: { "apns-collapse-id": tag }, payload: { aps: { sound: "default" } } },
    });
  }
  return sendNotification(to, JSON.stringify({ ...notification, post: post || undefined }), {
    vapidDetails: {
      subject: process.env.CENTRAL_CONTACT || "mailto:admin@example.com",
      ...vapid(db),
    },
    TTL: 86400,
    urgency: priority,
    timeout: 10000,
  });
}
async function deliver(db: DatabaseSync, row: Delivery) {
  return sendPayload(db, JSON.parse(row.address), row.post, row.title, row.text, !!row.important);
}
export async function sendTest(db: DatabaseSync, dest: unknown) {
  return sendPayload(
    db,
    dest,
    "",
    "Uji Notifikasi Central",
    "Notifikasi push aktif untuk akun Anda di perangkat ini.",
    false,
  );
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
        if (expiredDestination(e)) {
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
