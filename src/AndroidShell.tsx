import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  Bookmark,
  Check,
  Compass,
  Ellipsis,
  Flame,
  Globe2,
  House,
  Inbox,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Share2,
  SlidersHorizontal,
  UserRound,
  WifiOff,
  X,
} from "lucide-react";
import { useState } from "react";
import { shareUrl, triggerHaptic } from "./client";
import type { Channel, Comment, Feed, Post } from "./model";
import { channelInitials, channelTone, PostCard } from "./PostCard";
import { profileInitials, type UserProfile } from "./profile";

type Props = {
  feed: Feed;
  profile: UserProfile;
  email: string | null;
  admin: boolean;
  canOpenAdmin: boolean;
  view: string;
  tab: string;
  setTab: (tab: string) => void;
  query: string;
  setQuery: (query: string) => void;
  channelFilter: string;
  setFilter: (channelId: string) => void;
  status: string;
  online: boolean;
  pullDistance: number;
  pullRefreshing: boolean;
  results: Post[];
  unreadCount: number;
  activeChannel?: Channel;
  showProfilePrompt: boolean;
  dismissProfilePrompt: () => void;
  showNativePushPrompt: boolean;
  dismissPushPrompt: () => void;
  go: (dest: string) => void;
  openModal: (modal: string, editPost?: Post | null, channelId?: string) => void;
  refresh: () => Promise<void> | void;
  act: (action: string, id: string, value?: unknown, message?: string) => void;
  onAddComment: (postId: string, text: string) => Promise<void>;
  onEditComment: (postId: string, comment: Comment, text: string) => Promise<void>;
  onDeleteComment: (postId: string, comment: Comment) => Promise<void>;
  onDeletePost: (post: Post) => Promise<void>;
  toast: (text: string) => void;
};

const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });

function BrandMark() {
  return (
    <span className="stBrandCircle sm" aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <path
          d="M33.7 11a16.5 16.5 0 1 0 0 18"
          stroke="#FFFFFF"
          strokeWidth="5.6"
          strokeLinecap="round"
        />
        <path
          d="M26.8 15.6a8 8 0 1 0 0 8.8"
          stroke="#FFFFFF"
          strokeWidth="4.6"
          strokeLinecap="round"
        />
        <circle cx="34" cy="20" r="3" fill="#FFFFFF" />
      </svg>
    </span>
  );
}

function channelHandle(name: string) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 22);
  return `@${slug || "central"}`;
}

