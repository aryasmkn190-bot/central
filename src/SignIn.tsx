import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  KeyRound,
  Loader2,
  Mail,
  MailCheck,
  Radio,
  RotateCw,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { auth } from "./auth";
import { isAndroidNative } from "./client";

export function SignIn() {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorTick, setErrorTick] = useState(0);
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

  function fail(message: string) {
    setError(message);
    setErrorTick((n) => n + 1);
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
        fail("Terlalu banyak percobaan. Tunggu sebelum mencoba lagi.");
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
      fail(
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

  if (isAndroidNative) {
    return (
      <main className="loginNative">
        <section className="loginHero">
          <div className="heroOrb heroOrbOne" aria-hidden="true" />
          <div className="heroOrb heroOrbTwo" aria-hidden="true" />
          <div className="heroArc heroArcOne" aria-hidden="true" />
          <div className="heroArc heroArcTwo" aria-hidden="true" />

          <div className="heroInner">
            <div className="heroTopRow">
              <div className="heroBrand">
                <span className="heroLogoTile">
                  <img src="/central.svg" alt="" />
                </span>
                <span>Central</span>
              </div>
              <span className="heroLivePill">
                <i aria-hidden="true" />
                {sent ? "Verifikasi OTP" : "Real-Time"}
              </span>
            </div>

            <div className="heroBody" key={sent ? "hero-otp" : "hero-email"}>
              {sent ? (
                <>
                  <div className="heroIconBadge" aria-hidden="true">
                    <MailCheck size={24} />
                  </div>
                  <h1>Periksa email Anda</h1>
                  <p>Kami telah mengirimkan kode verifikasi sekali pakai ke alamat email Anda.</p>
                  <div className="heroEmailChip">
                    <Mail size={14} />
                    <span>{email}</span>
                  </div>
                </>
              ) : (
                <>
                  <span className="heroEyebrow">
                    <Sparkles size={13} />
                    Pusat Informasi Resmi
                  </span>
                  <h1>Tetap terhubung di setiap pengumuman</h1>
                  <p>
                    Ikuti saluran aktif dan terima pembaruan penting langsung di perangkat Anda.
                  </p>
                  <div className="heroFeatures">
                    <span className="heroChip">
                      <BellRing size={13} />
                      Push Instan
                    </span>
                    <span className="heroChip">
                      <Radio size={13} />
                      Saluran Resmi
                    </span>
                    <span className="heroChip">
                      <ShieldCheck size={13} />
                      Login OTP
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          <svg
            className="heroCurve"
            viewBox="0 0 1440 165"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              className="heroWaveBack"
              d="M0,70 C270,150 540,5 860,72 C1130,128 1310,42 1440,68 L1440,165 L0,165 Z"
              fill="rgba(255,255,255,0.18)"
            />
            <path
              className="heroWaveMid"
              d="M0,104 C330,22 660,152 1020,88 C1230,52 1360,96 1440,86 L1440,165 L0,165 Z"
              fill="rgba(255,255,255,0.38)"
            />
            <path
              d="M0,118 C360,176 740,48 1130,110 C1285,134 1385,112 1440,94 L1440,165 L0,165 Z"
              fill="#f6f8fd"
            />
          </svg>
        </section>

        <section className="loginSheet">
          <div className="loginStepper" aria-hidden="true">
            <span className={`stepPill${!sent ? " active" : " done"}`}>1. Email</span>
            <span className={`stepLine${sent ? " filled" : ""}`} />
            <span className={`stepPill${sent ? " active" : ""}`}>2. Kode OTP</span>
          </div>

          <form
            className="loginNativeForm"
            onSubmit={submit}
            key={sent ? "form-otp" : "form-email"}
          >
            <div className="loginSheetHead">
              <h2>{sent ? "Masukkan kode verifikasi" : "Masuk atau daftar"}</h2>
              <small>
                {sent
                  ? "Masukkan 6–8 digit kode dari kotak masuk atau folder spam Anda."
                  : "Cukup gunakan email Anda — tanpa perlu mengingat kata sandi."}
              </small>
            </div>

            {sent ? (
              <>
                <label className="nativeField">
                  <span>Kode verifikasi</span>
                  <div className="inputBox otpBox">
                    <KeyRound size={18} className="fieldIcon" />
                    <input
                      key={retryAt}
                      maxLength={10}
                      required
                      name="code"
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      pattern="[0-9]{6,10}"
                      placeholder="••••••"
                    />
                  </div>
                </label>

                <label className="nativeField">
                  <span>Nama lengkap (opsional untuk akun baru)</span>
                  <div className="inputBox">
                    <UserRound size={18} className="fieldIcon" />
                    <input
                      maxLength={80}
                      name="fullName"
                      autoComplete="name"
                      placeholder="Nama lengkap Anda"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                </label>
              </>
            ) : (
              <label className="nativeField">
                <span>Alamat email</span>
                <div className="inputBox">
                  <Mail size={18} className="fieldIcon" />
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
                </div>
              </label>
            )}

            {error && (
              <p key={errorTick} role="alert" className="loginErrorBox">
                {error}
              </p>
            )}

            <button
              className="primaryNative"
              disabled={busy || (!sent && remaining > 0)}
              type="submit"
            >
              {busy ? (
                <>
                  <Loader2 size={18} className="spin" />
                  <span>Memproses…</span>
                </>
              ) : sent ? (
                <>
                  <span>Masuk</span>
                  <ArrowRight size={18} className="ctaArrow" />
                </>
              ) : remaining ? (
                <span>Kirim kode ({remaining} dtk)</span>
              ) : (
                <>
                  <span>Kirim kode</span>
                  <ArrowRight size={18} className="ctaArrow" />
                </>
              )}
            </button>

            {sent && (
              <div className="nativeSecondaryActions">
                <button
                  className="ghostNative"
                  type="button"
                  disabled={busy || remaining > 0}
                  onClick={() => void authenticate()}
                >
                  <RotateCw size={15} />
                  {remaining ? `Kirim ulang dalam ${remaining} dtk` : "Kirim ulang kode"}
                </button>
                <button
                  disabled={busy}
                  className="linkNative"
                  type="button"
                  onClick={() => {
                    setSent(false);
                    setError("");
                  }}
                >
                  <ArrowLeft size={15} />
                  Kembali ke alamat email
                </button>
              </div>
            )}
          </form>

          <a
            className="privacyLink"
            href="https://central.bergerak.space/privacy"
            target="_blank"
            rel="noopener noreferrer"
          >
            Kebijakan Privasi
          </a>
          <footer className="loginTrust">
            <ShieldCheck size={15} />
            <span>Autentikasi aman melalui verifikasi email OTP</span>
          </footer>
        </section>
      </main>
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
      <a
        className="privacyLink"
        href="https://central.bergerak.space/privacy"
        target="_blank"
        rel="noopener noreferrer"
      >
        Kebijakan Privasi
      </a>
    </main>
  );
}
