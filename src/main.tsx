import { auth } from "./auth";
import { SignIn } from "./SignIn";
import "@fontsource-variable/inter/wght.css";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Bookmark,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  House,
  Inbox,
  Megaphone,
  Menu,
  Radio,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserRound,
  WifiOff,
  X,
} from "lucide-react";
import {
  type ChangeEvent,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { Admin } from "./Admin";
import { AndroidShell } from "./AndroidShell";
import {
  consumePendingLaunchPost,
  disablePushOnLogout,
  ensureNativePushRegistered,
  ensurePushAccountOwner,
  exitAndroidApp,
  extractPostId,
  getPushDiagnostics,
  initializePush,
  isAndroidNative,
  native,
  onAndroidBack,
  openAndroidAppSettings,
  openAndroidNotificationSettings,
  type PushDiagnostics,
  request,
  sendTestPush,
  togglePush,
  triggerHaptic,
} from "./client";
import {
  type Channel,
  type Comment,
  type Feed,
  filteredPosts,
  type Post,
  type Reaction,
} from "./model";
import {
  applyOptimisticAddComment,
  applyOptimisticDeletePost,
  applyOptimisticEditComment,
  applyOptimisticFollow,
  applyOptimisticReaction,
  applyOptimisticRead,
  applyOptimisticRemoveComment,
  applyOptimisticSave,
  buildOptimisticComment,
  confirmOptimisticComment,
  loadCachedFeed,
  saveCachedFeed,
} from "./optimistic";
import { PostCard } from "./PostCard";
import {
  emptyProfile,
  loadDemoProfile,
  normalizeProfile,
  prepareImageUpload,
  profileFromUser,
  profileInitials,
  saveUserProfile,
  type UserProfile,
} from "./profile";
import { SplashScreen } from "./SplashScreen";
import { Logo, Modal, Name, when } from "./ui";
import "./style.css";
import "./stitch-native.css";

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

function AvatarBadge({
  profile,
  email,
  large = false,
}: {
  profile: UserProfile;
  email: string | null;
  large?: boolean;
}) {
  if (profile.avatar) {
    return <img className={large ? "avatar avatarLg" : "avatar"} src={profile.avatar} alt="" />;
  }
  return (
    <span className={large ? "avatarBadge avatarLg" : "avatarBadge"} aria-hidden="true">
      {profileInitials(profile.fullName, email)}
    </span>
  );
}

function Root() {
  const [account, setAccount] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile>(() =>
    auth ? { ...emptyProfile } : loadDemoProfile(),
  );
  const [bootReady, setBootReady] = useState(!isAndroidNative);
  const [splashExiting, setSplashExiting] = useState(false);

  useEffect(() => {
    if (!isAndroidNative) return;
    document.body.classList.add("android-native");
    const minTimer = window.setTimeout(() => setBootReady(true), 420);
    return () => {
      document.body.classList.remove("android-native");
      window.clearTimeout(minTimer);
    };
  }, []);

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
      setProfile(profileFromUser(session?.user));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const sessionPending = !!auth && account === null;
  const shouldKeepSplash = sessionPending || !bootReady;
  const [splashVisible, setSplashVisible] = useState(shouldKeepSplash);

  useEffect(() => {
    if (shouldKeepSplash) {
      setSplashVisible(true);
      setSplashExiting(false);
      return;
    }
    if (!splashVisible) return;
    if (!isAndroidNative) {
      setSplashVisible(false);
      setSplashExiting(false);
      return;
    }
    setSplashExiting(true);
    const hideTimer = window.setTimeout(() => {
      setSplashVisible(false);
      setSplashExiting(false);
    }, 340);
    return () => window.clearTimeout(hideTimer);
  }, [shouldKeepSplash, splashVisible]);

  const content = sessionPending ? null : auth && !account ? (
    <SignIn />
  ) : (
    <App
      key={account ?? "demo"}
      email={account}
      ownerKey={accountId ?? account}
      profile={profile}
      setProfile={setProfile}
    />
  );

  return (
    <>
      {content}
      {splashVisible && (
        <SplashScreen
          message={sessionPending ? "Memulihkan sesi Anda…" : "Menyiapkan Central…"}
          exiting={splashExiting}
        />
      )}
    </>
  );
}

function App({
  email,
  ownerKey,
  profile,
  setProfile,
}: {
  email: string | null;
  ownerKey: string | null;
  profile: UserProfile;
  setProfile: Dispatch<SetStateAction<UserProfile>>;
}) {
  const cacheOwner = ownerKey || (!auth ? "demo" : null);
  const emptyFeed: Feed = {
    posts: [],
    channels: [],
    subscribed: false,
    nativeReady: false,
  };
  const [feed, setFeed] = useState<Feed>(() => loadCachedFeed(cacheOwner) ?? emptyFeed);
  const [status, setStatus] = useState(() => (loadCachedFeed(cacheOwner) ? "" : "Memuat…"));
  const [pullDistance, setPullDistance] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);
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
  const [pushStep, setPushStep] = useState("");
  const [pushDiag, setPushDiag] = useState<PushDiagnostics>({
    permission: "prompt",
    firebaseConfigured: true,
    osNotificationsEnabled: false,
    channelBlocked: false,
    isAndroidNative: false,
  });
  const [promptDismissed, setPromptDismissed] = useState(false);
  const [profileDismissed, setProfileDismissed] = useState(false);
  const [profileDraft, setProfileDraft] = useState<UserProfile>(profile);
  const [avatarPendingData, setAvatarPendingData] = useState<string | undefined>(undefined);
  const [avatarRemovePending, setAvatarRemovePending] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [adminChannelId, setAdminChannelId] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const avatarInput = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const pending = useRef(0);
  const feedRef = useRef<Feed>(feed);
  const mutationSeq = useRef(0);
  const inFlightMutations = useRef(0);
  const reactionSeq = useRef(new Map<string, number>());
  const reactionBase = useRef(
    new Map<string, { reaction: Reaction | null; counts: Post["counts"] }>(),
  );
  const profileRef = useRef(profile);
  const syncedMetaProfile = useRef(false);
  const autoPushAttempted = useRef(false);
  const backState = useRef({ modal: "", drawer: false, query: "", view: "home" });
  const pullState = useRef({
    active: false,
    startX: 0,
    startY: 0,
    distance: 0,
    crossed: false,
    refreshing: false,
  });

  const syncBadges = useCallback((data: Feed) => {
    const unreadCount = data.posts.filter((post) => !post.seen).length;
    document.title = unreadCount
      ? `(${unreadCount}) Central — Pusat Informasi`
      : "Central — Pusat Informasi";
    if (unreadCount) void navigator.setAppBadge?.(unreadCount).catch(() => {});
    else void navigator.clearAppBadge?.().catch(() => {});
  }, []);

  const applyLocalFeed = useCallback(
    (updater: (prev: Feed) => Feed) => {
      mutationSeq.current++;
      setFeed((prev) => {
        const next = updater(prev);
        feedRef.current = next;
        saveCachedFeed(cacheOwner, next);
        syncBadges(next);
        return next;
      });
    },
    [cacheOwner, syncBadges],
  );

  useEffect(() => {
    feedRef.current = feed;
  }, [feed]);

  useEffect(() => {
    profileRef.current = profile;
    setProfileDraft(profile);
  }, [profile]);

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
    const seqBefore = mutationSeq.current;
    const revision = ++pending.current;
    try {
      const data: Feed = await request("feed");
      if (revision !== pending.current) return;
      if (mutationSeq.current !== seqBefore || inFlightMutations.current > 0) return;
      feedRef.current = data;
      setFeed(data);
      saveCachedFeed(cacheOwner, data);
      if (auth) setAdmin(data.isAdmin ? "admin" : "");
      if (data.me?.profile) {
        const serverProfile = normalizeProfile(data.me.profile);
        if (serverProfile.fullName || serverProfile.avatar) {
          setProfile(serverProfile);
        } else if (profileRef.current.fullName && !syncedMetaProfile.current) {
          syncedMetaProfile.current = true;
          void request("action", {
            action: "profile",
            fullName: profileRef.current.fullName,
            identityNumber: profileRef.current.identityNumber,
            unit: profileRef.current.unit,
            roleTitle: profileRef.current.roleTitle,
            phone: profileRef.current.phone,
            bio: profileRef.current.bio,
          }).catch(() => {});
        }
      }
      syncBadges(data);
      setStatus("");
    } catch (error) {
      if (revision === pending.current) {
        if (feedRef.current.posts.length === 0 && feedRef.current.channels.length === 0) {
          setStatus(
            navigator.onLine
              ? (error as Error).message || "Koneksi bermasalah. Coba lagi."
              : "Anda sedang offline. Periksa koneksi internet Anda.",
          );
        }
      }
    }
  }, [cacheOwner, setProfile, syncBadges]);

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
    const THRESHOLD = 62;
    const MAX_PULL = 86;
    const onTouchStart = (e: TouchEvent) => {
      if (
        e.touches.length !== 1 ||
        pullState.current.refreshing ||
        window.scrollY > 0 ||
        document.querySelector("dialog[open]") ||
        backState.current.drawer
      ) {
        pullState.current.active = false;
        return;
      }
      pullState.current.active = true;
      pullState.current.startX = e.touches[0].clientX;
      pullState.current.startY = e.touches[0].clientY;
      pullState.current.distance = 0;
      pullState.current.crossed = false;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pullState.current.active || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - pullState.current.startX;
      const dy = e.touches[0].clientY - pullState.current.startY;
      if (dy <= 0 || window.scrollY > 0 || Math.abs(dx) > dy * 0.7) {
        if (pullState.current.distance > 0) {
          pullState.current.distance = 0;
          setPullDistance(0);
        }
        if (dy < -8) pullState.current.active = false;
        return;
      }
      const damped = Math.min(MAX_PULL, Math.round(dy * 0.45));
      pullState.current.distance = damped;
      setPullDistance(damped);
      if (damped >= THRESHOLD && !pullState.current.crossed) {
        pullState.current.crossed = true;
        triggerHaptic("selection");
      } else if (damped < THRESHOLD && pullState.current.crossed) {
        pullState.current.crossed = false;
      }
    };
    const onTouchEnd = () => {
      if (!pullState.current.active) return;
      pullState.current.active = false;
      const pulled = pullState.current.distance;
      if (pulled >= THRESHOLD && !pullState.current.refreshing) {
        pullState.current.refreshing = true;
        setPullRefreshing(true);
        setPullDistance(52);
        void refresh().finally(() => {
          triggerHaptic("success");
          pullState.current.refreshing = false;
          pullState.current.distance = 0;
          setPullRefreshing(false);
          setPullDistance(0);
        });
      } else {
        pullState.current.distance = 0;
        setPullDistance(0);
      }
    };
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [refresh]);

  useEffect(() => {
    if (!native || !feed.nativeReady || feed.subscribed || autoPushAttempted.current) return;
    autoPushAttempted.current = true;
    void ensureNativePushRegistered(feed.nativeReady, ownerKey).then((registered) => {
      if (registered) {
        void refresh();
        void refreshPushDiagnostics();
      }
    });
  }, [feed.nativeReady, feed.subscribed, ownerKey, refresh, refreshPushDiagnostics]);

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

  const close = () => {
    setModal("");
    setEditingPost(null);
    setAdminChannelId(undefined);
  };
  const open = (id: string, editTarget: Post | null = null, channelId?: string) => {
    setDrawer(false);
    setEditingPost(editTarget);
    setAdminChannelId(channelId);
    setModal(id);
    setPushStatus("");
    setPushMessage("");
    setPushStep("");
    setProfileError("");
    if (id === "settings") void refreshPushDiagnostics();
    if (id === "profile") {
      setProfileDraft(profile);
      setAvatarPendingData(undefined);
      setAvatarRemovePending(false);
    }
  };
  async function handleAvatarSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setProfileError("");
    try {
      const prepared = await prepareImageUpload(file, 512);
      setAvatarPendingData(prepared);
      setAvatarRemovePending(false);
    } catch (e) {
      setProfileError((e as Error).message);
    }
  }
  async function act(action: string, id: string, value?: unknown, message?: string) {
    triggerHaptic(action === "read" ? "success" : "light");

    if (action === "react") {
      const prevPost = feedRef.current.posts.find((p) => p.id === id);
      if (!prevPost) return;
      if (!reactionBase.current.has(id)) {
        reactionBase.current.set(id, {
          reaction: prevPost.reaction,
          counts: { ...prevPost.counts },
        });
      }
      const nextSeq = (reactionSeq.current.get(id) ?? 0) + 1;
      reactionSeq.current.set(id, nextSeq);
      applyLocalFeed((prev) =>
        applyOptimisticReaction(prev, id, (value ?? null) as Reaction | null),
      );
      inFlightMutations.current++;
      try {
        await request("action", { action, id, value });
        if (reactionSeq.current.get(id) === nextSeq) {
          reactionBase.current.delete(id);
        }
      } catch (e) {
        if (reactionSeq.current.get(id) === nextSeq) {
          const base = reactionBase.current.get(id);
          reactionBase.current.delete(id);
          if (base) {
            applyLocalFeed((prev) => ({
              ...prev,
              posts: prev.posts.map((p) =>
                p.id === id ? { ...p, reaction: base.reaction, counts: base.counts } : p,
              ),
            }));
          }
          toast((e as Error).message);
        }
      } finally {
        inFlightMutations.current = Math.max(0, inFlightMutations.current - 1);
      }
      return;
    }

    if (action === "save") {
      const nextSaved = Boolean(value);
      applyLocalFeed((prev) => applyOptimisticSave(prev, id, nextSaved));
      if (message) toast(message);
      inFlightMutations.current++;
      try {
        await request("action", { action, id, value: nextSaved });
      } catch (e) {
        applyLocalFeed((prev) => applyOptimisticSave(prev, id, !nextSaved));
        toast((e as Error).message);
      } finally {
        inFlightMutations.current = Math.max(0, inFlightMutations.current - 1);
      }
      return;
    }

    if (action === "read") {
      const prevPost = feedRef.current.posts.find((p) => p.id === id);
      if (!prevPost || prevPost.seen) return;
      const prevReaders = prevPost.readers;
      applyLocalFeed((prev) => applyOptimisticRead(prev, id));
      if (message) toast(message);
      inFlightMutations.current++;
      try {
        await request("action", { action, id });
      } catch (e) {
        applyLocalFeed((prev) => ({
          ...prev,
          posts: prev.posts.map((p) =>
            p.id === id ? { ...p, seen: false, readers: prevReaders } : p,
          ),
        }));
        toast((e as Error).message);
      } finally {
        inFlightMutations.current = Math.max(0, inFlightMutations.current - 1);
      }
      return;
    }

    if (action === "follow") {
      const nextFollowed = Boolean(value);
      applyLocalFeed((prev) => applyOptimisticFollow(prev, id, nextFollowed));
      if (message) toast(message);
      inFlightMutations.current++;
      try {
        await request("action", { action, id, value: nextFollowed });
      } catch (e) {
        applyLocalFeed((prev) => applyOptimisticFollow(prev, id, !nextFollowed));
        toast((e as Error).message);
        return;
      } finally {
        inFlightMutations.current = Math.max(0, inFlightMutations.current - 1);
      }
      void refresh();
      return;
    }

    try {
      await request("action", { action, id, value });
      await refresh();
      if (message) toast(message);
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function handleAddComment(postId: string, text: string) {
    const tempId = `temp-${crypto.randomUUID()}`;
    const optimistic = buildOptimisticComment({
      tempId,
      postId,
      text,
      profile: profileRef.current,
      email,
      memberId: feedRef.current.me?.id ?? "",
      isAdmin: !!admin,
    });
    triggerHaptic("light");
    applyLocalFeed((prev) => applyOptimisticAddComment(prev, postId, optimistic));
    inFlightMutations.current++;
    try {
      const res = (await request("action", { action: "comment", id: postId, text })) as {
        id?: string;
      };
      if (res?.id) {
        applyLocalFeed((prev) => confirmOptimisticComment(prev, postId, tempId, String(res.id)));
      }
      toast("Komentar ditambahkan");
    } catch (e) {
      applyLocalFeed((prev) => applyOptimisticRemoveComment(prev, postId, tempId));
      toast((e as Error).message);
      throw e;
    } finally {
      inFlightMutations.current = Math.max(0, inFlightMutations.current - 1);
    }
  }

  async function handleEditComment(postId: string, comment: Comment, text: string) {
    const prevSnapshot = {
      text: comment.text,
      edited: comment.edited,
      editedAt: comment.editedAt ?? null,
    };
    triggerHaptic("light");
    applyLocalFeed((prev) => applyOptimisticEditComment(prev, postId, comment.id, text));
    toast("Komentar diperbarui");
    inFlightMutations.current++;
    try {
      await request("action", { action: "updateComment", id: comment.id, text });
    } catch (e) {
      applyLocalFeed((prev) => ({
        ...prev,
        posts: prev.posts.map((post) =>
          post.id !== postId || !post.comments
            ? post
            : {
                ...post,
                comments: post.comments.map((cm) =>
                  cm.id === comment.id ? { ...cm, ...prevSnapshot } : cm,
                ),
              },
        ),
      }));
      toast((e as Error).message);
    } finally {
      inFlightMutations.current = Math.max(0, inFlightMutations.current - 1);
    }
  }

  async function handleDeleteComment(postId: string, comment: Comment) {
    const prevPost = feedRef.current.posts.find((p) => p.id === postId);
    const prevComments = prevPost?.comments ? [...prevPost.comments] : [];
    const prevCount = prevPost?.commentCount ?? prevComments.length;
    triggerHaptic("medium");
    applyLocalFeed((prev) => applyOptimisticRemoveComment(prev, postId, comment.id));
    toast("Komentar dihapus");
    inFlightMutations.current++;
    try {
      if (comment.mine) {
        await request("action", { action: "deleteComment", id: comment.id });
      } else {
        await request("admin", { action: "adminDeleteComment", id: comment.id }, admin);
      }
    } catch (e) {
      applyLocalFeed((prev) => ({
        ...prev,
        posts: prev.posts.map((post) =>
          post.id === postId ? { ...post, comments: prevComments, commentCount: prevCount } : post,
        ),
      }));
      toast((e as Error).message);
    } finally {
      inFlightMutations.current = Math.max(0, inFlightMutations.current - 1);
    }
  }

  async function handleDeletePost(post: Post) {
    const prevIndex = feedRef.current.posts.findIndex((p) => p.id === post.id);
    triggerHaptic("medium");
    applyLocalFeed((prev) => applyOptimisticDeletePost(prev, post.id));
    toast("Pengumuman dihapus");
    inFlightMutations.current++;
    try {
      await request("admin", { action: "deletePost", id: post.id }, admin);
    } catch (e) {
      applyLocalFeed((prev) => {
        if (prev.posts.some((p) => p.id === post.id)) return prev;
        const nextPosts = [...prev.posts];
        nextPosts.splice(prevIndex >= 0 ? Math.min(prevIndex, nextPosts.length) : 0, 0, post);
        return { ...prev, posts: nextPosts };
      });
      toast((e as Error).message);
    } finally {
      inFlightMutations.current = Math.max(0, inFlightMutations.current - 1);
    }
  }
  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setProfileError("");
    try {
      const saved = await saveUserProfile(profileDraft, {
        avatarData: avatarPendingData,
        removeAvatar: avatarRemovePending,
      });
      setProfile(saved);
      setProfileDraft(saved);
      setAvatarPendingData(undefined);
      setAvatarRemovePending(false);
      await refresh();
      close();
      toast("Profil dan identitas diri diperbarui");
    } catch (e) {
      setProfileError((e as Error).message);
    } finally {
      setBusy(false);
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
    pushDiag.firebaseConfigured;
  const showProfilePrompt = Boolean(
    auth && home && !status && !profileDismissed && !profile.fullName,
  );
  const displayName = profile.fullName || email || "Profil Saya";
  const identitySummary = [profile.roleTitle, profile.unit, profile.identityNumber]
    .filter(Boolean)
    .join(" · ");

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
      {isAndroidNative ? (
        <AndroidShell
          feed={feed}
          profile={profile}
          email={email}
          admin={!!admin}
          canOpenAdmin={!auth || !!admin}
          view={view}
          tab={tab}
          setTab={setTab}
          query={query}
          setQuery={setQuery}
          channelFilter={channelFilter}
          setFilter={setFilter}
          status={status}
          online={online}
          pullDistance={pullDistance}
          pullRefreshing={pullRefreshing}
          results={results}
          unreadCount={unread.length}
          activeChannel={active}
          showProfilePrompt={showProfilePrompt}
          dismissProfilePrompt={() => setProfileDismissed(true)}
          showNativePushPrompt={showNativePushPrompt}
          dismissPushPrompt={() => setPromptDismissed(true)}
          go={go}
          openModal={open}
          refresh={refresh}
          act={act}
          onAddComment={handleAddComment}
          onEditComment={handleEditComment}
          onDeleteComment={handleDeleteComment}
          onDeletePost={handleDeletePost}
          toast={toast}
        />
      ) : (
        <>
          <header>
            <div className="container topline">
              <div className="brandbox">
                {!isAndroidNative && (
                  <button
                    type="button"
                    aria-label="Menu"
                    className="mobile"
                    onClick={() => setDrawer(true)}
                  >
                    <Menu />
                  </button>
                )}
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
                {isAndroidNative && (!auth || admin) && (
                  <button
                    type="button"
                    className="bell"
                    aria-label={admin ? "Panel Admin" : "Ruang Admin"}
                    onClick={() => open("admin")}
                  >
                    <ShieldCheck size={21} />
                  </button>
                )}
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
                  <AvatarBadge profile={profile} email={email} />
                  <span>{profile.fullName || "Profil Saya"}</span>
                  <ChevronDown size={16} />
                </button>
              </div>
            </div>
          </header>
          {(pullDistance > 6 || pullRefreshing) && (
            <div
              className={`ptrIndicator${pullRefreshing ? " refreshing" : ""}${pullDistance >= 62 ? " ready" : ""}`}
              style={{
                transform: `translate(-50%, ${Math.max(0, pullDistance - 12)}px)`,
                opacity: Math.min(1, pullDistance / 36),
              }}
              aria-live="polite"
            >
              <RefreshCw
                size={17}
                style={
                  pullRefreshing
                    ? undefined
                    : { transform: `rotate(${Math.round(pullDistance * 4)}deg)` }
                }
              />
              <span>
                {pullRefreshing
                  ? "Menyegarkan…"
                  : pullDistance >= 62
                    ? "Lepas untuk menyegarkan"
                    : "Tarik untuk menyegarkan"}
              </span>
            </div>
          )}
          <div className="container layout">
            {!isAndroidNative && drawer && (
              <button
                type="button"
                className="shade"
                aria-label="Tutup menu"
                onClick={() => setDrawer(false)}
              />
            )}
            {!isAndroidNative && (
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
                      <ShieldCheck size={20} />
                      {admin ? "Panel Admin" : "Ruang Admin"}
                    </button>
                  )}
                  <button type="button" onClick={() => open("settings")}>
                    <Settings size={20} />
                    Pengaturan
                  </button>
                </div>
              </aside>
            )}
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
              {showProfilePrompt && (
                <div className="card pushBanner">
                  <UserRound size={20} />
                  <div>
                    <strong>Lengkapi profil &amp; identitas diri</strong>
                    <small>
                      Tambahkan nama lengkap, unit, dan identitas agar akun mudah dikenali.
                    </small>
                  </div>
                  <div className="pushBannerActions">
                    <button type="button" className="blue" onClick={() => open("profile")}>
                      Lengkapi
                    </button>
                    <button
                      type="button"
                      aria-label="Tutup ajakan profil"
                      onClick={() => setProfileDismissed(true)}
                    >
                      <X size={16} />
                    </button>
                  </div>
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
              {status === "Memuat…" ? (
                <div className="skeletonStack" role="status" aria-label="Memuat pengumuman">
                  {[0, 1].map((idx) => (
                    <div className="card skeletonCard" key={idx}>
                      <div className="skeletonRow">
                        <span className="skeletonAvatar" />
                        <div className="skeletonCol">
                          <span className="skeletonLine short" />
                          <span className="skeletonLine tiny" />
                        </div>
                      </div>
                      <span className="skeletonLine title" />
                      <span className="skeletonLine" />
                      <span className="skeletonLine medium" />
                    </div>
                  ))}
                </div>
              ) : (
                status && (
                  <button type="button" className="card empty" onClick={() => void refresh()}>
                    {status}
                  </button>
                )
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
                    onAddComment={handleAddComment}
                    onEditComment={handleEditComment}
                    onDeleteComment={handleDeleteComment}
                    onDeletePost={handleDeletePost}
                    onEditPost={(post) => open("admin", post)}
                    go={go}
                    toast={toast}
                    admin={!!admin}
                    isDetail={view === `post/${p.id}`}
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
        </>
      )}
      {modal === "settings" && (
        <Modal title="Pengaturan" close={close}>
          <div className="profileCard">
            <div className="identity">
              <AvatarBadge profile={profile} email={email} />
              <span>
                <span className="truncate">{displayName}</span>
                <small>
                  {admin ? "Administrator" : auth ? "Anggota" : "Anggota tamu · Perangkat ini"}
                  {profile.fullName && email ? ` · ${email}` : ""}
                </small>
                {identitySummary && <small>{identitySummary}</small>}
              </span>
            </div>
            <button type="button" className="secondary" onClick={() => open("profile")}>
              <UserRound size={17} />
              Ubah profil &amp; identitas diri
            </button>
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
            {pushDiag.isAndroidNative && pushDiag.channelBlocked && (
              <small>
                Saluran notifikasi Pengumuman Central dimatikan di sistem Android. Buka pengaturan
                notifikasi Android untuk mengaktifkannya kembali.
              </small>
            )}
            {pushDiag.isAndroidNative && feed.subscribed && (
              <small>
                Jika notifikasi tertunda saat layar mati (khusus Samsung/Xiaomi/OPPO), atur Baterai
                aplikasi Central ke “Tidak dibatasi” di pengaturan aplikasi Android.
              </small>
            )}
          </div>
          <button
            type="button"
            disabled={busy}
            className="primary"
            onClick={async () => {
              const targetEnable = !feed.subscribed;
              setBusy(true);
              setPushStatus("");
              setPushMessage("");
              setPushStep(targetEnable ? "Mengaktifkan…" : "Menonaktifkan…");
              try {
                await togglePush(targetEnable, feed.nativeReady, ownerKey, (step) =>
                  setPushStep(step),
                );
                await refresh();
                await refreshPushDiagnostics();
                setPushMessage(
                  targetEnable
                    ? "Notifikasi aktif untuk akun Anda di perangkat ini."
                    : "Notifikasi dinonaktifkan untuk akun ini.",
                );
              } catch (e) {
                setPushStatus((e as Error).message || "Gagal memperbarui pengaturan notifikasi.");
                await refreshPushDiagnostics();
              } finally {
                setPushStep("");
                setBusy(false);
              }
            }}
          >
            {busy && pushStep
              ? pushStep
              : feed.subscribed
                ? "Nonaktifkan notifikasi"
                : "Aktifkan notifikasi"}
          </button>
          {pushMessage && (
            <p role="status" className="okText">
              {pushMessage}
            </p>
          )}
          {pushStatus && <p role="alert">{pushStatus}</p>}
          {feed.subscribed && (!native || feed.nativeReady) && (
            <button
              type="button"
              disabled={busy}
              className="secondary"
              onClick={async () => {
                setBusy(true);
                setPushStatus("");
                setPushMessage("");
                setPushStep("Mengirim uji…");
                try {
                  await sendTestPush(feed.nativeReady);
                  setPushMessage("Notifikasi uji dikirim ke perangkat ini.");
                } catch (e) {
                  setPushStatus((e as Error).message);
                } finally {
                  setPushStep("");
                  setBusy(false);
                }
              }}
            >
              Uji notifikasi perangkat ini
            </button>
          )}
          {pushDiag.isAndroidNative && (
            <>
              <button
                type="button"
                className="secondary"
                onClick={() => void openAndroidNotificationSettings()}
              >
                Pengaturan notifikasi Android
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => void openAndroidAppSettings()}
              >
                Pengaturan aplikasi &amp; baterai
              </button>
            </>
          )}
          {(!auth || admin) && (
            <button className="blue" type="button" onClick={() => open("admin")}>
              {admin ? "Panel Admin" : "Ruang Admin"} <ChevronRight size={15} />
            </button>
          )}
          <a
            className="privacyLink"
            href="https://central.bergerak.space/privacy"
            target="_blank"
            rel="noopener noreferrer"
          >
            Kebijakan Privasi
          </a>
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
      {modal === "profile" && (
        <Modal title="Profil & Identitas Diri" close={() => open("settings")}>
          <form onSubmit={handleProfileSubmit}>
            <div className="avatarEditor">
              <AvatarBadge
                profile={{
                  ...profileDraft,
                  avatar: avatarRemovePending ? null : (avatarPendingData ?? profileDraft.avatar),
                }}
                email={email}
                large
              />
              <div className="avatarEditorControls">
                <input
                  ref={avatarInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label="Upload foto profil"
                  className="srOnly"
                  onChange={handleAvatarSelected}
                />
                <div className="avatarEditorBtns">
                  <button
                    type="button"
                    className="miniPrimary"
                    disabled={busy}
                    onClick={() => avatarInput.current?.click()}
                  >
                    <Camera size={14} />
                    {avatarPendingData || (!avatarRemovePending && profileDraft.avatar)
                      ? "Ganti foto"
                      : "Upload foto"}
                  </button>
                  {(avatarPendingData || (!avatarRemovePending && profileDraft.avatar)) && (
                    <button
                      type="button"
                      className="miniGhost dangerText"
                      disabled={busy}
                      onClick={() => {
                        setAvatarPendingData(undefined);
                        setAvatarRemovePending(true);
                      }}
                    >
                      <Trash2 size={14} />
                      Hapus foto
                    </button>
                  )}
                </div>
                <small>Format PNG, JPG, atau WebP · Maks. 2 MB</small>
              </div>
            </div>
            <label>
              Nama lengkap
              <input
                required
                maxLength={80}
                autoComplete="name"
                placeholder="Masukkan nama lengkap"
                value={profileDraft.fullName}
                onChange={(e) => setProfileDraft({ ...profileDraft, fullName: e.target.value })}
              />
            </label>
            <label>
              Nomor identitas (NIS / NIP / ID Anggota)
              <input
                maxLength={40}
                placeholder="Opsional"
                value={profileDraft.identityNumber}
                onChange={(e) =>
                  setProfileDraft({ ...profileDraft, identityNumber: e.target.value })
                }
              />
            </label>
            <label>
              Unit / Kelas / Instansi
              <input
                maxLength={60}
                placeholder="Contoh: XII RPL 1 / Tata Usaha"
                value={profileDraft.unit}
                onChange={(e) => setProfileDraft({ ...profileDraft, unit: e.target.value })}
              />
            </label>
            <label>
              Peran / Jabatan
              <input
                maxLength={60}
                placeholder="Contoh: Siswa / Guru / Koordinator"
                value={profileDraft.roleTitle}
                onChange={(e) => setProfileDraft({ ...profileDraft, roleTitle: e.target.value })}
              />
            </label>
            <label>
              Nomor Telepon / WhatsApp
              <input
                maxLength={24}
                type="tel"
                inputMode="tel"
                placeholder="Contoh: 0812xxxxxxxx"
                value={profileDraft.phone}
                onChange={(e) => setProfileDraft({ ...profileDraft, phone: e.target.value })}
              />
            </label>
            <label>
              Catatan / Bio singkat
              <textarea
                maxLength={160}
                rows={3}
                placeholder="Opsional"
                value={profileDraft.bio}
                onChange={(e) => setProfileDraft({ ...profileDraft, bio: e.target.value })}
              />
            </label>
            {profileError && <p role="alert">{profileError}</p>}
            <button type="submit" disabled={busy} className="primary">
              {busy ? "Menyimpan…" : "Simpan profil"}
            </button>
            <button type="button" className="blue" onClick={() => open("settings")}>
              Kembali ke Pengaturan
            </button>
          </form>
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
          initialEditPost={editingPost}
          initialChannelId={adminChannelId}
          close={close}
          go={go}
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
