import {
  BarChart3,
  BellRing,
  ExternalLink,
  FileText,
  Globe2,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Shield,
  ShieldOff,
  Trash2,
  Users,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { auth } from "./auth";
import { request } from "./client";
import type { AdminChannel, AdminOverview, AdminPost, Channel, Post } from "./model";
import { prepareImageUpload, profileInitials } from "./profile";
import { Modal, when } from "./ui";

type Tab = "compose" | "posts" | "channels" | "members" | "comments" | "overview";

type EditablePost = Pick<
  Post | AdminPost,
  "id" | "channelId" | "title" | "text" | "image" | "important" | "broadcast"
>;

type Props = {
  channels: Channel[];
  initialEditPost?: EditablePost | null;
  initialChannelId?: string;
  close: () => void;
  go: (view: string) => void;
  admin: string;
  setAdmin: (key: string) => void;
  done: (message: string) => void;
};

function MemberAvatar({ name, avatar }: { name: string; avatar: string | null }) {
  if (avatar) return <img className="commentAvatar" src={avatar} alt="" />;
  return (
    <span className="commentAvatarBadge" aria-hidden="true">
      {profileInitials(name)}
    </span>
  );
}

export function Admin({
  channels,
  initialEditPost,
  initialChannelId,
  close,
  go,
  admin,
  setAdmin,
  done,
}: Props) {
  const [tab, setTab] = useState<Tab>("compose");
  const [createChannelMode, setCreateChannelMode] = useState(false);
  const [editingPost, setEditingPost] = useState<EditablePost | null>(initialEditPost ?? null);
  const [removePostImage, setRemovePostImage] = useState(false);
  const [selectedChannel, setSelectedChannel] = useState(
    initialEditPost?.channelId ?? initialChannelId ?? channels[0]?.id ?? "",
  );

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [postFilter, setPostFilter] = useState("");
  const [memberFilter, setMemberFilter] = useState("");

  const [editingChannel, setEditingChannel] = useState<AdminChannel | null>(null);
  const [newChannelInTab, setNewChannelInTab] = useState(false);
  const [confirmKey, setConfirmKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const create = !editingPost && (createChannelMode || !channels.length);
  const activeChannel = selectedChannel || channels[0]?.id || "";

  useEffect(() => {
    if (initialEditPost) {
      setEditingPost(initialEditPost);
      setSelectedChannel(initialEditPost.channelId);
      setRemovePostImage(false);
      setCreateChannelMode(false);
      setTab("compose");
    }
  }, [initialEditPost]);

  const loadOverview = useCallback(async () => {
    if (!admin) return;
    setLoadingOverview(true);
    setError("");
    try {
      const data = (await request("admin", undefined, admin)) as AdminOverview;
      setOverview(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingOverview(false);
    }
  }, [admin]);

  useEffect(() => {
    if (admin) void loadOverview();
  }, [admin, loadOverview]);

  async function readImageInput(file: FormDataEntryValue | null) {
    if (!(file instanceof File) || !file.size) return undefined;
    return prepareImageUpload(file, 1600);
  }

  async function submitCompose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = new FormData(event.currentTarget);
    try {
      if (!admin) {
        const key = String(values.get("key")).trim();
        await request("admin", { action: "login" }, key);
        setAdmin(key);
      } else if (create) {
        const { id } = await request(
          "admin",
          {
            action: "channel",
            name: values.get("name"),
            description: values.get("description"),
          },
          admin,
        );
        setSelectedChannel(id);
        setCreateChannelMode(false);
        done("Saluran berhasil dibuat");
        void loadOverview();
      } else if (editingPost) {
        const uploadedImage = await readImageInput(values.get("image"));
        await request(
          "admin",
          {
            action: "updatePost",
            id: editingPost.id,
            channelId: activeChannel,
            title: values.get("title"),
            text: values.get("text"),
            important: values.has("important"),
            broadcast: values.get("audience") === "all",
            ...(uploadedImage ? { image: uploadedImage } : {}),
            ...(removePostImage ? { removeImage: true } : {}),
          },
          admin,
        );
        setEditingPost(null);
        setRemovePostImage(false);
        done("Pengumuman diperbarui");
        void loadOverview();
        if (initialEditPost) close();
        else setTab("posts");
      } else {
        await request(
          "admin",
          {
            action: "publish",
            title: values.get("title"),
            channelId: activeChannel,
            text: values.get("text"),
            image: await readImageInput(values.get("image")),
            broadcast: values.get("audience") === "all",
            important: values.has("important"),
            notify: values.has("notify"),
          },
          admin,
        );
        done("Pengumuman diterbitkan");
        close();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitChannelForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = new FormData(event.currentTarget);
    try {
      if (editingChannel) {
        await request(
          "admin",
          {
            action: "updateChannel",
            id: editingChannel.id,
            name: values.get("name"),
            description: values.get("description"),
          },
          admin,
        );
        setEditingChannel(null);
        done("Saluran diperbarui");
      } else {
        await request(
          "admin",
          {
            action: "channel",
            name: values.get("name"),
            description: values.get("description"),
          },
          admin,
        );
        setNewChannelInTab(false);
        done("Saluran berhasil dibuat");
      }
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePost(id: string) {
    setBusy(true);
    setError("");
    try {
      await request("admin", { action: "deletePost", id }, admin);
      setConfirmKey("");
      done("Pengumuman dihapus");
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteChannel(id: string) {
    setBusy(true);
    setError("");
    try {
      await request("admin", { action: "deleteChannel", id }, admin);
      setConfirmKey("");
      if (editingChannel?.id === id) setEditingChannel(null);
      done("Saluran dihapus");
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSetAdmin(id: string, value: boolean) {
    setBusy(true);
    setError("");
    try {
      await request("admin", { action: "setAdmin", id, value }, admin);
      setConfirmKey("");
      done(value ? "Hak admin diberikan" : "Hak admin dicabut");
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteComment(id: string) {
    setBusy(true);
    setError("");
    try {
      await request("admin", { action: "adminDeleteComment", id }, admin);
      setConfirmKey("");
      done("Komentar dihapus");
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleFlushQueue() {
    setBusy(true);
    setError("");
    try {
      const result = (await request("admin", { action: "flushQueue" }, admin)) as {
        processed?: number;
      };
      done(
        result.processed
          ? `${result.processed} notifikasi antrean diproses`
          : "Tidak ada antrean notifikasi yang menunggu",
      );
      await loadOverview();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const allPosts = overview?.posts ?? [];
  const allChannels = overview?.channels ?? [];
  const allMembers = overview?.members ?? [];
  const allComments = overview?.comments ?? [];

  const filteredAdminPosts = allPosts.filter((p) => {
    const q = postFilter.trim().toLowerCase();
    if (!q) return true;
    return `${p.title} ${p.text} ${p.channelName}`.toLowerCase().includes(q);
  });

  const filteredMembers = allMembers.filter((m) => {
    const q = memberFilter.trim().toLowerCase();
    if (!q) return true;
    return `${m.fullName} ${m.email} ${m.unit} ${m.roleTitle} ${m.identityNumber}`
      .toLowerCase()
      .includes(q);
  });

  const modalTitle = !admin
    ? "Akses admin"
    : tab === "compose"
      ? editingPost
        ? "Edit pengumuman"
        : create
          ? "Buat saluran"
          : "Panel Admin"
      : "Panel Admin";

  return (
    <Modal title={modalTitle} close={close} wide={!!admin}>
      {admin && (
        <div className="adminTabs" role="tablist" aria-label="Menu Admin">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "compose"}
            className={tab === "compose" ? "active" : ""}
            onClick={() => {
              setTab("compose");
              setError("");
            }}
          >
            <Plus size={15} />
            {editingPost ? "Edit" : "Terbitkan"}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "posts"}
            className={tab === "posts" ? "active" : ""}
            onClick={() => {
              setTab("posts");
              setError("");
              void loadOverview();
            }}
          >
            <FileText size={15} />
            Pengumuman
            {overview && <span>{overview.stats.posts}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "channels"}
            className={tab === "channels" ? "active" : ""}
            onClick={() => {
              setTab("channels");
              setError("");
              void loadOverview();
            }}
          >
            <Radio size={15} />
            Saluran
            {overview && <span>{overview.stats.channels}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "members"}
            className={tab === "members" ? "active" : ""}
            onClick={() => {
              setTab("members");
              setError("");
              void loadOverview();
            }}
          >
            <Users size={15} />
            Anggota
            {overview && <span>{overview.stats.members}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "comments"}
            className={tab === "comments" ? "active" : ""}
            onClick={() => {
              setTab("comments");
              setError("");
              void loadOverview();
            }}
          >
            <MessageSquare size={15} />
            Komentar
            {overview && <span>{overview.stats.comments}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "overview"}
            className={tab === "overview" ? "active" : ""}
            onClick={() => {
              setTab("overview");
              setError("");
              void loadOverview();
            }}
          >
            <BarChart3 size={15} />
            Ringkasan
          </button>
        </div>
      )}

      {error && <p role="alert">{error}</p>}

      {(!admin || tab === "compose") && (
        <form
          key={!admin ? "login" : editingPost ? `edit-${editingPost.id}` : create ? "ch" : "pub"}
          onSubmit={submitCompose}
        >
          {!admin ? (
            <>
              <p>Hanya admin yang dapat mengelola saluran, anggota, dan pengumuman.</p>
              <label>
                Kunci admin
                <input required name="key" type="password" placeholder="Masukkan kunci admin" />
              </label>
            </>
          ) : create ? (
            <>
              <label>
                Nama saluran
                <input required name="name" maxLength={38} />
              </label>
              <label>
                Deskripsi
                <input required name="description" maxLength={80} />
              </label>
            </>
          ) : (
            <>
              <label>
                Saluran
                <select value={activeChannel} onChange={(e) => setSelectedChannel(e.target.value)}>
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Judul
                <input
                  required
                  name="title"
                  maxLength={80}
                  defaultValue={editingPost?.title ?? ""}
                />
              </label>
              <label>
                Isi pengumuman
                <textarea
                  name="text"
                  required
                  maxLength={3000}
                  rows={5}
                  defaultValue={editingPost?.text ?? ""}
                />
              </label>
              {editingPost?.image && !removePostImage && (
                <div className="adminImagePreview">
                  <img src={editingPost.image} alt={editingPost.title} />
                  <button
                    type="button"
                    className="miniGhost dangerText"
                    onClick={() => setRemovePostImage(true)}
                  >
                    <Trash2 size={14} />
                    Hapus gambar saat ini
                  </button>
                </div>
              )}
              {removePostImage && (
                <div className="row">
                  <small>Gambar saat ini akan dihapus saat disimpan.</small>
                  <button
                    type="button"
                    className="miniGhost"
                    onClick={() => setRemovePostImage(false)}
                  >
                    Urungkan
                  </button>
                </div>
              )}
              {auth && (
                <label>
                  {editingPost
                    ? "Ganti gambar opsional · Maksimal 2 MB"
                    : "Gambar opsional · Maksimal 2 MB"}
                  <input type="file" name="image" accept="image/png,image/jpeg,image/webp" />
                </label>
              )}
              <label>
                Penerima
                <select
                  name="audience"
                  defaultValue={editingPost ? (editingPost.broadcast ? "all" : "followers") : "all"}
                >
                  <option value="all">Semua anggota</option>
                  <option value="followers">Pengikut saluran</option>
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  name="important"
                  defaultChecked={editingPost?.important ?? false}
                />{" "}
                Tandai penting
              </label>
              {!editingPost && (
                <label>
                  <input type="checkbox" name="notify" defaultChecked /> Kirim notifikasi push
                </label>
              )}
            </>
          )}
          <button className="primary" disabled={busy} type="submit">
            {!admin
              ? "Masuk"
              : editingPost
                ? busy
                  ? "Menyimpan…"
                  : "Simpan perubahan"
                : create
                  ? "Buat saluran"
                  : "Terbitkan"}
          </button>
          {admin && (
            <div className="row">
              {editingPost ? (
                <button
                  type="button"
                  className="blue"
                  onClick={() => {
                    setEditingPost(null);
                    setRemovePostImage(false);
                  }}
                >
                  Batal edit
                </button>
              ) : (
                (!create || channels.length > 0) && (
                  <button
                    type="button"
                    className="blue"
                    onClick={() => {
                      setError("");
                      setCreateChannelMode(!create);
                    }}
                  >
                    {create ? "Kembali" : "Buat saluran baru"}
                  </button>
                )
              )}
              {!auth && (
                <button
                  type="button"
                  onClick={() => {
                    setAdmin("");
                    close();
                  }}
                >
                  Keluar admin
                </button>
              )}
            </div>
          )}
        </form>
      )}

      {admin && tab === "posts" && (
        <div className="adminSection">
          <div className="adminToolbar">
            <div className="adminSearch">
              <Search size={16} />
              <input
                type="search"
                placeholder="Cari pengumuman atau saluran…"
                aria-label="Cari pengumuman admin"
                value={postFilter}
                onChange={(e) => setPostFilter(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="miniPrimary"
              onClick={() => {
                setEditingPost(null);
                setCreateChannelMode(false);
                setTab("compose");
              }}
            >
              <Plus size={14} />
              Baru
            </button>
          </div>
          {loadingOverview && !overview ? (
            <p className="commentsEmpty">Memuat daftar pengumuman…</p>
          ) : filteredAdminPosts.length === 0 ? (
            <p className="commentsEmpty">Tidak ada pengumuman yang cocok.</p>
          ) : (
            <div className="adminList">
              {filteredAdminPosts.map((p) => {
                const delKey = `post:${p.id}`;
                return (
                  <div className="adminItem" key={p.id}>
                    <div className="adminItemHead">
                      <div>
                        <strong>{p.title || "(Tanpa judul)"}</strong>
                        <div className="adminBadges">
                          <span className="pill">{p.channelName}</span>
                          {p.important && (
                            <span className="pill warn">
                              <Pin size={11} />
                              Penting
                            </span>
                          )}
                          <span className="pill">
                            {p.broadcast ? <Globe2 size={11} /> : <Users size={11} />}
                            {p.broadcast ? "Semua anggota" : "Pengikut"}
                          </span>
                        </div>
                      </div>
                    </div>
                    <p className="adminSnippet">{p.text}</p>
                    <small>
                      {when(p.time)}
                      {p.editedAt ? " · diedit" : ""} · {p.readers} pembaca · {p.commentCount}{" "}
                      komentar
                    </small>
                    <div className="adminRowActions">
                      <button
                        type="button"
                        className="miniGhost"
                        onClick={() => {
                          close();
                          go(`post/${p.id}`);
                        }}
                      >
                        <ExternalLink size={13} />
                        Lihat
                      </button>
                      <button
                        type="button"
                        className="miniGhost"
                        onClick={() => {
                          setEditingPost(p);
                          setSelectedChannel(p.channelId);
                          setRemovePostImage(false);
                          setTab("compose");
                        }}
                      >
                        <Pencil size={13} />
                        Edit
                      </button>
                      {confirmKey === delKey ? (
                        <>
                          <button
                            type="button"
                            className="miniDanger"
                            disabled={busy}
                            onClick={() => void handleDeletePost(p.id)}
                          >
                            Ya, hapus
                          </button>
                          <button
                            type="button"
                            className="miniGhost"
                            disabled={busy}
                            onClick={() => setConfirmKey("")}
                          >
                            Batal
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="miniGhost dangerText"
                          onClick={() => setConfirmKey(delKey)}
                        >
                          <Trash2 size={13} />
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {admin && tab === "channels" && (
        <div className="adminSection">
          <div className="row">
            <strong>Daftar saluran ({allChannels.length})</strong>
            <button
              type="button"
              className="miniPrimary"
              onClick={() => {
                setEditingChannel(null);
                setNewChannelInTab((v) => !v);
              }}
            >
              <Plus size={14} />
              Saluran baru
            </button>
          </div>
          {(newChannelInTab || editingChannel) && (
            <form
              className="adminInlineForm"
              key={editingChannel ? `ch-${editingChannel.id}` : "ch-new"}
              onSubmit={submitChannelForm}
            >
              <strong>{editingChannel ? "Edit saluran" : "Buat saluran baru"}</strong>
              <label>
                Nama saluran
                <input
                  required
                  name="name"
                  maxLength={38}
                  defaultValue={editingChannel?.name ?? ""}
                />
              </label>
              <label>
                Deskripsi
                <input
                  required
                  name="description"
                  maxLength={80}
                  defaultValue={editingChannel?.description ?? ""}
                />
              </label>
              <div className="adminRowActions">
                <button type="submit" className="miniPrimary" disabled={busy}>
                  {editingChannel ? "Simpan saluran" : "Buat saluran"}
                </button>
                <button
                  type="button"
                  className="miniGhost"
                  onClick={() => {
                    setEditingChannel(null);
                    setNewChannelInTab(false);
                  }}
                >
                  Batal
                </button>
              </div>
            </form>
          )}
          <div className="adminList">
            {allChannels.map((c) => {
              const delKey = `ch:${c.id}`;
              return (
                <div className="adminItem" key={c.id}>
                  <strong>{c.name}</strong>
                  <p className="adminSnippet">{c.description}</p>
                  <small>
                    {c.followers} pengikut · {c.postCount} pengumuman
                  </small>
                  <div className="adminRowActions">
                    <button
                      type="button"
                      className="miniGhost"
                      onClick={() => {
                        setNewChannelInTab(false);
                        setEditingChannel(c);
                      }}
                    >
                      <Pencil size={13} />
                      Edit
                    </button>
                    {confirmKey === delKey ? (
                      <>
                        <button
                          type="button"
                          className="miniDanger"
                          disabled={busy}
                          onClick={() => void handleDeleteChannel(c.id)}
                        >
                          Hapus saluran &amp; {c.postCount} post
                        </button>
                        <button
                          type="button"
                          className="miniGhost"
                          disabled={busy}
                          onClick={() => setConfirmKey("")}
                        >
                          Batal
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="miniGhost dangerText"
                        onClick={() => setConfirmKey(delKey)}
                      >
                        <Trash2 size={13} />
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {admin && tab === "members" && (
        <div className="adminSection">
          <div className="adminSearch">
            <Search size={16} />
            <input
              type="search"
              placeholder="Cari nama, email, NIS/NIP, atau unit…"
              aria-label="Cari anggota"
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
            />
          </div>
          {loadingOverview && !overview ? (
            <p className="commentsEmpty">Memuat daftar anggota…</p>
          ) : filteredMembers.length === 0 ? (
            <p className="commentsEmpty">Tidak ada anggota yang cocok.</p>
          ) : (
            <div className="adminList">
              {filteredMembers.map((m) => {
                const roleKey = `role:${m.id}`;
                const details = [m.roleTitle, m.unit, m.identityNumber, m.phone]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <div className="adminItem" key={m.id}>
                    <div className="adminMemberHead">
                      <MemberAvatar name={m.fullName || m.email} avatar={m.avatar} />
                      <div className="adminMemberInfo">
                        <div className="commentMeta">
                          <strong>{m.fullName || m.email}</strong>
                          {m.isAdmin && <span className="roleTag">Admin</span>}
                          {m.isSelf && <span className="pill">Anda</span>}
                        </div>
                        {m.fullName && <small>{m.email}</small>}
                        {details && <small>{details}</small>}
                        <small>{m.devices} perangkat push terdaftar</small>
                      </div>
                    </div>
                    {auth && !m.isSelf && (
                      <div className="adminRowActions">
                        {confirmKey === roleKey ? (
                          <>
                            <button
                              type="button"
                              className={m.isAdmin ? "miniDanger" : "miniPrimary"}
                              disabled={busy}
                              onClick={() => void handleSetAdmin(m.id, !m.isAdmin)}
                            >
                              {m.isAdmin ? "Ya, cabut admin" : "Ya, jadikan admin"}
                            </button>
                            <button
                              type="button"
                              className="miniGhost"
                              disabled={busy}
                              onClick={() => setConfirmKey("")}
                            >
                              Batal
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className={`miniGhost${m.isAdmin ? " dangerText" : ""}`}
                            onClick={() => setConfirmKey(roleKey)}
                          >
                            {m.isAdmin ? <ShieldOff size={13} /> : <Shield size={13} />}
                            {m.isAdmin ? "Cabut admin" : "Jadikan admin"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {admin && tab === "comments" && (
        <div className="adminSection">
          {loadingOverview && !overview ? (
            <p className="commentsEmpty">Memuat komentar…</p>
          ) : allComments.length === 0 ? (
            <p className="commentsEmpty">Belum ada komentar dari anggota.</p>
          ) : (
            <div className="adminList">
              {allComments.map((cm) => {
                const delKey = `cm:${cm.id}`;
                return (
                  <div className="adminItem" key={cm.id}>
                    <div className="adminMemberHead">
                      <MemberAvatar name={cm.authorName} avatar={cm.authorAvatar} />
                      <div className="adminMemberInfo">
                        <div className="commentMeta">
                          <strong>{cm.authorName}</strong>
                          <span className="commentTime">
                            {when(cm.time)}
                            {cm.edited ? " · diedit" : ""}
                          </span>
                        </div>
                        <small>
                          Pada: {cm.postTitle} ({cm.channelName})
                        </small>
                      </div>
                    </div>
                    <p className="commentText">{cm.text}</p>
                    <div className="adminRowActions">
                      <button
                        type="button"
                        className="miniGhost"
                        onClick={() => {
                          close();
                          go(`post/${cm.postId}`);
                        }}
                      >
                        <ExternalLink size={13} />
                        Buka pengumuman
                      </button>
                      {confirmKey === delKey ? (
                        <>
                          <button
                            type="button"
                            className="miniDanger"
                            disabled={busy}
                            onClick={() => void handleDeleteComment(cm.id)}
                          >
                            Ya, hapus
                          </button>
                          <button
                            type="button"
                            className="miniGhost"
                            disabled={busy}
                            onClick={() => setConfirmKey("")}
                          >
                            Batal
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="miniGhost dangerText"
                          onClick={() => setConfirmKey(delKey)}
                        >
                          <Trash2 size={13} />
                          Hapus komentar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {admin && tab === "overview" && (
        <div className="adminSection">
          {loadingOverview && !overview ? (
            <p className="commentsEmpty">Memuat ringkasan sistem…</p>
          ) : overview ? (
            <>
              <div className="statGrid">
                <div className="statCard">
                  <span>Pengumuman</span>
                  <strong>{overview.stats.posts}</strong>
                </div>
                <div className="statCard">
                  <span>Saluran</span>
                  <strong>{overview.stats.channels}</strong>
                </div>
                <div className="statCard">
                  <span>Anggota</span>
                  <strong>{overview.stats.members}</strong>
                </div>
                <div className="statCard">
                  <span>Administrator</span>
                  <strong>{overview.stats.admins}</strong>
                </div>
                <div className="statCard">
                  <span>Perangkat Push</span>
                  <strong>{overview.stats.devices}</strong>
                </div>
                <div className="statCard">
                  <span>Komentar</span>
                  <strong>{overview.stats.comments}</strong>
                </div>
              </div>
              <div className="diagList">
                <div className="diagRow">
                  <span>Antrean notifikasi menunggu</span>
                  <strong>{overview.stats.pendingQueue}</strong>
                </div>
              </div>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => void handleFlushQueue()}
              >
                <BellRing size={16} />
                Proses antrean push sekarang
              </button>
              <button
                type="button"
                className="blue"
                disabled={loadingOverview}
                onClick={() => void loadOverview()}
              >
                <RefreshCw size={15} />
                Muat ulang statistik
              </button>
            </>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