export function AndroidShell({
  feed,
  profile,
  email,
  admin,
  canOpenAdmin,
  view,
  tab,
  setTab,
  query,
  setQuery,
  channelFilter,
  setFilter,
  status,
  online,
  pullDistance,
  pullRefreshing,
  results,
  unreadCount,
  activeChannel,
  showProfilePrompt,
  dismissProfilePrompt,
  showNativePushPrompt,
  dismissPushPrompt,
  go,
  openModal,
  refresh,
  act,
  onAddComment,
  onEditComment,
  onDeleteComment,
  onDeletePost,
  toast,
}: Props) {
  const [exploreTab, setExploreTab] = useState<"Populer" | "Terbaru" | "Resmi">("Populer");
  const [myChannelsTab, setMyChannelsTab] = useState<
    "Semua" | "Ditetapkan" | "Diikuti" | "Dikelola"
  >("Semua");
  const [channelTab, setChannelTab] = useState<"Pengumuman" | "Media" | "Info">("Pengumuman");

  const { channels, posts } = feed;
  const search = query.trim().toLowerCase();
  const isDetailView = view.startsWith("post/");
  const isChannelView = view.startsWith("channel/") && !!activeChannel;
  const isExploreView = view === "explore";
  const isChannelsView = view === "channels";
  const isSavedView = view === "saved";
  const isNotificationsView = view === "notifications";
  const isImportantView = view === "important";
  const isHomeView = view === "home";

  const detailPost = isDetailView ? posts.find((p) => view === `post/${p.id}`) : undefined;
  const detailChannel = detailPost
    ? channels.find((c) => c.id === detailPost.channelId)
    : undefined;

  const postCountByChannel = new Map<string, number>();
  const unreadByChannel = new Map<string, number>();
  const latestPostByChannel = new Map<string, Post>();
  for (const post of posts) {
    postCountByChannel.set(post.channelId, (postCountByChannel.get(post.channelId) ?? 0) + 1);
    if (!post.seen) {
      unreadByChannel.set(post.channelId, (unreadByChannel.get(post.channelId) ?? 0) + 1);
    }
    if (!latestPostByChannel.has(post.channelId)) {
      latestPostByChannel.set(post.channelId, post);
    }
  }

  const maxFollowers = Math.max(1, ...channels.map((c) => c.followers));

  const ptrOverlay = (pullDistance > 6 || pullRefreshing) && (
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
          pullRefreshing ? undefined : { transform: `rotate(${Math.round(pullDistance * 4)}deg)` }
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
  );

  // Full-screen Detail Pengumuman (matches Stitch DetailPost.html, no Floating Dock)
  if (isDetailView && detailPost && detailChannel) {
    return (
      <div className="stShell detailMode">
        {ptrOverlay}
        <PostCard
          post={detailPost}
          channel={detailChannel}
          admin={admin}
          isDetail
          variant="stitch-detail"
          act={act}
          onAddComment={onAddComment}
          onEditComment={onEditComment}
          onDeleteComment={onDeleteComment}
          onDeletePost={onDeletePost}
          onEditPost={(post) => openModal("admin", post)}
          go={go}
          toast={toast}
        />
      </div>
    );
  }

  const exploreChannels = channels
    .filter((c) => !search || `${c.name} ${c.description}`.toLowerCase().includes(search))
    .filter((c) => (exploreTab === "Resmi" ? c.verified : true))
    .sort((a, b) => {
      if (exploreTab === "Populer") return b.followers - a.followers;
      return 0;
    });

  const myChannels = channels
    .filter((c) => (admin ? true : c.followed || c.verified))
    .filter((c) => !search || `${c.name} ${c.description}`.toLowerCase().includes(search))
    .filter((c) => {
      if (myChannelsTab === "Ditetapkan") return c.verified;
      if (myChannelsTab === "Diikuti") return c.followed;
      if (myChannelsTab === "Dikelola") return admin;
      return true;
    });

  const channelPosts = activeChannel ? posts.filter((p) => p.channelId === activeChannel.id) : [];
  const channelMediaPosts = channelPosts.filter((p) => !!p.image);

  async function shareChannel(channel: Channel) {
    triggerHaptic("light");
    const url = shareUrl("").replace(/#post\/$/, `#channel/${channel.id}`);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: channel.name, text: channel.description, url });
        return;
      } catch {
        // Fallback to clipboard copy.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast("Tautan saluran disalin");
    } catch {
      toast("Tautan saluran siap dibagikan");
    }
  }

  const activeDock = isHomeView
    ? "home"
    : isExploreView
      ? "explore"
      : isChannelsView || isChannelView
        ? "channels"
        : isSavedView
          ? "saved"
          : "";

  return (
    <div className="stShell">
      {ptrOverlay}

      {/* Top Header per Active Screen */}
      {isHomeView && (
        <header className="stHeader">
          <div className="stTopRow">
            <button
              type="button"
              className="stBrandBtn"
              onClick={() => {
                triggerHaptic("selection");
                go("home");
              }}
            >
              <BrandMark />
              <span className="stBrandName">Central</span>
            </button>
            <div className="stTopActions">
              <button
                type="button"
                className="stNotifBtn"
                aria-label="Notifikasi"
                onClick={() => {
                  triggerHaptic("selection");
                  go("notifications");
                }}
              >
                <Bell size={21} />
                {unreadCount > 0 && <span className="stNotifDot" aria-hidden="true" />}
              </button>
              <button
                type="button"
                className="stUserAvatarBtn"
                aria-label="Profil dan pengaturan"
                onClick={() => {
                  triggerHaptic("selection");
                  openModal("settings");
                }}
              >
                {profile.avatar ? (
                  <img src={profile.avatar} alt="" />
                ) : (
                  profileInitials(profile.fullName, email)
                )}
              </button>
            </div>
          </div>

          <search className="stSearchBar">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label="Cari saluran atau pengumuman"
              placeholder="Cari saluran atau pengumuman"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" aria-label="Hapus pencarian" onClick={() => setQuery("")}>
                <X size={16} />
              </button>
            )}
          </search>

          {!search && (
            <div className="stTabsRow">
              <div className="stTabList" role="tablist" aria-label="Kategori beranda">
                {(["Untuk Anda", "Mengikuti", "Belum dibaca"] as const).map((label) => (
                  <button
                    key={label}
                    role="tab"
                    type="button"
                    aria-selected={tab === label}
                    className={`stPillTab${tab === label ? " active" : ""}`}
                    onClick={() => {
                      triggerHaptic("selection");
                      setTab(label);
                    }}
                  >
                    <span>{label}</span>
                    {label === "Belum dibaca" && unreadCount > 0 && (
                      <span className="stTabBadge">{unreadCount}</span>
                    )}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label="Filter saluran"
                className={`stFilterBtn${channelFilter ? " active" : ""}`}
                onClick={() => {
                  triggerHaptic("selection");
                  openModal("filter");
                }}
              >
                <SlidersHorizontal size={16} />
              </button>
            </div>
          )}
        </header>
      )}

      {isExploreView && (
        <header className="stHeader compactTop">
          <div className="stTabList" role="tablist" aria-label="Kategori jelajahi saluran">
            {(["Populer", "Terbaru", "Resmi"] as const).map((label) => (
              <button
                key={label}
                role="tab"
                type="button"
                aria-selected={exploreTab === label}
                className={`stPillTab${exploreTab === label ? " active" : ""}`}
                onClick={() => {
                  triggerHaptic("selection");
                  setExploreTab(label);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <search className="stSearchBar">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label="Cari saluran untuk diikuti"
              placeholder="Cari saluran untuk diikuti"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" aria-label="Hapus pencarian" onClick={() => setQuery("")}>
                <X size={16} />
              </button>
            )}
          </search>
        </header>
      )}

      {isChannelsView && (
        <header className="stHeader compactTop">
          <div className="stTabList" role="tablist" aria-label="Filter saluran saya">
            {(["Semua", "Ditetapkan", "Diikuti", "Dikelola"] as const).map((label) => (
              <button
                key={label}
                role="tab"
                type="button"
                aria-selected={myChannelsTab === label}
                className={`stPillTab${myChannelsTab === label ? " active" : ""}`}
                onClick={() => {
                  triggerHaptic("selection");
                  setMyChannelsTab(label);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <search className="stSearchBar">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label="Cari saluran saya"
              placeholder="Cari saluran saya"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" aria-label="Hapus pencarian" onClick={() => setQuery("")}>
                <X size={16} />
              </button>
            )}
          </search>
        </header>
      )}

      {isChannelView && activeChannel && (
        <>
          <header className="stHeader channelBar">
            <button
              type="button"
              className="stIconBtn"
              aria-label="Kembali"
              onClick={() => {
                triggerHaptic("selection");
                go("channels");
              }}
            >
              <ArrowLeft size={21} />
            </button>
            <button
              type="button"
              className="stIconBtn muted"
              aria-label="Pengaturan saluran"
              onClick={() => void shareChannel(activeChannel)}
            >
              <Ellipsis size={21} />
            </button>
          </header>

          <section className="stChannelHero">
            <span
              className={`stChannelAvatar lg ${channelTone(activeChannel.id)}`}
              aria-hidden="true"
            >
              {channelInitials(activeChannel.name)}
            </span>
            <div className="stChannelHeroTitle">
              <div className="stChannelTitleRow">
                <h1>{activeChannel.name}</h1>
                {activeChannel.verified && (
                  <BadgeCheck
                    size={19}
                    className="stVerifiedIcon"
                    fill="#2563eb"
                    color="#ffffff"
                    strokeWidth={2.4}
                    aria-label="Saluran terverifikasi"
                  />
                )}
              </div>
              <span className="stMetaSub">{channelHandle(activeChannel.name)}</span>
              <span className="stMetaSub">
                {activeChannel.verified ? "Saluran Resmi" : "Saluran Publik"} •{" "}
                {compact.format(activeChannel.followers)} Anggota
              </span>
            </div>

            {activeChannel.description && (
              <p className="stChannelHeroDesc">{activeChannel.description}</p>
            )}

            <div className="stChannelHeroActions">
              <button
                type="button"
                className="stSecondaryPill"
                onClick={() => void shareChannel(activeChannel)}
              >
                <Share2 size={15} />
                Bagikan Saluran
              </button>
              {admin ? (
                <button
                  type="button"
                  className="stPrimaryPill"
                  onClick={() => {
                    triggerHaptic("light");
                    openModal("admin", null, activeChannel.id);
                  }}
                >
                  <Plus size={16} />
                  Buat Pengumuman
                </button>
              ) : (
                <button
                  type="button"
                  className={activeChannel.followed ? "stSecondaryPill" : "stPrimaryPill"}
                  aria-pressed={activeChannel.followed}
                  onClick={() =>
                    act(
                      "follow",
                      activeChannel.id,
                      !activeChannel.followed,
                      activeChannel.followed
                        ? `Berhenti mengikuti ${activeChannel.name}`
                        : `Mengikuti ${activeChannel.name}`,
                    )
                  }
                >
                  {activeChannel.followed ? (
                    <>
                      <Check size={15} />
                      Mengikuti
                    </>
                  ) : (
                    "Ikuti Saluran"
                  )}
                </button>
              )}
            </div>
          </section>
        </>
      )}

      {(isSavedView || isNotificationsView || isImportantView || (isDetailView && !detailPost)) && (
        <header className="stHeader whiteBar">
          <div className="stDetailHeaderLeft">
            <button
              type="button"
              className="stIconBtn"
              aria-label="Kembali"
              onClick={() => {
                triggerHaptic("selection");
                go("home");
              }}
            >
              <ArrowLeft size={21} />
            </button>
            <h1>
              {isSavedView
                ? "Tersimpan"
                : isNotificationsView
                  ? "Notifikasi"
                  : isImportantView
                    ? "Pengumuman Penting"
                    : "Detail Pengumuman"}
            </h1>
          </div>
          {isNotificationsView && (
            <button
              type="button"
              className="stIconBtn muted"
              aria-label="Pengaturan notifikasi"
              onClick={() => openModal("settings")}
            >
              <Settings size={20} />
            </button>
          )}
        </header>
      )}

      {/* Main Content */}
      <main className="stMain">
        {!online && (
          <div role="status" className="stBanner">
            <span className="stBannerIcon">
              <WifiOff size={18} />
            </span>
            <div className="stBannerBody">
              <strong>Sedang offline</strong>
              <small>Menampilkan data terakhir yang tersimpan di perangkat.</small>
            </div>
          </div>
        )}

        {showProfilePrompt && (
          <div className="stBanner">
            <span className="stBannerIcon">
              <UserRound size={18} />
            </span>
            <div className="stBannerBody">
              <strong>Lengkapi profil Anda</strong>
              <small>Tambahkan nama &amp; identitas agar mudah dikenali.</small>
            </div>
            <div className="stBannerActions">
              <button
                type="button"
                className="stSmallPrimaryBtn"
                onClick={() => openModal("profile")}
              >
                Lengkapi
              </button>
              <button
                type="button"
                className="stIconBtn muted"
                aria-label="Tutup ajakan profil"
                onClick={dismissProfilePrompt}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {showNativePushPrompt && (
          <div className="stBanner">
            <span className="stBannerIcon">
              <Bell size={18} />
            </span>
            <div className="stBannerBody">
              <strong>Aktifkan notifikasi</strong>
              <small>Terima pengumuman penting langsung di HP ini.</small>
            </div>
            <div className="stBannerActions">
              <button
                type="button"
                className="stSmallPrimaryBtn"
                onClick={() => openModal("settings")}
              >
                Atur
              </button>
              <button
                type="button"
                className="stIconBtn muted"
                aria-label="Tutup ajakan notifikasi"
                onClick={dismissPushPrompt}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {isNotificationsView && (
          <button type="button" className="stBanner" onClick={() => openModal("settings")}>
            <span className="stBannerIcon">
              <Bell size={18} />
            </span>
            <div className="stBannerBody">
              <strong>
                {feed.subscribed ? "Notifikasi push aktif" : "Aktifkan notifikasi push"}
              </strong>
              <small>Kelola izin, uji notifikasi, dan pengaturan Android.</small>
            </div>
            <Settings size={18} color="#626976" />
          </button>
        )}

        {isHomeView && channelFilter && !search && (
          <button type="button" className="stActiveFilterChip" onClick={() => setFilter("")}>
            <span>{channels.find((c) => c.id === channelFilter)?.name}</span>
            <X size={14} />
          </button>
        )}

        {status === "Memuat…" ? (
          <div className="skeletonStack" role="status" aria-label="Memuat pengumuman">
            {[0, 1].map((idx) => (
              <div className="stCard skeletonCard" key={idx}>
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
        ) : status ? (
          <button type="button" className="stEmpty" onClick={() => void refresh()}>
            <p>{status}</p>
            <span className="stPrimaryPill">Coba Lagi</span>
          </button>
        ) : isExploreView ? (
          exploreChannels.length === 0 ? (
            <div className="stEmpty">
              <Inbox size={26} />
              <p>Belum ada saluran yang cocok dengan pencarian Anda.</p>
            </div>
          ) : (
            exploreChannels.map((c) => {
              const postCount = postCountByChannel.get(c.id) ?? 0;
              const isPopular = c.followers >= Math.max(1, Math.floor(maxFollowers * 0.6));
              return (
                <article className="stCard" key={c.id}>
                  <header className="stCardHead">
                    <button
                      type="button"
                      className="stChannelIdentity"
                      onClick={() => go(`channel/${c.id}`)}
                    >
                      <span className={`stChannelAvatar ${channelTone(c.id)}`} aria-hidden="true">
                        {channelInitials(c.name)}
                      </span>
                      <span className="stChannelMeta">
                        <span className="stChannelTitleRow">
                          <span className="stChannelName">{c.name}</span>
                          {c.verified && (
                            <BadgeCheck
                              size={16}
                              className="stVerifiedIcon"
                              fill="#2563eb"
                              color="#ffffff"
                              strokeWidth={2.4}
                            />
                          )}
                        </span>
                        <span className="stMetaSub">
                          {compact.format(c.followers)} Anggota • {c.verified ? "Resmi" : "Publik"}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="stIconBtn muted"
                      aria-label="Bagikan saluran"
                      onClick={() => void shareChannel(c)}
                    >
                      <Ellipsis size={20} />
                    </button>
                  </header>

                  {c.description && <p className="stCardText">{c.description}</p>}

                  <div className="stBadgeRow">
                    {isPopular && (
                      <span className="stBadge trending">
                        <Flame size={13} />
                        Populer
                      </span>
                    )}
                    <span className="stBadge neutral">
                      <Globe2 size={13} />
                      {c.verified ? "Resmi" : "Publik"}
                    </span>
                  </div>

                  <footer className="stChannelFooter">
                    <div className="stChannelStats">
                      <span>{compact.format(c.followers)} Anggota</span>
                      <span>{postCount} Post</span>
                    </div>
                    <button
                      type="button"
                      className="stFollowPill"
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
                      {c.followed ? "Mengikuti" : "Ikuti"}
                    </button>
                  </footer>
                </article>
              );
            })
          )
        ) : isChannelsView ? (
          myChannels.length === 0 ? (
            <div className="stEmpty">
              <Inbox size={26} />
              <p>Belum ada saluran pada kategori ini.</p>
              <button type="button" className="stPrimaryPill" onClick={() => go("explore")}>
                Jelajahi Saluran
              </button>
            </div>
          ) : (
            myChannels.map((c) => {
              const unreadInChannel = unreadByChannel.get(c.id) ?? 0;
              const latest = latestPostByChannel.get(c.id);
              const showAdminAction = admin && myChannelsTab === "Dikelola";
              return (
                <article className="stCard" key={c.id}>
                  <header className="stCardHead">
                    <button
                      type="button"
                      className="stChannelIdentity"
                      onClick={() => go(`channel/${c.id}`)}
                    >
                      <span className={`stChannelAvatar ${channelTone(c.id)}`} aria-hidden="true">
                        {channelInitials(c.name)}
                      </span>
                      <span className="stChannelMeta">
                        <span className="stChannelTitleRow">
                          <span className="stChannelName">{c.name}</span>
                          {c.verified && (
                            <BadgeCheck
                              size={16}
                              className="stVerifiedIcon"
                              fill="#2563eb"
                              color="#ffffff"
                              strokeWidth={2.4}
                            />
                          )}
                        </span>
                        <span className="stMetaSub">
                          {admin
                            ? `Admin • ${compact.format(c.followers)} Anggota`
                            : unreadInChannel > 0
                              ? `${unreadInChannel} pengumuman baru`
                              : `${c.followed ? "Diikuti" : "Resmi"} • ${compact.format(c.followers)} Anggota`}
                        </span>
                      </span>
                    </button>
                    {admin ? (
                      <span className="stBadge admin">Admin</span>
                    ) : c.verified ? (
                      <span className="stBadge assigned">Ditetapkan</span>
                    ) : (
                      <button
                        type="button"
                        className="stIconBtn muted"
                        aria-label="Bagikan saluran"
                        onClick={() => void shareChannel(c)}
                      >
                        <Ellipsis size={20} />
                      </button>
                    )}
                  </header>

                  <p className="stCardText clamped">
                    {latest ? `"${latest.title || latest.text}"` : c.description}
                  </p>

                  <footer>
                    {showAdminAction ? (
                      <button
                        type="button"
                        className="stPrimaryPill"
                        onClick={() => openModal("admin", null, c.id)}
                      >
                        Kelola &amp; Buat Post
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="stSecondaryPill"
                        onClick={() => go(`channel/${c.id}`)}
                      >
                        Buka Saluran
                      </button>
                    )}
                  </footer>
                </article>
              );
            })
          )
        ) : isChannelView && activeChannel ? (
          <>
            <div className="stTabList" role="tablist" aria-label="Bagian saluran">
              {(["Pengumuman", "Media", "Info"] as const).map((label) => (
                <button
                  key={label}
                  role="tab"
                  type="button"
                  aria-selected={channelTab === label}
                  className={`stPillTab${channelTab === label ? " active" : ""}`}
                  onClick={() => {
                    triggerHaptic("selection");
                    setChannelTab(label);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {channelTab === "Pengumuman" &&
              (channelPosts.length === 0 ? (
                <div className="stEmpty">
                  <Inbox size={26} />
                  <p>Belum ada pengumuman di saluran ini.</p>
                </div>
              ) : (
                channelPosts.map((p) => (
                  <PostCard
                    key={p.id}
                    post={p}
                    channel={activeChannel}
                    admin={admin}
                    variant="stitch"
                    act={act}
                    onAddComment={onAddComment}
                    onEditComment={onEditComment}
                    onDeleteComment={onDeleteComment}
                    onDeletePost={onDeletePost}
                    onEditPost={(post) => openModal("admin", post)}
                    go={go}
                    toast={toast}
                  />
                ))
              ))}

            {channelTab === "Media" &&
              (channelMediaPosts.length === 0 ? (
                <div className="stEmpty">
                  <Inbox size={26} />
                  <p>Belum ada lampiran gambar di saluran ini.</p>
                </div>
              ) : (
                <div className="stMediaGrid">
                  {channelMediaPosts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="stMediaTile"
                      aria-label={p.title || "Buka lampiran"}
                      onClick={() => go(`post/${p.id}`)}
                    >
                      <img src={p.image ?? ""} alt={p.title} />
                    </button>
                  ))}
                </div>
              ))}

            {channelTab === "Info" && (
              <div className="stCard">
                <span className="stCardTitle">Tentang {activeChannel.name}</span>
                <p className="stCardText">
                  {activeChannel.description || "Saluran informasi resmi Central."}
                </p>
                <div className="stChannelFooter">
                  <div className="stChannelStats">
                    <span>{compact.format(activeChannel.followers)} Anggota</span>
                    <span>{channelPosts.length} Pengumuman</span>
                  </div>
                  <span className={`stBadge ${activeChannel.verified ? "assigned" : "neutral"}`}>
                    {activeChannel.verified ? "Resmi" : "Publik"}
                  </span>
                </div>
              </div>
            )}
          </>
        ) : results.length === 0 ? (
          <div className="stEmpty">
            <Inbox size={26} />
            <p>
              {search
                ? "Tidak ada hasil yang cocok"
                : isSavedView
                  ? "Belum ada pengumuman tersimpan"
                  : isDetailView
                    ? "Pengumuman tidak tersedia. Periksa saluran yang Anda ikuti."
                    : isHomeView && tab === "Belum dibaca"
                      ? "Semua pengumuman sudah Anda konfirmasi baca"
                      : "Belum ada pengumuman terbaru"}
            </p>
            <button type="button" className="stPrimaryPill" onClick={() => go("explore")}>
              Jelajahi Saluran
            </button>
          </div>
        ) : (
          results.map((p) => {
            const c = channels.find((ch) => ch.id === p.channelId);
            if (!c) return null;
            const useUnreadCard = isHomeView && !search && tab === "Belum dibaca";
            return (
              <PostCard
                key={p.id}
                post={p}
                channel={c}
                admin={admin}
                variant={useUnreadCard ? "stitch-unread" : "stitch"}
                act={act}
                onAddComment={onAddComment}
                onEditComment={onEditComment}
                onDeleteComment={onDeleteComment}
                onDeletePost={onDeletePost}
                onEditPost={(post) => openModal("admin", post)}
                go={go}
                toast={toast}
              />
            );
          })
        )}
      </main>

      {/* Elevated Floating Dock Navigation */}
      <nav aria-label="Navigasi utama" className="stFloatingDock">
        <div className={`stDockGrid${canOpenAdmin ? "" : " four"}`}>
          <button
            type="button"
            aria-label="Beranda"
            aria-current={activeDock === "home" ? "page" : undefined}
            className={`stDockItem${activeDock === "home" ? " active" : ""}`}
            onClick={() => {
              triggerHaptic("selection");
              go("home");
            }}
          >
            <House size={21} strokeWidth={activeDock === "home" ? 2.3 : 1.9} />
          </button>

          <button
            type="button"
            aria-label="Jelajahi"
            aria-current={activeDock === "explore" ? "page" : undefined}
            className={`stDockItem${activeDock === "explore" ? " active" : ""}`}
            onClick={() => {
              triggerHaptic("selection");
              go("explore");
            }}
          >
            <Compass size={21} strokeWidth={activeDock === "explore" ? 2.3 : 1.9} />
          </button>

          {canOpenAdmin && (
            <button
              type="button"
              aria-label="Buat pengumuman baru"
              className="stDockFab"
              onClick={() => {
                triggerHaptic("light");
                openModal("admin", null, activeChannel?.id);
              }}
            >
              <Plus size={23} strokeWidth={2.4} />
            </button>
          )}

          <button
            type="button"
            aria-label="Saluran Saya"
            aria-current={activeDock === "channels" ? "page" : undefined}
            className={`stDockItem${activeDock === "channels" ? " active" : ""}`}
            onClick={() => {
              triggerHaptic("selection");
              go("channels");
            }}
          >
            <Radio size={21} strokeWidth={activeDock === "channels" ? 2.3 : 1.9} />
          </button>

          <button
            type="button"
            aria-label="Tersimpan"
            aria-current={activeDock === "saved" ? "page" : undefined}
            className={`stDockItem${activeDock === "saved" ? " active" : ""}`}
            onClick={() => {
              triggerHaptic("selection");
              go("saved");
            }}
          >
            <Bookmark
              size={21}
              fill={activeDock === "saved" ? "currentColor" : "none"}
              strokeWidth={activeDock === "saved" ? 2.3 : 1.9}
            />
          </button>
        </div>
      </nav>
    </div>
  );
}
