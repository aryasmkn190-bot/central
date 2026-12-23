import { auth } from "./auth";
import { SignIn } from "./SignIn";
import "@fontsource-variable/inter/wght.css";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  House,
  Inbox,
  Megaphone,
  Menu,
  Plus,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Admin } from "./Admin";
import {
  consumePendingLaunchPost,
  disablePushOnLogout,
  ensurePushAccountOwner,
  exitAndroidApp,
  extractPostId,
  getPushDiagnostics,
  initializePush,
  native,
  onAndroidBack,
  openAndroidNotificationSettings,
  type PushDiagnostics,
  request,
  sendTestPush,
  togglePush,
} from "./client";
import { type Channel, type Feed, filteredPosts } from "./model";
import { PostCard } from "./PostCard";
import { Logo, Modal, Name, when } from "./ui";
import "./style.css";

const PENDING_POST_KEY = "central.pendingPost";
const nav = [
  ["home", "Beranda", House],
  ["explore", "Jelajahi", Compass],
  ["channels", "Saluran Saya", Radio],
  ["saved", "Tersimpan", Bookmark],
] as const;
const labels: Record<string, string> = {
  ...Object.fromEntries(nav),
  important: "Pengumuman Penting",
  notifications: "Notifikasi",
  unread: "Belum dibaca",
  channel: "Saluran",
  post: "Detail postingan",
};
const permissionLabels: Record<PushDiagnostics["permission"], string> = {
  granted: "Diizinkan",
  denied: "Ditolak",
  prompt: "Belum diminta",
  unsupported: "Tidak didukung",
};
const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });

function rememberPendingPost(postId: string | null) {
  if (postId) sessionStorage.setItem(PENDING_POST_KEY, postId);
}

function Root() {
  const [account, setAccount] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  useEffect(() => {
    const initialHashPost = location.hash.startsWith("#post/")
      ? extractPostId(location.hash.slice(1))
      : null;
    if (initialHashPost) rememberPendingPost(initialHashPost);
    void consumePendingLaunchPost().then((postId) => {
      if (postId) rememberPendingPost(postId);
    });
    if (!auth) return;
    const { data } = auth.onAuthStateChange((_event, session) => {
      const nextOwner = session?.user.id ?? session?.user.email ?? "";
      void ensurePushAccountOwner(nextOwner);
      setAccountId(session?.user.id ?? null);
      setAccount(session?.user.email ?? "");
    });
    return () => data.subscription.unsubscribe();
  }, []);
  if (auth && account === null)
    return (
      <main className="login">
        <div className="card loadingCard">
          <div className="brand">
            <img src="/central.svg" alt="" />
            Central
          </div>
          <p>Memulihkan sesi Anda…</p>
        </div>
      </main>
    );
  if (auth && !account) return <SignIn />;
  return <App key={account ?? "demo"} email={account} ownerKey={accountId ?? account} />;
}

