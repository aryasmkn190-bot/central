import { isAndroidNative } from "./client";

export function SplashScreen({
  message = "Menyiapkan Central…",
  exiting = false,
}: {
  message?: string;
  exiting?: boolean;
}) {
  if (isAndroidNative) {
    return (
      <div
        className={`stSplash${exiting ? " exiting" : ""}`}
        role="status"
        aria-live="polite"
        aria-label="Memuat Central"
      >
        <div className="stSplashCenter">
          <div className="stSplashMarkWrap">
            <span className="stSplashHalo" aria-hidden="true" />
            <div className="stSplashMark">
              <svg viewBox="0 0 40 40" aria-hidden="true" fill="none">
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
            </div>
          </div>
          <h1 className="stSplashTitle">Central</h1>
          <p className="stSplashSub">Saluran Informasi &amp; Pengumuman Resmi</p>
        </div>

        <div className="stSplashFoot">
          <div className="stSplashBar" aria-hidden="true">
            <span />
          </div>
          <span className="stSplashMsg">{message}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`splashOverlay${exiting ? " exiting" : ""}`}
      role="status"
      aria-live="polite"
      aria-label="Memuat Central"
    >
      <div className="splashOrb splashOrbTop" aria-hidden="true" />
      <div className="splashOrb splashOrbMid" aria-hidden="true" />

      <div className="splashCenter">
        <div className="splashEmblemWrap">
          <span className="splashRing splashRingOuter" aria-hidden="true" />
          <span className="splashRing splashRingInner" aria-hidden="true" />
          <div className="splashLogoBox">
            <img src="/central.svg" alt="" />
          </div>
        </div>
        <h1 className="splashTitle">Central</h1>
        <p className="splashTagline">Pusat Informasi &amp; Pengumuman Resmi</p>
      </div>

      <div className="splashFooter">
        <div className="splashLoaderBar" aria-hidden="true">
          <span />
        </div>
        <span className="splashStatus">{message}</span>
      </div>

      <svg
        className="splashWaves"
        viewBox="0 0 1440 220"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          className="splashWaveBack"
          d="M0,120 C240,40 480,190 780,125 C1060,65 1260,150 1440,95 L1440,220 L0,220 Z"
          fill="rgba(255,255,255,0.10)"
        />
        <path
          className="splashWaveFront"
          d="M0,155 C320,210 620,85 960,150 C1190,195 1340,130 1440,145 L1440,220 L0,220 Z"
          fill="rgba(255,255,255,0.16)"
        />
      </svg>
    </div>
  );
}
