import { Capacitor } from "@capacitor/core";
import { auth } from "./auth";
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
const id = auth ? "" : memberId();
const installation =
  localStorage.getItem("central.installation") || (auth ? crypto.randomUUID() : "");
if (auth) localStorage.setItem("central.installation", installation);
export async function request(path: string, body?: unknown, key?: string) {
  const token = auth ? (await auth.getSession()).data.session?.access_token : id;
  if (!token) throw Error("Silakan masuk kembali.");
  const res = await fetch(`${origin}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(auth ? { "X-Installation": installation } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(key && !auth ? { "X-Admin": key } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw Error(
      (
        {
          400: "Periksa isian Anda.",
          403: auth ? "Akses ditolak. Periksa peran akun." : "Kunci admin tidak valid.",
          409: "Nama saluran sudah ada.",
          503: "Layanan belum siap. Hubungi admin jika masalah berlanjut.",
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
async function registerNative(plugin: Awaited<ReturnType<typeof messaging>>) {
  if (Capacitor.getPlatform() === "android") {
    await plugin.createChannel({ id: "central", name: "Pengumuman", importance: 3 });
    await plugin.createChannel({
      id: "central-important",
      name: "Pengumuman penting",
      importance: 4,
    });
  }
  await plugin.register();
}
export async function initializePush(refresh: () => void) {
  if (!native) return;
  const plugin = await messaging();
  const registration = await plugin.addListener("registered", ({ installationId }) => {
    if (localStorage.getItem("push"))
      device({ fid: installationId })
        .then(refresh)
        .catch(() => localStorage.removeItem("push"));
  });
  const action = await plugin.addListener("notificationActionPerformed", ({ notification }) => {
    const data = notification.data as { post?: string };
    if (data?.post) location.hash = `post/${data.post}`;
    refresh();
  });
  const received = await plugin.addListener("notificationReceived", () => refresh());
  const cleanup = () => Promise.all([registration.remove(), action.remove(), received.remove()]);
  try {
    if (localStorage.getItem("push")) await registerNative(plugin);
    return cleanup;
  } catch (error) {
    await cleanup();
    throw error;
  }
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
    try {
      await registerNative(plugin);
    } catch (error) {
      localStorage.removeItem("push");
      throw error;
    }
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
