import type { User } from "@supabase/supabase-js";
import { auth } from "./auth";
import { request } from "./client";
import type { Profile } from "./model";

export type UserProfile = Profile;

const DEMO_PROFILE_KEY = "central.profile";
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

export const emptyProfile: UserProfile = {
  fullName: "",
  identityNumber: "",
  unit: "",
  roleTitle: "",
  phone: "",
  bio: "",
  avatar: null,
};

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function normalizeProfile(raw: Record<string, unknown> | null | undefined): UserProfile {
  if (!raw || typeof raw !== "object") return { ...emptyProfile };
  const avatar = typeof raw.avatar === "string" && raw.avatar.trim() ? raw.avatar.trim() : null;
  return {
    fullName: clean(raw.fullName ?? raw.full_name ?? raw.name, 80),
    identityNumber: clean(raw.identityNumber ?? raw.identity_number, 40),
    unit: clean(raw.unit, 60),
    roleTitle: clean(raw.roleTitle ?? raw.role_title, 60),
    phone: clean(raw.phone, 24),
    bio: clean(raw.bio, 160),
    avatar,
  };
}

export function mergeProfiles(primary: UserProfile, fallback: UserProfile): UserProfile {
  return {
    fullName: primary.fullName || fallback.fullName,
    identityNumber: primary.identityNumber || fallback.identityNumber,
    unit: primary.unit || fallback.unit,
    roleTitle: primary.roleTitle || fallback.roleTitle,
    phone: primary.phone || fallback.phone,
    bio: primary.bio || fallback.bio,
    avatar: primary.avatar ?? fallback.avatar ?? null,
  };
}

export function profileFromUser(user: User | null | undefined): UserProfile {
  return normalizeProfile(user?.user_metadata as Record<string, unknown> | undefined);
}

export function loadDemoProfile(): UserProfile {
  try {
    const saved = localStorage.getItem(DEMO_PROFILE_KEY);
    return saved
      ? normalizeProfile(JSON.parse(saved) as Record<string, unknown>)
      : { ...emptyProfile };
  } catch {
    return { ...emptyProfile };
  }
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("Gagal membaca file gambar."));
    reader.readAsDataURL(file);
  });
}

export async function prepareImageUpload(file: File, maxSide = 640): Promise<string> {
  if (!ALLOWED_MIME.has(file.type)) {
    throw Error("Gunakan gambar berformat PNG, JPG, atau WebP.");
  }
  if (file.size > 10 * 1024 * 1024) {
    throw Error("Ukuran file gambar terlalu besar (maksimal 10 MB sebelum kompresi).");
  }
  const raw = await readAsDataUrl(file);
  if (file.size <= 350 * 1024) return raw;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(Error("Gagal memuat gambar."));
      el.src = raw;
    });
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return raw;
    ctx.drawImage(img, 0, 0, w, h);
    const outType = file.type === "image/png" ? "image/png" : "image/jpeg";
    const compressed = canvas.toDataURL(outType, 0.86);
    if (compressed.length > 2600000) {
      return canvas.toDataURL("image/jpeg", 0.72);
    }
    return compressed;
  } catch {
    if (file.size > 2097152) throw Error("Ukuran gambar maksimal 2 MB.");
    return raw;
  }
}

export type SaveProfileOptions = {
  avatarData?: string;
  removeAvatar?: boolean;
};

export async function saveUserProfile(
  input: UserProfile,
  options: SaveProfileOptions = {},
): Promise<UserProfile> {
  const profile = normalizeProfile(input as Record<string, unknown>);
  if (!profile.fullName) {
    throw Error("Nama lengkap wajib diisi.");
  }

  await request("action", {
    action: "profile",
    fullName: profile.fullName,
    identityNumber: profile.identityNumber,
    unit: profile.unit,
    roleTitle: profile.roleTitle,
    phone: profile.phone,
    bio: profile.bio,
    ...(options.avatarData ? { avatar: options.avatarData } : {}),
    ...(options.removeAvatar ? { removeAvatar: true } : {}),
  });

  const nextProfile: UserProfile = {
    ...profile,
    avatar: options.removeAvatar ? null : (options.avatarData ?? profile.avatar),
  };

  if (!auth) {
    localStorage.setItem(DEMO_PROFILE_KEY, JSON.stringify(nextProfile));
    return nextProfile;
  }

  await auth
    .updateUser({
      data: {
        full_name: profile.fullName,
        identity_number: profile.identityNumber,
        unit: profile.unit,
        role_title: profile.roleTitle,
        phone: profile.phone,
        bio: profile.bio,
        profile_completed: true,
      },
    })
    .catch(() => {});

  return nextProfile;
}

export function profileInitials(name: string, email?: string | null) {
  const source = name.trim() || email?.split("@")[0] || "C";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}
