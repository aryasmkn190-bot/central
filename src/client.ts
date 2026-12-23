import { Capacitor, type PluginListenerHandle, registerPlugin } from "@capacitor/core";
import { auth } from "./auth";
import { clearCachedFeed } from "./optimistic";

type NativeStatus = {
  firebaseConfigured: boolean;
  notificationsEnabled: boolean;
  channelBlocked?: boolean;
  sdkInt: number;
};

type CentralNativePlugin = {
  getStatus(): Promise<NativeStatus>;
  getInstallationId(): Promise<{ installationId: string | null }>;
  consumeLaunchPost(): Promise<{ post: string | null }>;
  openNotificationSettings(): Promise<void>;
  openAppSettings(): Promise<void>;
  haptic(options?: { style?: "light" | "medium" | "success" | "selection" }): Promise<void>;
  showForegroundNotification(options: {
    post?: string;
    title: string;
    body: string;
    important?: boolean;
  }): Promise<void>;
  exitApp(): Promise<void>;
  addListener(eventName: "backButton", listenerFunc: () => void): Promise<PluginListenerHandle>;
  addListener(
    eventName: "postOpened",
    listenerFunc: (event: { post?: string }) => void,
  ): Promise<PluginListenerHandle>;
};

const CentralNative = registerPlugin<CentralNativePlugin>("CentralNative");

export const native = Capacitor.isNativePlatform();
export const isAndroidNative = native && Capacitor.getPlatform() === "android";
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
const PUSH_FLAG_KEY = "push";
const PUSH_OPTOUT_KEY = "central.push.optout";
const PUSH_OWNER_KEY = "central.push.owner";
const INSTALLATION_KEY = "central.installation";

let activeAddress: unknown = null;
let logoutInProgress = false;
let explicitRegistrationInProgress = false;
let autoRegistrationPromise: Promise<boolean> | null = null;
const recentForeground = new Map<string, number>();

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const handle = window.setTimeout(() => reject(Error(message)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(handle);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(handle);
        reject(error);
      },
    );
  });
}

function getInstallation() {
  if (!auth) return "";
  const existing = localStorage.getItem(INSTALLATION_KEY);
  if (existing) return existing;
  const fresh = crypto.randomUUID();
  localStorage.setItem(INSTALLATION_KEY, fresh);
  return fresh;
}

function rotateInstallation() {
  if (!auth) return;
  localStorage.setItem(INSTALLATION_KEY, crypto.randomUUID());
}

