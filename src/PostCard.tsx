import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  Check,
  CheckCheck,
  ClipboardCheck,
  Ellipsis,
  Globe2,
  MessageCircle,
  Pencil,
  Pin,
  Send,
  Share2,
  SmilePlus,
  Trash2,
  Users,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import { shareUrl, triggerHaptic } from "./client";
import { type Channel, type Comment, type Post, type Reaction, reactions } from "./model";
import { profileInitials } from "./profile";
import { Logo, Modal, Name, when } from "./ui";

type Props = {
  post: Post;
  channel: Channel;
  admin: boolean;
  isDetail?: boolean;
  variant?: "default" | "stitch" | "stitch-unread" | "stitch-detail";
  act: (action: string, id: string, value?: unknown, message?: string) => void;
  onAddComment: (postId: string, text: string) => Promise<void>;
  onEditComment: (postId: string, comment: Comment, text: string) => Promise<void>;
  onDeleteComment: (postId: string, comment: Comment) => Promise<void>;
  onDeletePost: (post: Post) => Promise<void>;
  onEditPost?: (post: Post) => void;
  go: (view: string) => void;
  toast: (text: string) => void;
};

export function channelInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.trim().slice(0, 1).toUpperCase() || "C";
}

export function channelTone(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) % 3;
  return hash === 0 ? "tone1" : hash === 1 ? "tone2" : "tone3";
}

function CommentAvatar({ name, avatar }: { name: string; avatar: string | null }) {
  if (avatar) return <img className="commentAvatar" src={avatar} alt="" />;
  return (
    <span className="commentAvatarBadge" aria-hidden="true">
      {profileInitials(name)}
    </span>
  );
}

