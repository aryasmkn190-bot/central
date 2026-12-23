import {
  Bookmark,
  CheckCheck,
  Ellipsis,
  Globe2,
  Pin,
  Share2,
  SmilePlus,
  Users,
} from "lucide-react";
import { useState } from "react";
import { shareUrl } from "./client";
import { type Channel, type Post, type Reaction, reactions } from "./model";
import { Logo, Modal, Name, when } from "./ui";

type Props = {
  post: Post;
  channel: Channel;
  admin: boolean;
  act: (action: string, id: string, value?: unknown, message?: string) => void;
  go: (view: string) => void;
  toast: (text: string) => void;
};
export function PostCard({ post: p, channel: c, act, go, toast, admin }: Props) {
  const [dialog, setDialog] = useState("");
  const close = () => setDialog("");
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
  return (
    <article className="card post">
      <div className="posthead">
        <button type="button" className="identity" onClick={() => go(`channel/${c.id}`)}>
          <Logo channel={c} />
          <span>
            <Name channel={c} />
            <small>
              {when(p.time)} <span>·</span>{" "}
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
          aria-label="Perbesar foto Pulau Padar"
          onClick={() => setDialog("foto")}
        >
          <img src={p.image} alt="Perbukitan hijau dan teluk di Pulau Padar" />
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
          </div>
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
        <Modal title="Pulau Padar" close={close}>
          <img className="full" src={p.image ?? ""} alt="Pulau Padar" />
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
