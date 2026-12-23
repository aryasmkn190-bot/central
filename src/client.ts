import { Capacitor } from "@capacitor/core";
export const native = Capacitor.isNativePlatform();
const origin = import.meta.env.VITE_API_ORIGIN || "";
function memberId() {
  const previous = localStorage.getItem("central.id");
  if (previous) return previous;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  localStorage.setItem("central.id", id);
  return id;
}
const id = memberId();
export async function request(path: string, body?: unknown, key?: string) {
  const res = await fetch(`${origin}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${id}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(key ? { "X-Admin": key } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw Error(
      (
        {
          400: "Periksa isian Anda.",
          403: "Kunci admin tidak valid.",
          409: "Nama saluran sudah ada.",
          503: "Firebase belum diatur oleh admin.",
        } as Record<number, string>
      )[res.status] ?? "Permintaan gagal. Coba lagi.",
    );
  return res.json();
}
export function shareUrl(id: string) {
  return `${native ? origin : location.origin}/#post/${id}`;
}
const device = (value: unknown) => request("action", { action: "device", value });
const messaging = async () => (await import("@capacitor-firebase/messaging")).FirebaseMessaging;
export async function initializePush(refresh: () => void) {
  if (!native) return;
  const plugin = await messaging();
  await plugin.addListener("registered", ({ installationId }) => {
    if (localStorage.getItem("push"))
      device({ fid: installationId })
        .then(refresh)
        .catch(() => localStorage.removeItem("push"));
  });
  await plugin.addListener("notificationActionPerformed", ({ notification }) => {
    const data = notification.data as { post?: string };
    if (data?.post) location.hash = `post/${data.post}`;
    refresh();
  });
  await plugin.addListener("notificationReceived", () => refresh());
  if (localStorage.getItem("push")) await plugin.register();
}
export async function togglePush(enable: boolean, ready: boolean) {
  if (native) {
    if (!ready && enable) throw Error("Firebase belum diatur oleh admin.");
    const plugin = await messaging();
    if (!enable) {
      localStorage.removeItem("push");
      await device(null);
      await plugin.unregister();
      return;
    }
    if ((await plugin.requestPermissions()).receive !== "granted")
      throw Error("Izinkan notifikasi di pengaturan perangkat.");
    localStorage.setItem("push", "1");
    await plugin.register();
    return;
  }
  if (!enable) {
    await device(null);
    const registration = await navigator.serviceWorker?.getRegistration();
    await (await registration?.pushManager.getSubscription())?.unsubscribe();
    return;
  }
  if (
    !window.isSecureContext ||
    !("PushManager" in window) ||
    !("Notification" in window) ||
    !navigator.serviceWorker
  )
    throw Error(
      "Push perlu HTTPS dan peramban yang mendukungnya. Di iPhone, buka Central dari Layar Utama.",
    );
  if ((await Notification.requestPermission()) !== "granted")
    throw Error("Izinkan notifikasi untuk Central di pengaturan peramban.");
  await navigator.serviceWorker.register("/push.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  const { key } = await request("vapid");
  const sub = await pushManager.subscribe({ applicationServerKey: key, userVisibleOnly: true });
  await device(sub.toJSON());
}