export function extractPostId(raw: unknown) {
  if (typeof raw !== "string") return null;
  const value = raw.trim().replace(/^#?post\//, "");
  return value ? value : null;
}

export async function request(path: string, body?: unknown, key?: string) {
  const token = auth ? (await auth.getSession()).data.session?.access_token : id;
  if (!token) throw Error("Silakan masuk kembali.");
  let res: Response;
  try {
    res = await fetch(`${origin}/api/${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(auth ? { "X-Installation": getInstallation() } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(key && !auth ? { "X-Admin": key } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw Error("Tidak dapat terhubung ke server. Periksa koneksi internet Anda.");
  }
  if (!res.ok)
    throw Error(
      (
        {
          400: "Periksa isian Anda.",
          403: auth ? "Akses ditolak. Periksa peran akun." : "Kunci admin tidak valid.",
          404: "Data tidak ditemukan.",
          409: "Nama saluran sudah ada.",
          410: "Registrasi perangkat kedaluwarsa. Aktifkan ulang notifikasi.",
          429: "Tunggu sebentar sebelum mengirim uji notifikasi lagi.",
          502: "Server belum berhasil mengirim ke Firebase. Coba lagi sebentar.",
          503: "Layanan belum siap. Hubungi admin jika masalah berlanjut.",
        } as Record<number, string>
      )[res.status] ?? "Permintaan gagal. Coba lagi.",
    );
  return res.json();
}

export function shareUrl(postId: string) {
  return `${native ? origin : location.origin}/#post/${postId}`;
}

const device = (value: unknown) => request("action", { action: "device", value });
type MessagingPlugin = typeof import("@capacitor-firebase/messaging").FirebaseMessaging;
let messagingModule: { plugin: MessagingPlugin } | null = null;
// Wrap the Capacitor plugin Proxy in a plain object before returning from an async
// function; otherwise JS Promise resolution accesses Proxy.then and hangs on Android
// with: Error: "FirebaseMessaging.then()" is not implemented on android.
async function loadMessaging(): Promise<{ plugin: MessagingPlugin }> {
  if (!messagingModule) {
    const mod = await import("@capacitor-firebase/messaging");
    messagingModule = { plugin: mod.FirebaseMessaging };
  }
  return messagingModule;
}

async function ensureChannels(plugin: MessagingPlugin) {
  if (Capacitor.getPlatform() === "android") {
    await plugin
      .createChannel({
        id: "central-alerts",
        name: "Pengumuman Central",
        description: "Notifikasi pengumuman baru dan pembaruan saluran",
        importance: 4,
        visibility: 0,
        vibration: true,
        lights: true,
        lightColor: "#245ff5",
      })
      .catch(() => {});
    await plugin
      .createChannel({
        id: "central",
        name: "Pengumuman",
        description: "Pengumuman umum dan saluran yang diikuti",
        importance: 4,
        visibility: 0,
        vibration: true,
      })
      .catch(() => {});
    await plugin
      .createChannel({
        id: "central-important",
        name: "Pengumuman penting",
        description: "Pengumuman prioritas tinggi",
        importance: 4,
        visibility: 0,
        vibration: true,
        lights: true,
        lightColor: "#245ff5",
      })
      .catch(() => {});
  }
}

type NativePushAddress = { token: string } | { fid: string };

function isExpectedNativeAddress(value: unknown): value is NativePushAddress {
  if (!value || typeof value !== "object") return false;
  if (isAndroidNative) {
    return "token" in value && typeof (value as { token?: unknown }).token === "string";
  }
  return "fid" in value && typeof (value as { fid?: unknown }).fid === "string";
}

async function unregisterNative(plugin: MessagingPlugin) {
  if (isAndroidNative) {
    await plugin.deleteToken().catch(() => {});
  } else {
    await plugin.unregister().catch(() => {});
  }
}

async function obtainNativeAddress(plugin: MessagingPlugin): Promise<NativePushAddress> {
  await ensureChannels(plugin);
  if (isAndroidNative) {
    const result = await withTimeout(
      plugin.getToken(),
      15000,
      "Registrasi Firebase terlalu lama. Pastikan Google Play Services dan koneksi internet aktif.",
    );
    const token = result.token?.trim();
    if (!token || token.length < 64) {
      throw Error(
        "Perangkat belum menerima token notifikasi dari Firebase. Pastikan Google Play Services aktif lalu coba lagi.",
      );
    }
    const addr: NativePushAddress = { token };
    activeAddress = addr;
    return addr;
  }

  let resolvedFid: string | null = null;
  let resolveFid!: (fid: string) => void;
  const fidPromise = new Promise<string>((resolve) => {
    resolveFid = resolve;
  });

  const handle = await plugin.addListener("registered", ({ installationId }) => {
    if (installationId) {
      resolvedFid = installationId;
      activeAddress = { fid: installationId };
      resolveFid(installationId);
    }
  });

  try {
    await withTimeout(
      plugin.register(),
      15000,
      "Registrasi Firebase terlalu lama. Periksa koneksi internet Anda.",
    );
    if (resolvedFid) return { fid: resolvedFid };
    const cachedFid =
      activeAddress && typeof activeAddress === "object" && "fid" in activeAddress
        ? String((activeAddress as { fid: string }).fid)
        : null;
    try {
      const fid = await withTimeout(
        fidPromise,
        8000,
        "Perangkat belum menerima ID notifikasi dari Firebase. Pastikan koneksi internet aktif.",
      );
      return { fid };
    } catch (error) {
      if (cachedFid) return { fid: cachedFid };
      throw error;
    }
  } finally {
    await handle.remove().catch(() => {});
  }
}

function shouldHandleForeground(key: string) {
  const now = Date.now();
  for (const [k, expiresAt] of recentForeground) {
    if (expiresAt <= now) recentForeground.delete(k);
  }
  if ((recentForeground.get(key) ?? 0) > now) return false;
  recentForeground.set(key, now + 5000);
  return true;
}

export async function consumePendingLaunchPost() {
  if (!isAndroidNative) return null;
  try {
    const { post } = await CentralNative.consumeLaunchPost();
    return extractPostId(post);
  } catch {
    return null;
  }
}

export async function ensurePushAccountOwner(owner: string | null) {
  if (!auth) return;
  const savedOwner = localStorage.getItem(PUSH_OWNER_KEY);
  const pushEnabled = localStorage.getItem(PUSH_FLAG_KEY) === "1";
  const accountMismatch =
    (owner === "" && (pushEnabled || !!savedOwner)) ||
    (!!owner && !!savedOwner && savedOwner !== owner);
  if (!accountMismatch) return;

  localStorage.removeItem(PUSH_FLAG_KEY);
  localStorage.removeItem(PUSH_OPTOUT_KEY);
  localStorage.removeItem(PUSH_OWNER_KEY);
  clearCachedFeed();
  activeAddress = null;
  rotateInstallation();

  if (native) {
    try {
      const { plugin } = await loadMessaging();
      await unregisterNative(plugin);
      await plugin.removeAllDeliveredNotifications().catch(() => {});
    } catch {
      // Ignore cleanup errors when native Firebase is not configured.
    }
  }
}

export async function disablePushOnLogout(subscribed: boolean) {
  logoutInProgress = true;
  try {
    const hadPush = subscribed || localStorage.getItem(PUSH_FLAG_KEY) === "1";
    localStorage.removeItem(PUSH_FLAG_KEY);
    localStorage.removeItem(PUSH_OPTOUT_KEY);
    localStorage.removeItem(PUSH_OWNER_KEY);
    clearCachedFeed();
    activeAddress = null;

    if (hadPush) {
      await device(null).catch(() => {});
    }
    if (native) {
      try {
        const { plugin } = await loadMessaging();
        if (hadPush) await unregisterNative(plugin);
        await plugin.removeAllDeliveredNotifications().catch(() => {});
      } catch {
        // Ignore when google-services.json is absent.
      }
    } else if (hadPush) {
      const registration = await navigator.serviceWorker?.getRegistration();
      await (await registration?.pushManager.getSubscription())?.unsubscribe();
    }
    rotateInstallation();
  } finally {
    logoutInProgress = false;
  }
}

export type PushInitOptions = {
  refresh: () => void;
  onOpenPost?: (postId: string) => void;
  onForegroundNotice?: (title: string, postId?: string) => void;
};

export async function initializePush(options: PushInitOptions | (() => void)) {
  if (!native) return;
  const { refresh, onOpenPost, onForegroundNotice } =
    typeof options === "function" ? { refresh: options } : options;
  const { plugin } = await loadMessaging();

  const openPost = (raw: unknown) => {
    const postId = extractPostId(raw);
    if (postId) {
      if (onOpenPost) onOpenPost(postId);
      else location.hash = `post/${postId}`;
    }
    refresh();
  };

  const tokenHandle = await plugin.addListener("tokenReceived", ({ token }) => {
    const normalized = token?.trim();
    if (!normalized) return;
    activeAddress = { token: normalized };
    if (
      isAndroidNative &&
      localStorage.getItem(PUSH_FLAG_KEY) === "1" &&
      !logoutInProgress &&
      !explicitRegistrationInProgress
    ) {
      device({ token: normalized })
        .then(refresh)
        .catch(() => {});
    }
  });

  const registration = await plugin.addListener("registered", ({ installationId }) => {
    if (isAndroidNative || !installationId) return;
    activeAddress = { fid: installationId };
    if (
      localStorage.getItem(PUSH_FLAG_KEY) === "1" &&
      !logoutInProgress &&
      !explicitRegistrationInProgress
    ) {
      device({ fid: installationId })
        .then(refresh)
        .catch(() => {});
    }
  });

  const unregistered = await plugin.addListener("unregistered", () => {
    activeAddress = null;
    if (!logoutInProgress && !explicitRegistrationInProgress) refresh();
  });

  const action = await plugin.addListener("notificationActionPerformed", ({ notification }) => {
    const data = notification.data as { post?: string } | undefined;
    openPost(data?.post);
  });

  const received = await plugin.addListener("notificationReceived", ({ notification }) => {
    const data = notification.data as { post?: string; important?: string } | undefined;
    const postId = extractPostId(data?.post);
    const dedupeKey = postId || notification.id || notification.title || "notice";
    if (!shouldHandleForeground(dedupeKey)) return;

    refresh();
    const title = notification.title || "Pengumuman baru";
    const body = notification.body || "Buka Central untuk membaca informasi terbaru.";

    if (isAndroidNative) {
      void CentralNative.showForegroundNotification({
        post: postId ?? undefined,
        title,
        body,
        important: data?.important === "1",
      }).catch(() => {});
    }
    onForegroundNotice?.(title, postId ?? undefined);
  });

  const launchHandle = isAndroidNative
    ? await CentralNative.addListener("postOpened", ({ post }) => openPost(post)).catch(() => null)
    : null;

  const cleanup = () =>
    Promise.all([
      tokenHandle.remove(),
      registration.remove(),
      unregistered.remove(),
      action.remove(),
      received.remove(),
      launchHandle?.remove(),
    ]);

  try {
    await ensureChannels(plugin);
    if (isAndroidNative) {
      const pending = await consumePendingLaunchPost();
      if (pending) openPost(pending);
    }
    if (localStorage.getItem(PUSH_FLAG_KEY) === "1") {
      if (isAndroidNative) {
        const status = await CentralNative.getStatus().catch(() => null);
        if (status && (!status.firebaseConfigured || !status.notificationsEnabled)) return cleanup;
        const addr = await obtainNativeAddress(plugin).catch(() => null);
        if (addr && !logoutInProgress && !explicitRegistrationInProgress) {
          await device(addr)
            .then(refresh)
            .catch(() => {});
        }
      } else {
        await withTimeout(
          plugin.register(),
          15000,
          "Registrasi Firebase terlalu lama. Periksa koneksi internet Anda.",
        ).catch(() => {});
      }
    }
    return cleanup;
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export async function ensureNativePushRegistered(ready: boolean, owner?: string | null) {
  if (!native || !ready || logoutInProgress || explicitRegistrationInProgress) return false;
  if (localStorage.getItem(PUSH_OPTOUT_KEY) === "1") return false;
  if (autoRegistrationPromise) return autoRegistrationPromise;
  autoRegistrationPromise = (async () => {
    try {
      const { plugin } = await loadMessaging();
      if (isAndroidNative) {
        const status = await CentralNative.getStatus().catch(() => null);
        if (!status?.firebaseConfigured || !status.notificationsEnabled) return false;
      }
      const perm = await plugin.checkPermissions().catch(() => ({ receive: "prompt" as const }));
      if (perm.receive !== "granted") return false;
      const availability = await plugin.isAvailable().catch(() => ({ isAvailable: false }));
      if (!availability.isAvailable) return false;

      explicitRegistrationInProgress = true;
      try {
        const addr = await obtainNativeAddress(plugin);
        await device(addr);
        activeAddress = addr;
        localStorage.setItem(PUSH_FLAG_KEY, "1");
        localStorage.removeItem(PUSH_OPTOUT_KEY);
        if (owner) localStorage.setItem(PUSH_OWNER_KEY, owner);
        return true;
      } finally {
        explicitRegistrationInProgress = false;
      }
    } catch {
      return false;
    } finally {
      autoRegistrationPromise = null;
    }
  })();
  return autoRegistrationPromise;
}

export async function togglePush(
  enable: boolean,
  ready: boolean,
  owner?: string | null,
  onStep?: (label: string) => void,
) {
  if (native) {
    const { plugin } = await loadMessaging();
    if (!enable) {
      onStep?.("Menonaktifkan…");
      localStorage.removeItem(PUSH_FLAG_KEY);
      localStorage.setItem(PUSH_OPTOUT_KEY, "1");
      localStorage.removeItem(PUSH_OWNER_KEY);
      activeAddress = null;
      await device(null);
      await unregisterNative(plugin);
      await plugin.removeAllDeliveredNotifications().catch(() => {});
      return;
    }

    onStep?.("Memeriksa perangkat…");
    if (isAndroidNative) {
      const status = await withTimeout(
        CentralNative.getStatus(),
        8000,
        "Gagal memeriksa status notifikasi Android.",
      ).catch(() => null);
      if (status && !status.firebaseConfigured) {
        throw Error(
          "Konfigurasi Firebase (google-services.json) belum disertakan pada build APK ini.",
        );
      }
    }
    const availability = await withTimeout(
      plugin.isAvailable(),
      8000,
      "Gagal memeriksa Google Play Services.",
    ).catch(() => ({ isAvailable: false }));
    if (!availability.isAvailable) {
      throw Error(
        "Google Play Services diperlukan untuk menerima notifikasi push di perangkat ini.",
      );
    }
    if (!ready) throw Error("Layanan Firebase belum diaktifkan di server.");

    onStep?.("Meminta izin…");
    const perm = await plugin.requestPermissions();
    if (perm.receive !== "granted") {
      throw Error(
        "Izin notifikasi belum diberikan. Tekan 'Pengaturan notifikasi Android' di bawah untuk mengizinkan.",
      );
    }
    if (isAndroidNative) {
      const afterPerm = await CentralNative.getStatus().catch(() => null);
      if (afterPerm && !afterPerm.notificationsEnabled) {
        throw Error(
          "Notifikasi dinonaktifkan di sistem Android. Tekan 'Pengaturan notifikasi Android' di bawah untuk mengaktifkannya.",
        );
      }
    }

    explicitRegistrationInProgress = true;
    try {
      onStep?.("Mendaftarkan perangkat…");
      const addr = await obtainNativeAddress(plugin);
      onStep?.("Menyimpan ke server…");
      await device(addr);
      activeAddress = addr;
      localStorage.setItem(PUSH_FLAG_KEY, "1");
      localStorage.removeItem(PUSH_OPTOUT_KEY);
      if (owner) localStorage.setItem(PUSH_OWNER_KEY, owner);
    } catch (error) {
      localStorage.removeItem(PUSH_FLAG_KEY);
      localStorage.removeItem(PUSH_OWNER_KEY);
      throw error;
    } finally {
      explicitRegistrationInProgress = false;
    }
    return;
  }

  if (!enable) {
    onStep?.("Menonaktifkan…");
    localStorage.removeItem(PUSH_FLAG_KEY);
    localStorage.removeItem(PUSH_OWNER_KEY);
    activeAddress = null;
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
  ) {
    throw Error(
      "Push perlu HTTPS dan peramban yang mendukungnya. Di iPhone, buka Central dari Layar Utama.",
    );
  }
  onStep?.("Meminta izin…");
  if ((await Notification.requestPermission()) !== "granted") {
    throw Error("Izinkan notifikasi untuk Central di pengaturan peramban.");
  }
  onStep?.("Mengaktifkan…");
  await navigator.serviceWorker.register("/push.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  const { key } = await request("vapid");
  const sub = await pushManager.subscribe({ applicationServerKey: key, userVisibleOnly: true });
  const payload = sub.toJSON();
  activeAddress = payload;
  await device(payload);
  localStorage.setItem(PUSH_FLAG_KEY, "1");
  if (owner) localStorage.setItem(PUSH_OWNER_KEY, owner);
}

export type PushDiagnostics = {
  permission: "granted" | "denied" | "prompt" | "unsupported";
  firebaseConfigured: boolean;
  osNotificationsEnabled: boolean;
  channelBlocked: boolean;
  isAndroidNative: boolean;
};

export async function getPushDiagnostics(): Promise<PushDiagnostics> {
  if (native) {
    const { plugin } = await loadMessaging();
    const perm = await plugin.checkPermissions().catch(() => ({ receive: "prompt" as const }));
    const nativeStatus = isAndroidNative
      ? await CentralNative.getStatus().catch(() => ({
          firebaseConfigured: false,
          notificationsEnabled: false,
          channelBlocked: false,
          sdkInt: 0,
        }))
      : {
          firebaseConfigured: true,
          notificationsEnabled: perm.receive === "granted",
          channelBlocked: false,
          sdkInt: 0,
        };

    const permission =
      perm.receive === "granted"
        ? nativeStatus.notificationsEnabled
          ? "granted"
          : "denied"
        : perm.receive === "denied"
          ? "denied"
          : "prompt";

    return {
      permission,
      firebaseConfigured: nativeStatus.firebaseConfigured,
      osNotificationsEnabled: nativeStatus.notificationsEnabled,
      channelBlocked: Boolean(nativeStatus.channelBlocked),
      isAndroidNative,
    };
  }

  if (
    !window.isSecureContext ||
    !("PushManager" in window) ||
    !("Notification" in window) ||
    !navigator.serviceWorker
  ) {
    return {
      permission: "unsupported",
      firebaseConfigured: true,
      osNotificationsEnabled: false,
      channelBlocked: false,
      isAndroidNative: false,
    };
  }
  const webPerm = Notification.permission;
  return {
    permission: webPerm === "granted" ? "granted" : webPerm === "denied" ? "denied" : "prompt",
    firebaseConfigured: true,
    osNotificationsEnabled: webPerm === "granted",
    channelBlocked: false,
    isAndroidNative: false,
  };
}

export async function openAndroidNotificationSettings() {
  if (!isAndroidNative) return;
  await CentralNative.openNotificationSettings();
}

export async function openAndroidAppSettings() {
  if (!isAndroidNative) return;
  await CentralNative.openAppSettings();
}

export async function sendTestPush(ready: boolean) {
  if (native) {
    if (!ready) throw Error("Layanan Firebase belum diaktifkan di server.");
    let target = isExpectedNativeAddress(activeAddress) ? activeAddress : null;
    if (!target) {
      const { plugin } = await loadMessaging();
      target = await obtainNativeAddress(plugin);
      activeAddress = target;
    }
    await request("action", { action: "testPush", value: target });
    return;
  }
  const registration = await navigator.serviceWorker?.getRegistration();
  const sub = await registration?.pushManager.getSubscription();
  const payload = sub?.toJSON() ?? activeAddress;
  if (!payload) throw Error("Aktifkan notifikasi terlebih dahulu.");
  await request("action", { action: "testPush", value: payload });
}

export async function onAndroidBack(handler: () => void) {
  if (!isAndroidNative) return () => {};
  const handle = await CentralNative.addListener("backButton", handler);
  return () => {
    void handle.remove();
  };
}

export async function exitAndroidApp() {
  if (!isAndroidNative) return;
  await CentralNative.exitApp();
}

export function triggerHaptic(style: "light" | "medium" | "success" | "selection" = "light") {
  if (!isAndroidNative) return;
  void CentralNative.haptic({ style }).catch(() => {});
}
