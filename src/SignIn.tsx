import { type FormEvent, useState } from "react";
import { auth } from "./auth";

export function SignIn() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth) return;
    setBusy(true);
    setError("");
    try {
      const result = sent
        ? await auth.verifyOtp({
            email,
            token: String(new FormData(event.currentTarget).get("code")).trim(),
            type: "email",
          })
        : await auth.signInWithOtp({ email });
      if (result.error) throw result.error;
      setSent(true);
    } catch {
      setError(
        sent
          ? "Kode tidak valid atau sudah kedaluwarsa."
          : "Kode belum terkirim. Periksa alamat email atau coba lagi nanti.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <form className="card" onSubmit={submit}>
        <div className="brand">
          <img src="/central.svg" alt="" />
          Central
        </div>
        <h1>{sent ? "Periksa email Anda" : "Masuk atau daftar"}</h1>
        <p>
          {sent
            ? `Masukkan kode yang dikirim ke ${email}.`
            : "Ikuti saluran dan terima pengumuman program di semua perangkat Anda."}
        </p>
        {sent ? (
          <label>
            Kode verifikasi
            <input
              key="otp"
              required
              name="code"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6,10}"
            />
          </label>
        ) : (
          <label>
            Alamat email
            <input
              key="email"
              required
              type="email"
              autoComplete="email"
              placeholder="nama@contoh.id"
              value={email}
              onChange={(e) => setEmail(e.target.value.trim())}
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy} type="submit">
          {busy ? "Memproses…" : sent ? "Masuk" : "Kirim kode"}
        </button>
        {sent && (
          <button
            className="blue"
            type="button"
            onClick={() => {
              setSent(false);
              setError("");
            }}
          >
            Kembali ke alamat email
          </button>
        )}
      </form>
    </main>
  );
}
