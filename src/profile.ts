import type { User } from "@supabase/supabase-js";
import { auth } from "./auth";

export type UserProfile = {
  fullName: string;
  identityNumber: string;
  unit: string;
  roleTitle: string;
  phone: string;
  bio: string;
};

const DEMO_PROFILE_KEY = "central.profile";

export const emptyProfile: UserProfile = {
  fullName: "",
  identityNumber: "",
  unit: "",
  roleTitle: "",
  phone: "",
  bio: "",
};

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function normalizeProfile(raw: Record<string, unknown> | null | undefined): UserProfile {
  if (!raw || typeof raw !== "object") return { ...emptyProfile };
  return {
    fullName: clean(raw.fullName ?? raw.full_name ?? raw.name, 80),
    identityNumber: clean(raw.identityNumber ?? raw.identity_number, 40),
    unit: clean(raw.unit, 60),
    roleTitle: clean(raw.roleTitle ?? raw.role_title, 60),
    phone: clean(raw.phone, 24),
    bio: clean(raw.bio, 160),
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

export async function saveUserProfile(input: UserProfile): Promise<UserProfile> {
  const profile = normalizeProfile(input as Record<string, unknown>);
  if (!profile.fullName) {
    throw Error("Nama lengkap wajib diisi.");
  }
  if (!auth) {
    localStorage.setItem(DEMO_PROFILE_KEY, JSON.stringify(profile));
    return profile;
  }
  const { data, error } = await auth.updateUser({
    data: {
      full_name: profile.fullName,
      identity_number: profile.identityNumber,
      unit: profile.unit,
      role_title: profile.roleTitle,
      phone: profile.phone,
      bio: profile.bio,
      profile_completed: true,
    },
  });
  if (error) {
    throw Error("Gagal menyimpan profil. Periksa koneksi dan coba lagi.");
  }
  return data.user ? profileFromUser(data.user) : profile;
}

export function profileInitials(name: string, email: string | null) {
  const source = name.trim() || email?.split("@")[0] || "C";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}
