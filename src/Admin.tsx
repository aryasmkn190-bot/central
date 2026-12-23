import { type FormEvent, useState } from "react";
import { auth } from "./auth";
import { request } from "./client";
import type { Channel } from "./model";
import { Modal } from "./ui";

type Props = {
  channels: Channel[];
  close: () => void;
  admin: string;
  setAdmin: (key: string) => void;
  done: (message: string) => void;
};
export function Admin({ channels, close, admin, setAdmin, done }: Props) {
  const [createMode, setCreate] = useState(false);
  const create = createMode || !channels.length;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(channels[0]?.id ?? "");
  const activeChannel = selected || channels[0]?.id || "";
  async function imageData(file: FormDataEntryValue | null) {
    if (!(file instanceof File) || !file.size) return undefined;
    if (file.size > 2097152) throw Error("Ukuran gambar maksimal 2 MB.");
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(Error("Gagal membaca gambar"));
      reader.readAsDataURL(file);
    });
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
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
          { action: "channel", name: values.get("name"), description: values.get("description") },
          admin,
        );
        setSelected(id);
        setCreate(false);
        done("Saluran berhasil dibuat");
      } else {
        await request(
          "admin",
          {
            action: "publish",
            title: values.get("title"),
            channelId: activeChannel,
            text: values.get("text"),
            image: await imageData(values.get("image")),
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
  return (
    <Modal
      title={!admin ? "Akses admin" : create ? "Buat saluran" : "Buat pengumuman"}
      close={close}
    >
      <form key={!admin ? "login" : create ? "channel" : "publish"} onSubmit={submit}>
        {!admin ? (
          <>
            <p>Hanya admin yang dapat membuat saluran dan menerbitkan pengumuman.</p>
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
              <select value={activeChannel} onChange={(e) => setSelected(e.target.value)}>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Judul
              <input required name="title" maxLength={80} />
            </label>
            <label>
              Isi pengumuman
              <textarea name="text" required maxLength={3000} rows={5} />
            </label>
            {auth && (
              <label>
                Gambar opsional · Maksimal 2 MB
                <input type="file" name="image" accept="image/png,image/jpeg,image/webp" />
              </label>
            )}
            <label>
              Penerima
              <select name="audience">
                <option value="all">Semua anggota</option>
                <option value="followers">Pengikut saluran</option>
              </select>
            </label>
            <label>
              <input type="checkbox" name="important" /> Tandai penting
            </label>
            <label>
              <input type="checkbox" name="notify" defaultChecked /> Kirim notifikasi push
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy} type="submit">
          {!admin ? "Masuk" : create ? "Buat saluran" : "Terbitkan"}
        </button>
        {admin && (
          <div className="row">
            {(!create || channels.length > 0) && (
              <button
                type="button"
                className="blue"
                onClick={() => {
                  setError("");
                  setCreate(!create);
                }}
              >
                {create ? "Kembali" : "Buat saluran baru"}
              </button>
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
    </Modal>
  );
}
