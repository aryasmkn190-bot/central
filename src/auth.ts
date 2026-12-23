import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (Boolean(url) !== Boolean(key)) throw Error("Lengkapi konfigurasi Supabase");
export const auth = url
  ? createClient(url, key, { auth: { detectSessionInUrl: false } }).auth
  : null;
