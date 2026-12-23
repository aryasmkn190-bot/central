import {
  Bookmark,
  CheckCheck,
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
import { request, shareUrl } from "./client";
import { type Channel, type Comment, type Post, type Reaction, reactions } from "./model";
import { profileInitials } from "./profile";
import { Logo, Modal, Name, when } from "./ui";

type Props = {
  post: Post;
  channel: Channel;
  admin: boolean;
  adminKey?: string;
  isDetail?: boolean;
  act: (action: string, id: string, value?: unknown, message?: string) => void;
  refresh: () => Promise<void> | void;
  onEditPost?: (post: Post) => void;
  go: (view: string) => void;
  toast: (text: string) => void;
};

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
  refresh,
  onEditPost,
  go,
  toast,
  admin,
  adminKey,
  isDetail = false,
}: Props) {
  const [dialog, setDialog] = useState("");
  const [commentsOpen, setCommentsOpen] = useState(isDetail);
  const [commentText, setCommentText] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [editingText, setEditingText] = useState("");
  const [confirmDeleteCommentId, setConfirmDeleteCommentId] = useState("");
  const [deletingPost, setDeletingPost] = useState(false);

  const close = () => setDialog("");
  const comments = p.comments ?? [];
  const commentCount = p.commentCount ?? comments.length;
  const showComments = isDetail || commentsOpen;

  const react = (r: Reaction) => {
    act("react", p.id, p.reaction === r ? null : r);
    close();
  };
  const save = () =>
    act("save", p.id, !p.saved, p.saved ? "Dihapus dari tersimpan" : "Postingan disimpan");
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
    setCommentBusy(true);
    try {
      await request("action", { action: "comment", id: p.id, text: trimmed });
      setCommentText("");
      setCommentsOpen(true);
      await refresh();
      toast("Komentar ditambahkan");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setCommentBusy(false);
    }
  }

  async function submitEditComment(comment: Comment) {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    setCommentBusy(true);
    try {
      await request("action", { action: "updateComment", id: comment.id, text: trimmed });
      setEditingId("");
      setEditingText("");
      await refresh();
      toast("Komentar diperbarui");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setCommentBusy(false);
    }
  }

  async function removeComment(comment: Comment) {
    setCommentBusy(true);
    try {
      if (comment.mine) {
        await request("action", { action: "deleteComment", id: comment.id });
      } else {
        await request("admin", { action: "adminDeleteComment", id: comment.id }, adminKey);
      }
      setConfirmDeleteCommentId("");
      await refresh();
      toast("Komentar dihapus");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setCommentBusy(false);
    }
  }

  async function removePost() {
    setDeletingPost(true);
    try {
      await request("admin", { action: "deletePost", id: p.id }, adminKey);
      close();
      await refresh();
      toast("Pengumuman dihapus");
      if (isDetail) go("home");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setDeletingPost(false);
    }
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
              className="reaction"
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
          onClick={() => setCommentsOpen((prev) => !prev)}
        >
          <MessageCircle size={17} />
          {commentCount > 0 && <span>{commentCount}</span>}
        </button>
        <div className="spacer" />
        <button
          type="button"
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
                  <div className="commentItem" key={cm.id}>
                    <CommentAvatar name={cm.authorName} avatar={cm.authorAvatar} />
                    <div className="commentBody">
                      <div className="commentMeta">
                        <span className="commentAuthor">{cm.authorName}</span>
                        {cm.isAdmin && <span className="roleTag">Admin</span>}
                        <span className="commentTime">
                          {when(cm.time)}
                          {cm.edited ? " · diedit" : ""}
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
                              disabled={commentBusy || !editingText.trim()}
                              onClick={() => void submitEditComment(cm)}
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              className="miniGhost"
                              disabled={commentBusy}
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
                      {!isEditing && (cm.mine || admin) && (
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
                                disabled={commentBusy}
                                onClick={() => void removeComment(cm)}
                              >
                                Ya, hapus
                              </button>
                              <button
                                type="button"
                                className="miniGhost"
                                disabled={commentBusy}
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
              disabled={commentBusy || !commentText.trim()}
            >
              <Send size={16} />
            </button>
          </form>
        </section>
      )}
      {dialog === "opsi" && (
        <Modal title="Opsi postingan" close={close}>
          <div className="options">
            <button
              type="button"
              onClick={() => {
                close();
                open();
              }}
            >
              Buka postingan
            </button>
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
          <button
            type="button"
            className="dangerBtn"
            disabled={deletingPost}
            onClick={() => void removePost()}
          >
            {deletingPost ? "Menghapus…" : "Ya, hapus pengumuman"}
          </button>
          <button type="button" className="secondary" disabled={deletingPost} onClick={close}>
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
    </article>
  );
}
