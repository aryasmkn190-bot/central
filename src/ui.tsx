import {
  BadgeCheck,
  Bot,
  Clapperboard,
  Flower,
  Music2,
  Orbit,
  Trophy,
  Utensils,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import type { Channel } from "./model";
export function when(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return "Baru saja";
  if (minutes < 60) return `${minutes} menit lalu`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} jam lalu`;
  return new Date(time).toLocaleDateString("id-ID", { dateStyle: "medium" });
}
export function Name({ channel: c }: { channel: Channel }) {
  return (
    <span className="name">
      <span>{c.name}</span>
      {c.verified && (
        <BadgeCheck
          size={17}
          aria-label="Terverifikasi"
          fill="#2786f7"
          color="white"
          strokeWidth={2.5}
        />
      )}
    </span>
  );
}
export function Logo({ channel: c }: { channel: Channel }) {
  const logos: Record<string, ReactNode> = {
    jelajah: <img src="/images/padar.webp" alt="" />,
    tekno: (
      <svg viewBox="0 0 32 32" aria-hidden="true" fill="white">
        <path d="M4 7h25l-4 6H8zm7 8h9l-5 12H7z" />
      </svg>
    ),
    jakarta: (
      <svg viewBox="0 0 32 32" aria-hidden="true" fill="white">
        <path d="m15 8-1 13H8l2 3h12l2-3h-6L17 8zM8 25h16v2H8z" />
        <path d="M16 2q5 6 0 6t0-6" fill="#ffd34e" />
      </svg>
    ),
    kreatif: <Flower />,
    sport: <Trophy />,
    musik: <Music2 />,
    food: <Utensils />,
    daily: <em>D</em>,
    bola: (
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="white" strokeWidth="1.5">
        <circle cx="12" cy="12" r="9.5" />
        <path d="M12 7 7 11 9 16H15L17 11Z" fill="white" />
        <path d="M12 7V3M7 11 3 9M9 16 6 19M15 16 18 19M17 11 21 9" />
      </svg>
    ),
    desain: <b>✳</b>,
    sains: <Orbit />,
    film: <Clapperboard />,
    bot: <Bot />,
  };
  return <span className={`logo ${c.id}`}>{logos[c.id] ?? c.name.slice(0, 1).toUpperCase()}</span>;
}
export function Modal({
  title,
  close,
  wide = false,
  children,
}: {
  title: string;
  close: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog className={wide ? "wide" : undefined} aria-label={title} ref={ref} onCancel={close}>
      <div className="row">
        <h2>{title}</h2>
        <button type="button" aria-label="Tutup" onClick={close}>
          <X size={21} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
