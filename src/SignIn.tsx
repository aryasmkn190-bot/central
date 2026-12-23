import { type FormEvent, useEffect, useState } from "react";
import { auth } from "./auth";

export function SignIn() {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));
  useEffect(() => {
    if (retryAt <= Date.now()) return;
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= retryAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);
  function cooldown() {
    const time = Date.now();
    setNow(time);
    setRetryAt(time + 60000);
  }
  async function authenticate(code?: string) {
    if (!auth || busy || (!code && remaining)) return;
    setBusy(true);
    setError("");
    try {
      const result = code
        ? await auth.verifyOtp({ email, token: code, type: "email" })
        : await auth.signInWithOtp({ email });
      if (result.error?.status === 429) {
        cooldown();
        setError("Terlalu banyak percobaan. Tunggu sebelum mencoba lagi.");
        return;
      }
      if (result.error) throw result.error;
      if (code) {
        const trimmedName = fullName.trim().slice(0, 80);
        if (trimmedName) {
          await auth.updateUser({
            data: { full_name: trimmedName, profile_completed: true },
          });
        }
      } else {
        cooldown();
        setSent(true);
      }
    } catch {
      setError(
        code
          ? "Kode tidak valid atau sudah kedaluwarsa."
          : "Kode belum terkirim. Periksa alamat email atau coba lagi nanti.",
      );
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void authenticate(
      sent ? String(new FormData(event.currentTarget).get("code")).trim() : undefined,
    );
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
          <>
            <label>
              Kode verifikasi
              <input
                key={retryAt}
                maxLength={10}
                required
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6,10}"
              />
            </label>
            <label>
              Nama lengkap (opsional untuk akun baru)
              <input
                maxLength={80}
                name="fullName"
                autoComplete="name"
                placeholder="Nama lengkap Anda"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </label>
          </>
        ) : (
          <label>
            Alamat email
            <input
              key="email"
              required
              type="email"
              disabled={busy}
              autoComplete="email"
              placeholder="nama@contoh.id"
              value={email}
              onChange={(e) => setEmail(e.target.value.trim())}
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy || (!sent && remaining > 0)} type="submit">
          {busy
            ? "Memproses…"
            : sent
              ? "Masuk"
              : remaining
                ? `Kirim kode (${remaining} dtk)`
                : "Kirim kode"}
        </button>
        {sent && (
          <>
            <button
              className="blue"
              type="button"
              disabled={busy || remaining > 0}
              onClick={() => void authenticate()}
            >
              {remaining ? `Kirim ulang dalam ${remaining} dtk` : "Kirim ulang kode"}
            </button>
            <button
              disabled={busy}
              className="blue"
              type="button"
              onClick={() => {
                setSent(false);
                setError("");
              }}
            >
              Kembali ke alamat email
            </button>
          </>
        )}
      </form>
    </main>
  );
}