export function PostCard({
  post: p,
  channel: c,
  act,
  onAddComment,
  onEditComment,
  onDeleteComment,
  onDeletePost,
  onEditPost,
  go,
  toast,
  admin,
  isDetail = false,
  variant = "default",
}: Props) {
  const [dialog, setDialog] = useState("");
  const [commentsOpen, setCommentsOpen] = useState(isDetail);
  const [commentText, setCommentText] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editingText, setEditingText] = useState("");
  const [confirmDeleteCommentId, setConfirmDeleteCommentId] = useState("");
  const [poppedReaction, setPoppedReaction] = useState<Reaction | null>(null);
  const [savePop, setSavePop] = useState(false);

  const close = () => setDialog("");
  const comments = p.comments ?? [];
  const commentCount = p.commentCount ?? comments.length;
  const showComments = isDetail || commentsOpen;

  const react = (r: Reaction) => {
    const next = p.reaction === r ? null : r;
    if (next) {
      setPoppedReaction(next);
      window.setTimeout(() => setPoppedReaction((curr) => (curr === next ? null : curr)), 320);
    }
    act("react", p.id, next);
    close();
  };
  const save = () => {
    setSavePop(true);
    window.setTimeout(() => setSavePop(false), 300);
    act("save", p.id, !p.saved, p.saved ? "Dihapus dari tersimpan" : "Postingan disimpan");
  };
  const read = () => {
    act("read", p.id, undefined, "Ditandai sudah dibaca");
    close();
  };
  const open = () => go(`post/${p.id}`);
  const url = shareUrl(p.id);

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed) return;
    setCommentText("");
    setCommentsOpen(true);
    try {
      await onAddComment(p.id, trimmed);
    } catch {
      setCommentText((curr) => curr || trimmed);
    }
  }

  async function submitEditComment(comment: Comment) {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    setEditingId("");
    setEditingText("");
    await onEditComment(p.id, comment, trimmed);
  }

  async function removeComment(comment: Comment) {
    setConfirmDeleteCommentId("");
    await onDeleteComment(p.id, comment);
  }

  async function removePost() {
    close();
    if (isDetail) go("home");
    await onDeletePost(p);
  }

  const modals = (
    <>
      {dialog === "opsi" && (
        <Modal title="Opsi postingan" close={close}>
          <div className="options">
            {!isDetail && (
              <button
                type="button"
                onClick={() => {
                  close();
                  open();
                }}
              >
                Buka postingan
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                close();
                setCommentsOpen(true);
              }}
            >
              Lihat komentar ({commentCount})
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                go(`channel/${c.id}`);
              }}
            >
              Lihat saluran
            </button>
            <button
              type="button"
              onClick={() => {
                act("follow", c.id, !c.followed);
                close();
              }}
            >
              {c.followed ? "Berhenti mengikuti" : "Ikuti saluran"}
            </button>
            <button
              type="button"
              onClick={() => {
                save();
                close();
              }}
            >
              {p.saved ? "Batal simpan" : "Simpan"}
            </button>
            {admin && onEditPost && (
              <button
                type="button"
                className="blue"
                onClick={() => {
                  close();
                  onEditPost(p);
                }}
              >
                <Pencil size={16} />
                Edit pengumuman
              </button>
            )}
            {admin && (
              <button type="button" className="dangerText" onClick={() => setDialog("hapus")}>
                <Trash2 size={16} />
                Hapus pengumuman
              </button>
            )}
          </div>
        </Modal>
      )}
      {dialog === "hapus" && (
        <Modal title="Hapus pengumuman?" close={close}>
          <p>
            Pengumuman <strong>{p.title || "ini"}</strong> beserta seluruh reaksi dan komentarnya
            akan dihapus secara permanen.
          </p>
          <button type="button" className="dangerBtn" onClick={() => void removePost()}>
            Ya, hapus pengumuman
          </button>
          <button type="button" className="secondary" onClick={close}>
            Batal
          </button>
        </Modal>
      )}
      {dialog === "reaksi" && (
        <Modal title="Pilih reaksi" close={close}>
          <div className="emojis">
            {reactions.map((r) => (
              <button key={r} type="button" onClick={() => react(r)}>
                {r}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {dialog === "foto" && (
        <Modal title={p.title} close={close}>
          <img className="full" src={p.image ?? ""} alt={p.title} />
        </Modal>
      )}
      {dialog === "bagikan" && (
        <Modal title="Bagikan postingan" close={close}>
          {!p.broadcast && <p>Hanya pengikut saluran ini yang dapat melihat postingan.</p>}
          <input
            aria-label="Tautan postingan"
            value={url}
            readOnly
            onFocus={(event) => event.target.select()}
          />
          <button
            type="button"
            className="primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                close();
                toast("Tautan disalin");
              } catch {
                setDialog("salin");
              }
            }}
          >
            Salin tautan
          </button>
          {typeof navigator.share === "function" && (
            <button
              type="button"
              className="blue"
              onClick={() => navigator.share({ url, title: p.title }).catch(() => {})}
            >
              Bagikan lewat aplikasi
            </button>
          )}
        </Modal>
      )}
      {dialog === "salin" && (
        <Modal title="Pilih dan salin tautan" close={close}>
          <input value={url} readOnly onFocus={(e) => e.target.select()} />
        </Modal>
      )}
    </>
  );

  if (variant === "stitch" || variant === "stitch-unread" || variant === "stitch-detail") {
    const topReactions = reactions
      .filter((r) => p.counts[r])
      .sort(
        (a, b) =>
          Number(b === p.reaction) - Number(a === p.reaction) ||
          (p.counts[b] ?? 0) - (p.counts[a] ?? 0),
      )
      .slice(0, 3);

    const stitchComments = (
      <section
        className={`stCommentsSection${variant === "stitch-detail" ? " detail" : ""}`}
        aria-label="Komentar pengumuman"
      >
        <h3>Komentar ({commentCount})</h3>
        {comments.length === 0 ? (
          <p className="commentsEmpty">Belum ada komentar. Jadilah yang pertama berkomentar.</p>
        ) : (
          <div className="commentsList">
            {comments.map((cm) => {
              const isEditing = editingId === cm.id;
              const isConfirming = confirmDeleteCommentId === cm.id;
              return (
                <div className={`stCommentItem${cm.pending ? " commentPending" : ""}`} key={cm.id}>
                  <CommentAvatar name={cm.authorName} avatar={cm.authorAvatar} />
                  <div className="stCommentBubble">
                    <div className="stCommentTop">
                      <div className="stCommentAuthorWrap">
                        <span className="stCommentAuthor">{cm.authorName}</span>
                        {cm.isAdmin && <span className="stRoleChip">Admin</span>}
                      </div>
                      <span className="stCommentTime">
                        {cm.pending ? "Mengirim…" : when(cm.time)}
                        {!cm.pending && cm.edited ? " · diedit" : ""}
                      </span>
                    </div>
                    {cm.authorSubtitle && <span className="commentSub">{cm.authorSubtitle}</span>}
                    {isEditing ? (
                      <div className="commentEditBox">
                        <textarea
                          rows={2}
                          maxLength={1000}
                          aria-label="Edit komentar"
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                        />
                        <div className="commentActions">
                          <button
                            type="button"
                            className="miniPrimary"
                            disabled={!editingText.trim()}
                            onClick={() => void submitEditComment(cm)}
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            className="miniGhost"
                            onClick={() => {
                              setEditingId("");
                              setEditingText("");
                            }}
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="stCommentText">{cm.text}</p>
                    )}
                    {!isEditing && !cm.pending && (cm.mine || admin) && (
                      <div className="commentActions">
                        {cm.mine && (
                          <button
                            type="button"
                            className="miniGhost"
                            onClick={() => {
                              setConfirmDeleteCommentId("");
                              setEditingId(cm.id);
                              setEditingText(cm.text);
                            }}
                          >
                            <Pencil size={12} />
                            Edit
                          </button>
                        )}
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              className="miniDanger"
                              onClick={() => void removeComment(cm)}
                            >
                              Ya, hapus
                            </button>
                            <button
                              type="button"
                              className="miniGhost"
                              onClick={() => setConfirmDeleteCommentId("")}
                            >
                              Batal
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="miniGhost dangerText"
                            onClick={() => setConfirmDeleteCommentId(cm.id)}
                          >
                            <Trash2 size={12} />
                            Hapus
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <form className="stCommentComposer" onSubmit={submitComment}>
          <input
            type="text"
            maxLength={1000}
            placeholder="Tulis komentar…"
            aria-label="Tulis komentar"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
          />
          <button
            type="submit"
            className="stCommentSend"
            aria-label="Kirim komentar"
            disabled={!commentText.trim()}
          >
            <Send size={15} />
          </button>
        </form>
      </section>
    );

    const engagementRow = (
      <div className="stActionRow">
        <div className="stActionLeft">
          {topReactions.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={r === p.reaction}
              className={`stReactPill${poppedReaction === r ? " popped" : ""}`}
              onClick={() => react(r)}
            >
              <span>{r}</span>
              <span>{p.counts[r]}</span>
            </button>
          ))}
          <button
            type="button"
            className="stSubtleIconBtn"
            aria-label="Pilih reaksi"
            onClick={() => setDialog("reaksi")}
          >
            <SmilePlus size={18} />
          </button>
          <button
            type="button"
            className={`stSubtleIconBtn${showComments ? " open" : ""}`}
            aria-label="Komentar"
            aria-expanded={showComments}
            onClick={() => {
              triggerHaptic("selection");
              setCommentsOpen((prev) => !prev);
            }}
          >
            <MessageCircle size={17} />
            {commentCount > 0 && <span>{commentCount}</span>}
          </button>
        </div>
        <div className="stActionRight">
          <button
            type="button"
            className={`stSubtleIconBtn${savePop ? " popped" : ""}`}
            aria-label={p.saved ? "Batal simpan" : "Simpan"}
            aria-pressed={p.saved}
            onClick={save}
          >
            <Bookmark size={18} fill={p.saved ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            className="stSubtleIconBtn"
            aria-label="Bagikan"
            onClick={() => setDialog("bagikan")}
          >
            <Share2 size={18} />
          </button>
        </div>
      </div>
    );

    const channelHeader = (
      <div className="stCardHead">
        <button type="button" className="stChannelIdentity" onClick={() => go(`channel/${c.id}`)}>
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
                  aria-label="Saluran terverifikasi"
                />
              )}
            </span>
            <span className="stMetaSub">
              <span>
                {when(p.time)}
                {p.editedAt ? " · diedit" : ""} • {p.broadcast ? "Publik" : "Saluran"}
              </span>
              {p.broadcast ? <Globe2 size={13} /> : <Users size={13} />}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="stIconBtn muted"
          aria-label="Opsi postingan"
          onClick={() => setDialog("opsi")}
        >
          <Ellipsis size={20} />
        </button>
      </div>
    );

    if (variant === "stitch-detail") {
      return (
        <>
          <header className="stHeader whiteBar">
            <div className="stDetailHeaderLeft">
              <button
                type="button"
                className="stIconBtn"
                aria-label="Kembali"
                onClick={() => go("home")}
              >
                <ArrowLeft size={21} />
              </button>
              <h1>Detail Pengumuman</h1>
            </div>
            <div className="stTopActions">
              <button
                type="button"
                className={`stIconBtn muted${savePop ? " popped" : ""}`}
                aria-label={p.saved ? "Batal simpan" : "Simpan"}
                aria-pressed={p.saved}
                onClick={save}
              >
                <Bookmark size={19} fill={p.saved ? "currentColor" : "none"} />
              </button>
              <button
                type="button"
                className="stIconBtn muted"
                aria-label="Bagikan"
                onClick={() => setDialog("bagikan")}
              >
                <Share2 size={19} />
              </button>
            </div>
          </header>

          <main className="stDetailBody">
            {channelHeader}

            <article className="stDetailArticle">
              {p.important && (
                <span className="stPriorityTag">
                  <Pin size={12} fill="currentColor" />
                  Pengumuman Penting
                </span>
              )}
              {p.title && <h2>{p.title}</h2>}
              {p.image && (
                <button
                  type="button"
                  className="stCardMedia"
                  aria-label="Perbesar gambar"
                  onClick={() => setDialog("foto")}
                >
                  <img src={p.image} alt={p.title} />
                </button>
              )}
              <p>{p.text}</p>
            </article>

            <div className="stDetailEngage">{engagementRow}</div>

            <section className="stReadBox" aria-label="Konfirmasi baca">
              <div className="stReadBoxRow">
                <ClipboardCheck size={20} />
                <p>
                  {c.followers > 0
                    ? `${p.readers.toLocaleString("id-ID")} dari ${c.followers.toLocaleString("id-ID")} anggota mengonfirmasi sudah membaca`
                    : `${p.readers.toLocaleString("id-ID")} anggota mengonfirmasi sudah membaca`}
                </p>
              </div>
              {p.seen ? (
                <button type="button" className="stSecondaryPill" disabled>
                  <Check size={16} />
                  Sudah Dikonfirmasi Membaca
                </button>
              ) : (
                <button type="button" className="stPrimaryPill" onClick={read}>
                  Konfirmasi Sudah Membaca
                </button>
              )}
            </section>

            {stitchComments}
          </main>
          {modals}
        </>
      );
    }

    if (variant === "stitch-unread") {
      return (
        <article className="stCard">
          {channelHeader}
          <button type="button" className="stUnreadContent" onClick={open}>
            {p.image && (
              <span className="stUnreadThumb">
                <img src={p.image} alt={p.title} />
              </span>
            )}
            <span className="stUnreadText">
              {p.important && (
                <span className="stPriorityTag">
                  <Pin size={11} fill="currentColor" />
                  Penting
                </span>
              )}
              {p.title && <span className="stCardTitle">{p.title}</span>}
              <span className="stCardText clamped">{p.text}</span>
            </span>
          </button>
          <footer>
            <button type="button" className="stSecondaryPill" onClick={read}>
              Konfirmasi Sudah Membaca
            </button>
          </footer>
          {modals}
        </article>
      );
    }

    return (
      <article className="stCard">
        {channelHeader}
        {p.important && (
          <span className="stPriorityTag">
            <Pin size={12} fill="currentColor" />
            Penting
          </span>
        )}
        {p.image && (
          <button
            type="button"
            className="stCardMedia"
            aria-label="Perbesar gambar"
            onClick={() => setDialog("foto")}
          >
            <img src={p.image} alt={p.title} />
          </button>
        )}
        <div className="stCardBody">
          {p.title && (
            <button type="button" className="stCardTitle" onClick={open}>
              {p.title}
            </button>
          )}
          <p className="stCardText">{p.text}</p>
        </div>
        {engagementRow}
        <footer className="stReadFooter">
          <span className="stReadMeta">{p.readers} anggota mengonfirmasi sudah membaca</span>
          {p.seen ? (
            <span className="stReadDonePill">
              <Check size={14} />
              Dibaca
            </span>
          ) : (
            <button type="button" className="stConfirmPill" onClick={read}>
              Konfirmasi
            </button>
          )}
        </footer>
        {showComments && stitchComments}
        {modals}
      </article>
    );
  }

  return (
    <article className="card post">
      <div className="posthead">
        <button type="button" className="identity" onClick={() => go(`channel/${c.id}`)}>
          <Logo channel={c} />
          <span>
            <Name channel={c} />
            <small>
              {when(p.time)}
              {p.editedAt ? " · diedit" : ""} <span>·</span>{" "}
              {p.broadcast ? <Globe2 size={13} /> : <Users size={13} />}
            </small>
          </span>
        </button>
        {p.important && (
          <span className="priority">
            <Pin size={13} fill="currentColor" />
            Penting
          </span>
        )}
        <button type="button" aria-label="Opsi postingan" onClick={() => setDialog("opsi")}>
          <Ellipsis />
        </button>
      </div>
      {p.title && (
        <button type="button" className="headline" onClick={open}>
          {p.title}
        </button>
      )}
      <p>{p.text}</p>
      {p.image && (
        <button
          className="media"
          type="button"
          aria-label="Perbesar gambar"
          onClick={() => setDialog("foto")}
        >
          <img src={p.image} alt={p.title} />
        </button>
      )}
      <div className="actions">
        {reactions
          .filter((r) => p.counts[r])
          .sort(
            (a, b) =>
              Number(b === p.reaction) - Number(a === p.reaction) ||
              (p.counts[b] ?? 0) - (p.counts[a] ?? 0),
          )
          .slice(0, 3)
          .map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={r === p.reaction}
              className={`reaction${poppedReaction === r ? " popped" : ""}`}
              onClick={() => react(r)}
            >
              <span>{r}</span>
              {p.counts[r]}
            </button>
          ))}
        <button
          type="button"
          className="more"
          aria-label="Pilih reaksi"
          onClick={() => setDialog("reaksi")}
        >
          <SmilePlus size={19} />
        </button>
        <button
          type="button"
          className={`reaction commentBtn${showComments ? " open" : ""}`}
          aria-label="Komentar"
          aria-expanded={showComments}
          onClick={() => {
            triggerHaptic("selection");
            setCommentsOpen((prev) => !prev);
          }}
        >
          <MessageCircle size={17} />
          {commentCount > 0 && <span>{commentCount}</span>}
        </button>
        <div className="spacer" />
        <button
          type="button"
          className={savePop ? "popped" : undefined}
          aria-label={p.saved ? "Batal simpan" : "Simpan"}
          aria-pressed={p.saved}
          onClick={save}
        >
          <Bookmark size={21} fill={p.saved ? "currentColor" : "none"} />
        </button>
        <button type="button" aria-label="Bagikan" onClick={() => setDialog("bagikan")}>
          <Share2 size={20} />
        </button>
      </div>
      {admin && <small>{p.readers} anggota mengonfirmasi sudah membaca</small>}
      {(p.important || !p.seen) && (
        <button type="button" className="read" disabled={p.seen} onClick={read}>
          <CheckCheck size={17} />
          {p.seen ? "Sudah dibaca" : "Tandai sudah dibaca"}
        </button>
      )}
      {showComments && (
        <section className="commentsSection" aria-label="Komentar pengumuman">
          <div className="commentsHeader">
            <strong>Komentar ({commentCount})</strong>
          </div>
          {comments.length === 0 ? (
            <p className="commentsEmpty">Belum ada komentar. Jadilah yang pertama berkomentar.</p>
          ) : (
            <div className="commentsList">
              {comments.map((cm) => {
                const isEditing = editingId === cm.id;
                const isConfirming = confirmDeleteCommentId === cm.id;
                return (
                  <div className={`commentItem${cm.pending ? " commentPending" : ""}`} key={cm.id}>
                    <CommentAvatar name={cm.authorName} avatar={cm.authorAvatar} />
                    <div className="commentBody">
                      <div className="commentMeta">
                        <span className="commentAuthor">{cm.authorName}</span>
                        {cm.isAdmin && <span className="roleTag">Admin</span>}
                        <span className="commentTime">
                          {cm.pending ? "Mengirim…" : when(cm.time)}
                          {!cm.pending && cm.edited ? " · diedit" : ""}
                        </span>
                      </div>
                      {cm.authorSubtitle && <span className="commentSub">{cm.authorSubtitle}</span>}
                      {isEditing ? (
                        <div className="commentEditBox">
                          <textarea
                            rows={2}
                            maxLength={1000}
                            aria-label="Edit komentar"
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                          />
                          <div className="commentActions">
                            <button
                              type="button"
                              className="miniPrimary"
                              disabled={!editingText.trim()}
                              onClick={() => void submitEditComment(cm)}
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              className="miniGhost"
                              onClick={() => {
                                setEditingId("");
                                setEditingText("");
                              }}
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="commentText">{cm.text}</p>
                      )}
                      {!isEditing && !cm.pending && (cm.mine || admin) && (
                        <div className="commentActions">
                          {cm.mine && (
                            <button
                              type="button"
                              className="miniGhost"
                              onClick={() => {
                                setConfirmDeleteCommentId("");
                                setEditingId(cm.id);
                                setEditingText(cm.text);
                              }}
                            >
                              <Pencil size={13} />
                              Edit
                            </button>
                          )}
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                className="miniDanger"
                                onClick={() => void removeComment(cm)}
                              >
                                Ya, hapus
                              </button>
                              <button
                                type="button"
                                className="miniGhost"
                                onClick={() => setConfirmDeleteCommentId("")}
                              >
                                Batal
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="miniGhost dangerText"
                              onClick={() => setConfirmDeleteCommentId(cm.id)}
                            >
                              <Trash2 size={13} />
                              Hapus
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <form className="commentForm" onSubmit={submitComment}>
            <input
              type="text"
              maxLength={1000}
              placeholder="Tulis komentar…"
              aria-label="Tulis komentar"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
            />
            <button
              type="submit"
              className="commentSubmit"
              aria-label="Kirim komentar"
              disabled={!commentText.trim()}
            >
              <Send size={16} />
            </button>
          </form>
        </section>
      )}
      {modals}
    </article>
  );
}
