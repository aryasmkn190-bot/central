import { Check, ChevronLeft, Delete, Loader2, Mail, UserRound } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { auth } from "./auth";
import { isAndroidNative, triggerHaptic } from "./client";

function CentralMark({ sm = false }: { sm?: boolean }) {
  return (
    <span className={`stBrandCircle${sm ? " sm" : ""}`} aria-hidden="true">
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

export function SignIn() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [otpCode, setOtpCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorTick, setErrorTick] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const otpInputRef = useRef<HTMLInputElement>(null);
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
    if (!code && mode === "register" && !acceptedTerms) {
      fail("Centang persetujuan Kebijakan Privasi terlebih dahulu.");
      return;
    }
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
        triggerHaptic("success");
      } else {
        cooldown();
        setOtpCode("");
        setSent(true);
        triggerHaptic("light");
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
      sent
        ? (isAndroidNative ? otpCode : String(new FormData(event.currentTarget).get("code"))).trim()
        : undefined,
    );
  }

  function appendDigit(digit: string) {
    if (busy) return;
    triggerHaptic("light");
    setError("");
    setOtpCode((prev) => (prev.length >= 8 ? prev : `${prev}${digit}`));
  }

  function backspaceDigit() {
    if (busy) return;
    triggerHaptic("selection");
    setError("");
    setOtpCode((prev) => prev.slice(0, -1));
  }

  async function pasteOtpFromClipboard() {
    if (busy) return;
    triggerHaptic("light");
    try {
      const text = await navigator.clipboard?.readText();
      const digits = (text ?? "").replace(/\D/g, "").slice(0, 8);
      if (digits) {
        setOtpCode(digits);
        setError("");
      } else {
        otpInputRef.current?.focus();
      }
    } catch {
      otpInputRef.current?.focus();
    }
  }

  if (isAndroidNative) {
    if (sent) {
      const slotCount = otpCode.length > 6 ? 8 : 6;
      const slotKeys = ["d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8"].slice(0, slotCount);
      return (
        <main className="stAuthPage">
          <div className="stAuthTop">
            <header className="stAuthBar">
              <button
                type="button"
                className="stIconBtn"
                aria-label="Kembali"
                disabled={busy}
                onClick={() => {
                  triggerHaptic("selection");
                  setSent(false);
                  setOtpCode("");
                  setError("");
                }}
              >
                <ChevronLeft size={22} />
              </button>
              <h1>Verifikasi Email</h1>
              <div />
            </header>

            <section className="stAuthHeading">
              <h2>Verifikasi Email</h2>
              <p>
                Masukkan kode verifikasi 6–8 digit yang telah kami kirim ke
                <span className="stAuthEmailHighlight">{email}</span>
              </p>
            </section>

            <div className="stOtpSlotsWrap">
              <input
                ref={otpInputRef}
                className="stOtpHiddenInput"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                aria-label="Kode verifikasi OTP"
                value={otpCode}
                onChange={(e) => {
                  setError("");
                  setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 8));
                }}
              />
              <div className={`stOtpSlots${slotCount > 6 ? " compact" : ""}`} aria-hidden="true">
                {slotKeys.map((slotKey, idx) => {
                  const digit = otpCode[idx] ?? "";
                  const isActive = idx === Math.min(otpCode.length, slotCount - 1) && !digit;
                  return (
                    <div
                      key={slotKey}
                      className={`stOtpSlot${digit ? " filled" : ""}${isActive ? " active" : ""}`}
                    >
                      {digit ? (
                        <span className="stOtpDigit">{digit}</span>
                      ) : (
                        <span className="stOtpDot" aria-hidden="true" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {error && (
              <p key={errorTick} role="alert" className="stAuthError" style={{ marginBottom: 16 }}>
                {error}
              </p>
            )}

            <p className="stOtpHelper">
              Belum menerima kode?
              <button
                type="button"
                disabled={busy || remaining > 0}
                onClick={() => void authenticate()}
              >
                {remaining ? `Kirim ulang (${remaining} dtk)` : "Kirim ulang kode"}
              </button>
            </p>

            <button
              type="button"
              className="stPrimaryPill"
              disabled={busy || otpCode.length < 6}
              onClick={() => void authenticate(otpCode)}
            >
              {busy ? (
                <>
                  <Loader2 size={18} className="spin" />
                  <span>Memverifikasi…</span>
                </>
              ) : (
                "Verifikasi Kode"
              )}
            </button>
          </div>

          <footer className="stAuthFoot">
            <div className="stKeypad">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((num) => (
                <button key={num} type="button" disabled={busy} onClick={() => appendDigit(num)}>
                  {num}
                </button>
              ))}
              <button
                type="button"
                className="stKeyAction"
                disabled={busy}
                onClick={() => void pasteOtpFromClipboard()}
              >
                Tempel
              </button>
              <button type="button" disabled={busy} onClick={() => appendDigit("0")}>
                0
              </button>
              <button
                type="button"
                aria-label="Hapus digit"
                disabled={busy || !otpCode.length}
                onClick={backspaceDigit}
              >
                <Delete size={22} />
              </button>
            </div>
          </footer>
        </main>
      );
    }

    const isRegister = mode === "register";
    return (
      <main className="stAuthPage">
        <div className="stAuthTop">
          <header className="stAuthBar">
            <div />
            <h1>{isRegister ? "Daftar" : "Masuk"}</h1>
            <div />
          </header>

          <section className="stAuthHeading" key={mode}>
            {!isRegister && <CentralMark />}
            <div>
              <h2>{isRegister ? "Bergabung dengan Central" : "Selamat datang kembali"}</h2>
              <p>
                {isRegister
                  ? "Buat akun menggunakan email untuk mulai mengikuti saluran informasi resmi."
                  : "Masuk ke akun Central Anda untuk memantau saluran informasi."}
              </p>
            </div>
          </section>

          <form className="stAuthForm" onSubmit={submit}>
            {isRegister && (
              <label className="stField">
                <span>Nama Lengkap</span>
                <div className="stInputWrap">
                  <input
                    required
                    maxLength={80}
                    name="fullName"
                    autoComplete="name"
                    disabled={busy}
                    placeholder="Nama lengkap Anda"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                  <UserRound size={19} aria-hidden="true" />
                </div>
              </label>
            )}

            <label className="stField">
              <span>Alamat Email</span>
              <div className="stInputWrap">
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
                <Mail size={19} aria-hidden="true" />
              </div>
            </label>

            {isRegister && (
              <div className="stTermsRow">
                <button
                  type="button"
                  aria-pressed={acceptedTerms}
                  aria-label="Setuju dengan Kebijakan Privasi"
                  className="stTermsCheck"
                  onClick={() => {
                    triggerHaptic("selection");
                    setAcceptedTerms((v) => !v);
                  }}
                >
                  {acceptedTerms && <Check size={13} strokeWidth={3} />}
                </button>
                <p>
                  Dengan membuat akun, Anda menyetujui{" "}
                  <a
                    href="https://central.bergerak.space/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Kebijakan Privasi
                  </a>{" "}
                  Central.
                </p>
              </div>
            )}

            {error && (
              <p key={errorTick} role="alert" className="stAuthError">
                {error}
              </p>
            )}

            <button
              className="stPrimaryPill"
              disabled={busy || remaining > 0 || (isRegister && !acceptedTerms)}
              type="submit"
            >
              {busy ? (
                <>
                  <Loader2 size={18} className="spin" />
                  <span>Mengirim kode…</span>
                </>
              ) : remaining ? (
                `Kirim kode (${remaining} dtk)`
              ) : isRegister ? (
                "Daftar Sekarang"
              ) : (
                "Masuk dengan Kode Email"
              )}
            </button>
          </form>
        </div>

        <footer className="stAuthFoot">
          <p className="stAuthSwitch">
            {isRegister ? "Sudah punya akun?" : "Belum punya akun?"}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                triggerHaptic("selection");
                setError("");
                setMode(isRegister ? "login" : "register");
              }}
            >
              {isRegister ? "Masuk" : "Daftar Sekarang"}
            </button>
          </p>
          <a
            className="stAuthPrivacy"
            href="https://central.bergerak.space/privacy"
            target="_blank"
            rel="noopener noreferrer"
          >
            Kebijakan Privasi
          </a>
        </footer>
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