function App({ email, ownerKey }: { email: string | null; ownerKey: string | null }) {
  const [feed, setFeed] = useState<Feed>({
    posts: [],
    channels: [],
    subscribed: false,
    nativeReady: false,
  });
  const [status, setStatus] = useState("Memuat…");
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [view, setView] = useState(location.hash.slice(1) || "home");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("Untuk Anda");
  const [channelFilter, setFilter] = useState("");
  const [modal, setModal] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [admin, setAdmin] = useState("");
  const [notice, setNotice] = useState("");
  const [pushStatus, setPushStatus] = useState("");
  const [pushMessage, setPushMessage] = useState("");
  const [pushDiag, setPushDiag] = useState<PushDiagnostics>({
    permission: "prompt",
    firebaseConfigured: true,
    osNotificationsEnabled: false,
    isAndroidNative: false,
  });
  const [promptDismissed, setPromptDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const pending = useRef(0);
  const backState = useRef({ modal: "", drawer: false, query: "", view: "home" });

  const toast = useCallback((message: string) => {
    setNotice(message);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(""), 3000);
  }, []);

  const refreshPushDiagnostics = useCallback(async () => {
    try {
      setPushDiag(await getPushDiagnostics());
    } catch {
      // Leave previous diagnostic state intact if plugin check fails.
    }
  }, []);

  const refresh = useCallback(async () => {
    const revision = ++pending.current;
    try {
      const data: Feed = await request("feed");
      if (revision === pending.current) {
        setFeed(data);
        if (auth) setAdmin(data.isAdmin ? "admin" : "");
        const unread = data.posts.filter((post) => !post.seen).length;
        document.title = unread
          ? `(${unread}) Central — Pusat Informasi`
          : "Central — Pusat Informasi";
        if (unread) void navigator.setAppBadge?.(unread).catch(() => {});
        else void navigator.clearAppBadge?.().catch(() => {});
        setStatus("");
      }
    } catch (error) {
      if (revision === pending.current) {
        setStatus(
          navigator.onLine
            ? (error as Error).message || "Koneksi bermasalah. Coba lagi."
            : "Anda sedang offline. Periksa koneksi internet Anda.",
        );
      }
    }
  }, []);

  const go = useCallback((dest: string) => {
    setQuery("");
    setFilter("");
    setDrawer(false);
    setModal("");
    location.hash = dest;
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    backState.current = { modal, drawer, query, view };
  }, [modal, drawer, query, view]);

  useEffect(() => {
    const deferredPost = sessionStorage.getItem(PENDING_POST_KEY);
    if (deferredPost) {
      sessionStorage.removeItem(PENDING_POST_KEY);
      if (location.hash !== `#post/${deferredPost}`) location.hash = `post/${deferredPost}`;
      setView(`post/${deferredPost}`);
    }
    void refresh();
    void refreshPushDiagnostics();
    const listeners = initializePush({
      refresh: () => void refresh(),
      onOpenPost: (postId) => go(`post/${postId}`),
      onForegroundNotice: (title) => toast(title),
    }).catch(() => {
      setPushStatus("Push belum tersedia.");
    });
    const backCleanup = onAndroidBack(() => {
      const openDialog = document.querySelector("dialog[open]");
      if (openDialog) {
        openDialog.dispatchEvent(new Event("cancel", { cancelable: true }));
        setModal("");
        return;
      }
      const state = backState.current;
      if (state.drawer) {
        setDrawer(false);
        return;
      }
      if (state.query) {
        setQuery("");
        return;
      }
      if (state.view !== "home") {
        go("home");
        return;
      }
      void exitAndroidApp();
    });
    function refreshVisible() {
      if (!document.hidden) {
        void refresh();
        void refreshPushDiagnostics();
      }
    }
    function handleOnline() {
      setOnline(true);
      void refresh();
    }
    function handleOffline() {
      setOnline(false);
    }
    const interval = setInterval(refreshVisible, 15000);
    document.addEventListener("visibilitychange", refreshVisible);
    function navigate() {
      setView(location.hash.slice(1) || "home");
      setQuery("");
      setFilter("");
      setDrawer(false);
      setModal("");
      window.scrollTo(0, 0);
    }
    function key(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        !document.querySelector("dialog") &&
        document.activeElement !== input.current
      ) {
        e.preventDefault();
        input.current?.focus();
      }
      if (e.key === "Escape") {
        setQuery("");
        setDrawer(false);
      }
    }
    window.addEventListener("focus", refreshVisible);
    window.addEventListener("hashchange", navigate);
    window.addEventListener("keydown", key);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      void listeners.then((cleanup) => cleanup?.());
      void backCleanup.then((cleanup) => cleanup());
      clearInterval(interval);
      pending.current++;
      document.removeEventListener("visibilitychange", refreshVisible);
      document.title = "Central — Pusat Informasi";
      void navigator.clearAppBadge?.().catch(() => {});
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("keydown", key);
      window.removeEventListener("focus", refreshVisible);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [go, refresh, refreshPushDiagnostics, toast]);

  const close = () => setModal("");
  const open = (id: string) => {
    setDrawer(false);
    setModal(id);
    setPushStatus("");
    setPushMessage("");
    if (id === "settings") void refreshPushDiagnostics();
  };
  async function act(action: string, id: string, value?: unknown, message?: string) {
    try {
      await request("action", { action, id, value });
      await refresh();
      if (message) toast(message);
    } catch (e) {
      toast((e as Error).message);
    }
  }
  const { channels, posts } = feed;
  const following = channels.filter((c) => c.followed);
  const unread = posts.filter((p) => !p.seen);
  const important = posts.filter((p) => p.important).slice(0, 3);
  const recommended = channels.filter((c) => !c.followed);
  const active = channels.find((c) => view === `channel/${c.id}`);
  const search = query.trim().toLowerCase();
  const home = view === "home" && !search;
  const list = search
    ? channels.filter((c) => c.name.toLowerCase().includes(search))
    : view === "explore"
      ? [...recommended, ...following]
      : view === "channels"
        ? following
        : active
          ? [active]
          : [];
  const results = filteredPosts(
    feed,
    home && tab === "Belum dibaca" ? "unread" : view,
    tab === "Mengikuti",
    query,
  ).filter((p) => !home || !channelFilter || p.channelId === channelFilter);
  const showNativePushPrompt =
    native &&
    home &&
    !status &&
    !promptDismissed &&
    !feed.subscribed &&
    feed.nativeReady &&
    pushDiag.firebaseConfigured &&
    pushDiag.permission !== "denied";

  function channelRow(c: Channel, detail = false) {
    return (
      <div className="channel" key={c.id}>
        <button type="button" className="identity" onClick={() => go(`channel/${c.id}`)}>
          <Logo channel={c} />
          <span>
            <Name channel={c} />
            <small>{compact.format(c.followers)} pengikut</small>
            {detail && <span className="desc">{c.description}</span>}
          </span>
        </button>
        <button
          type="button"
          className="follow"
          aria-pressed={c.followed}
          onClick={() =>
            act(
              "follow",
              c.id,
              !c.followed,
              c.followed ? `Berhenti mengikuti ${c.name}` : `Mengikuti ${c.name}`,
            )
          }
        >
          {c.followed ? (
            <>
              <Check size={14} />
              Mengikuti
            </>
          ) : (
            "Ikuti"
          )}
        </button>
      </div>
    );
  }
  return (
    <>
      <header>
        <div className="container topline">
          <div className="brandbox">
            <button
              type="button"
              aria-label="Menu"
              className="mobile"
              onClick={() => setDrawer(true)}
            >
              <Menu />
            </button>
            <button type="button" className="brand" onClick={() => go("home")}>
              <img src="/central.svg" alt="" />
              Central
            </button>
          </div>
          <div className="search">
            <Search size={20} />
            <input
              ref={input}
              type="search"
              placeholder="Cari saluran atau pengumuman"
              aria-label="Cari"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button type="button" aria-label="Hapus pencarian" onClick={() => setQuery("")}>
                <X size={17} />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </div>
          <div className="account">
            <button
              type="button"
              className="bell"
              aria-label="Notifikasi"
              onClick={() => go("notifications")}
            >
              <Bell size={22} />
              {!!unread.length && <i />}
            </button>
            <span className="divider" />
            <button
              type="button"
              aria-label="Profil dan pengaturan"
              className="profile"
              onClick={() => open("settings")}
            >
              <img src="/images/avatar.webp" alt="" />
              <span>Profil Saya</span>
              <ChevronDown size={16} />
            </button>
          </div>
        </div>
      </header>
      <div className="container layout">
        {drawer && (
          <button
            type="button"
            className="shade"
            aria-label="Tutup menu"
            onClick={() => setDrawer(false)}
          />
        )}
        <aside className={drawer ? "shown" : ""}>
          <nav>
            {nav.map(([dest, label, Icon]) => (
              <button
                key={dest}
                type="button"
                className={view === dest && !search ? "active" : ""}
                onClick={() => go(dest)}
              >
                <Icon size={21} />
                {label}
              </button>
            ))}
          </nav>
          <section className="following">
            <h3>Saluran diikuti</h3>
            {following.slice(0, 5).map((c) => (
              <button type="button" key={c.id} onClick={() => go(`channel/${c.id}`)}>
                <Logo channel={c} />
                <span className="truncate">{c.name}</span>
                {unread.some((p) => p.channelId === c.id) && <i />}
              </button>
            ))}
            <button
              type="button"
              className="expand"
              onClick={() => go(following.length ? "channels" : "explore")}
            >
              <span>
                <ChevronDown size={17} />
              </span>
              {following.length ? "Lihat semua" : "Jelajahi saluran"}
            </button>
          </section>
          <div className="asidebottom">
            {(!auth || admin) && (
              <button type="button" onClick={() => open("admin")}>
                {admin ? <Plus size={20} /> : <ShieldCheck size={20} />}
                {admin ? "Buat pengumuman" : "Ruang Admin"}
              </button>
            )}
            <button type="button" onClick={() => open("settings")}>
              <Settings size={20} />
              Pengaturan
            </button>
          </div>
        </aside>
        <main>
          {home ? (
            <div className="tabs">
              {["Untuk Anda", "Mengikuti", "Belum dibaca"].map((t) => (
                <button
                  key={t}
                  type="button"
                  className={tab === t ? "chosen" : ""}
                  onClick={() => setTab(t)}
                >
                  {t}
                  {t === "Belum dibaca" && !!unread.length && <span>{unread.length}</span>}
                </button>
              ))}
              <button
                type="button"
                className={channelFilter ? "blue" : ""}
                aria-label="Filter saluran"
                onClick={() => open("filter")}
              >
                <SlidersHorizontal size={19} />
              </button>
            </div>
          ) : (
            <div className="pageTitle">
              <button type="button" aria-label="Kembali" onClick={() => go("home")}>
                <ArrowLeft size={21} />
              </button>
              <h1>
                {search ? "Hasil pencarian" : (labels[view.split("/")[0]] ?? "Tidak ditemukan")}
              </h1>
              {view === "notifications" && (
                <button
                  type="button"
                  aria-label="Pengaturan notifikasi"
                  onClick={() => open("settings")}
                >
                  <Settings size={20} />
                </button>
              )}
            </div>
          )}
          {!online && (
            <div role="status" className="card statusBanner">
              <WifiOff size={18} />
              <span>Anda sedang offline. Menampilkan data terakhir yang tersimpan.</span>
            </div>
          )}
          {showNativePushPrompt && (
            <div className="card pushBanner">
              <Bell size={20} />
              <div>
                <strong>Aktifkan notifikasi pengumuman</strong>
                <small>Terima pembaruan penting secara langsung di perangkat ini.</small>
              </div>
              <div className="pushBannerActions">
                <button type="button" className="blue" onClick={() => open("settings")}>
                  Atur
                </button>
                <button
                  type="button"
                  aria-label="Tutup ajakan notifikasi"
                  onClick={() => setPromptDismissed(true)}
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          )}
          {channelFilter && home && (
            <button type="button" className="blue" onClick={() => setFilter("")}>
              {channels.find((c) => c.id === channelFilter)?.name}
              <X size={16} />
            </button>
          )}
          {status && (
            <button type="button" className="card empty" onClick={() => void refresh()}>
              {status}
            </button>
          )}
          {list.length > 0 && (
            <section className="card directory">{list.map((c) => channelRow(c, true))}</section>
          )}
          {view === "notifications" && !search && (
            <button type="button" className="card prompt" onClick={() => open("settings")}>
              <Bell size={19} />
              {feed.subscribed ? "Kelola notifikasi push" : "Aktifkan notifikasi push"}
              <ChevronRight size={18} />
            </button>
          )}
          {!status && !results.length && !list.length && (
            <div className="card empty">
              <Inbox />
              {search
                ? "Tidak ada hasil yang cocok"
                : view === "saved"
                  ? "Belum ada postingan tersimpan"
                  : view.startsWith("post/")
                    ? "Postingan tidak tersedia. Cek apakah Anda mengikuti salurannya."
                    : home && tab === "Belum dibaca"
                      ? "Semua pengumuman sudah dibaca"
                      : "Belum ada kabar di sini"}
              <button type="button" className="blue" onClick={() => go("explore")}>
                Jelajahi saluran
              </button>
            </div>
          )}
          {results.map((p) => {
            const c = channels.find((c) => c.id === p.channelId);
            if (!c) return null;
            return (
              <PostCard
                key={p.id}
                post={p}
                channel={c}
                act={act}
                go={go}
                toast={toast}
                admin={!!admin}
              />
            );
          })}
        </main>
        <div className="rail">
          {important.length > 0 && (
            <section className="card highlights">
              <h2>
                <Megaphone size={20} />
                Pengumuman Penting
              </h2>
              {important.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="highlight"
                  onClick={() => go(`post/${p.id}`)}
                >
                  <span>
                    {p.title}
                    <small>{when(p.time)}</small>
                  </span>
                  {!p.seen && <i />}
                  <ChevronRight size={16} />
                </button>
              ))}
              <button type="button" className="all" onClick={() => go("important")}>
                Lihat semua <ArrowRight size={16} />
              </button>
            </section>
          )}
          {recommended.length > 0 && (
            <section className="card suggestions">
              <h2>Rekomendasi Saluran</h2>
              {recommended.slice(0, 4).map((c) => channelRow(c))}
              <button type="button" className="all" onClick={() => go("explore")}>
                Jelajahi lainnya <ArrowRight size={16} />
              </button>
            </section>
          )}
        </div>
      </div>
      <div className="bottomnav">
        {nav.map(([dest, label, Icon]) => (
          <button
            key={dest}
            type="button"
            className={view === dest ? "blue" : ""}
            onClick={() => go(dest)}
          >
            <Icon size={21} />
            {label}
          </button>
        ))}
      </div>
      {modal === "settings" && (
        <Modal title="Pengaturan" close={close}>
          <div className="identity">
            <img className="avatar" src="/images/avatar.webp" alt="" />
            <span>
              {email ?? "Profil Saya"}
              <small>
                {admin ? "Administrator" : auth ? "Anggota" : "Anggota tamu · Perangkat ini"}
              </small>
            </span>
          </div>
          <h3>Notifikasi push</h3>
          <p>
            Dapatkan pengumuman untuk seluruh anggota dan saluran yang Anda ikuti, meskipun Central
            sedang ditutup.
          </p>
          <div className="diagList">
            <div className="diagRow">
              <span>Izin notifikasi</span>
              <strong>{permissionLabels[pushDiag.permission]}</strong>
            </div>
            <div className="diagRow">
              <span>Registrasi perangkat</span>
              <strong>{feed.subscribed ? "Aktif pada akun ini" : "Tidak aktif"}</strong>
            </div>
            {pushDiag.isAndroidNative && !pushDiag.firebaseConfigured && (
              <small>Konfigurasi Firebase Android belum disertakan pada build aplikasi ini.</small>
            )}
            {native && pushDiag.firebaseConfigured && !feed.nativeReady && (
              <small>Layanan pengiriman Firebase belum diaktifkan di server.</small>
            )}
          </div>
          <button
            type="button"
            disabled={busy}
            className="primary"
            onClick={async () => {
              setBusy(true);
              setPushStatus("");
              setPushMessage("");
              try {
                await togglePush(!feed.subscribed, feed.nativeReady, ownerKey);
                await refresh();
                await refreshPushDiagnostics();
                setPushMessage(
                  feed.subscribed
                    ? "Notifikasi dinonaktifkan untuk akun ini."
                    : "Permintaan aktivasi notifikasi diproses.",
                );
              } catch (e) {
                setPushStatus((e as Error).message);
                await refreshPushDiagnostics();
              } finally {
                setBusy(false);
              }
            }}
          >
            {feed.subscribed ? "Nonaktifkan notifikasi" : "Aktifkan notifikasi"}
          </button>
          {feed.subscribed && (!native || feed.nativeReady) && (
            <button
              type="button"
              disabled={busy}
              className="secondary"
              onClick={async () => {
                setBusy(true);
                setPushStatus("");
                setPushMessage("");
                try {
                  await sendTestPush(feed.nativeReady);
                  setPushMessage("Notifikasi uji dikirim ke perangkat ini.");
                } catch (e) {
                  setPushStatus((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Uji notifikasi perangkat ini
            </button>
          )}
          {pushDiag.isAndroidNative && (
            <button
              type="button"
              className="secondary"
              onClick={() => void openAndroidNotificationSettings()}
            >
              Pengaturan notifikasi Android
            </button>
          )}
          {pushMessage && (
            <p role="status" className="okText">
              {pushMessage}
            </p>
          )}
          {pushStatus && <p role="alert">{pushStatus}</p>}
          {(!auth || admin) && (
            <button className="blue" type="button" onClick={() => open("admin")}>
              Ruang Admin <ChevronRight size={15} />
            </button>
          )}
          {auth && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await disablePushOnLogout(feed.subscribed);
                  const result = await auth?.signOut({ scope: "local" });
                  if (result?.error) throw result.error;
                } catch {
                  setPushStatus("Gagal keluar. Periksa koneksi dan coba lagi.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Keluar dari akun
            </button>
          )}
        </Modal>
      )}
      {modal === "filter" && (
        <Modal title="Filter saluran" close={close}>
          <div className="options">
            {[{ id: "", name: "Semua saluran" }, ...channels].map((c) => (
              <button
                type="button"
                key={c.id}
                onClick={() => {
                  setFilter(c.id);
                  close();
                }}
              >
                {c.name}
                {channelFilter === c.id && <Check size={18} />}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {modal === "admin" && (
        <Admin
          channels={channels}
          close={close}
          admin={admin}
          setAdmin={setAdmin}
          done={(msg) => {
            void refresh();
            toast(msg);
            if (msg.includes("diterbitkan")) {
              setTab("Untuk Anda");
              go("home");
            }
          }}
        />
      )}
      {notice && (
        <div role="status" className="toast">
          {notice}
        </div>
      )}
    </>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<Root />);
