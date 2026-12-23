# Panduan Setup Firebase Cloud Messaging (FCM HTTP v1) untuk CENTRAL

Di CENTRAL, **Firebase hanya digunakan untuk pengiriman push notification (FCM HTTP v1)**.

- **Jangan** mengaktifkan Cloud Firestore.
- **Jangan** mengaktifkan Firebase Authentication.
- **Jangan** mengaktifkan Firebase Analytics (`firebase_analytics_collection_enabled="false"` di `AndroidManifest.xml`).
- **Jangan** mengaktifkan billing berbayar (FCM HTTP v1 tersedia gratis pada paket Spark).
- **Jangan** menggunakan Firebase Legacy Server Key.

---

## 1. Periksa atau Buat Project Firebase CENTRAL

1. Buka [Firebase Console](https://console.firebase.google.com/) menggunakan akun Google resmi pengelola CENTRAL.
2. **Periksa daftar project yang sudah ada** terlebih dahulu. Gunakan project CENTRAL yang sudah tersedia apabila ada; **jangan membuat project duplikat**.
3. Jika belum ada project CENTRAL yang sesuai:
   - Konfirmasikan terlebih dahulu nama dan ID project sebelum membuatnya.
   - Klik **Add project / Create a project**, beri nama **Central**, matikan opsi **Google Analytics** (tidak diperlukan), lalu selesaikan pembuatan project pada paket gratis (**Spark**).
4. Pastikan **Firebase Cloud Messaging API (V1)** dalam status **Enabled** di:
   **Project settings → Cloud Messaging → Firebase Cloud Messaging API (V1)**.

---

## 2. Daftarkan Aplikasi Android (`id.central.app`)

> Konfirmasikan penggunaan Application ID `id.central.app` sebelum registrasi permanen. Jika di masa depan diubah, perbarui secara konsisten di `capacitor.config.ts`, `android/app/build.gradle`, `android/app/src/main/res/values/strings.xml`, dan kode Java.

1. Di Firebase Console, pilih project **Central** → ikon **Android**.
2. Isi:
   - **Android package name**: `id.central.app`
   - **App nickname**: `CENTRAL Android`
   - **Debug signing certificate SHA-1** *(opsional untuk FCM dasar, disarankan)*: dapat diambil dengan `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android`.
3. Klik **Register app**.
4. Unduh berkas `google-services.json`.
5. Tempatkan berkas tersebut di:
   ```
   android/app/google-services.json
   ```
6. Pastikan berkas **tidak ikut di-commit** ke Git (sudah diabaikan oleh `.gitignore` dan `android/.gitignore`). Verifikasi dengan:
   ```zsh
   git check-ignore -v android/app/google-services.json
   ```
7. Build ulang aplikasi Android (`npm run mobile:sync && cd android && ./gradlew assembleDebug`). Gradle akan otomatis mengaktifkan plugin `com.google.gms.google-services` ketika berkas `android/app/google-services.json` tersedia.

---

## 3. Buat Service Account dengan Izin Minimum untuk Backend Vercel

Backend CENTRAL di Vercel (`api/[route].ts`) mengirim pesan melalui **FCM HTTP v1** menggunakan `firebase-admin/messaging`.

1. Buka [Google Cloud Console — IAM & Admin → Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts) dan pastikan Anda berada di **project Firebase Central yang sama**.
2. Klik **Create service account**:
   - **Service account name**: `central-fcm-sender`
   - **Description**: `Pengirim push notification FCM HTTP v1 untuk backend Vercel CENTRAL`
3. Pada langkah **Grant this service account access to project**, berikan **hanya peran minimum yang diperlukan**:
   - **`Firebase Cloud Messaging API Admin`** (`roles/firebasecloudmessaging.admin`)
4. Selesaikan pembuatan service account.
5. Klik service account `central-fcm-sender` → tab **Keys** → **Add key** → **Create new key** → pilih **JSON** → **Create**.
6. Simpan file JSON yang terunduh di luar repositori (mis. pengelola kata sandi / folder privat). **Jangan pernah** menempelkan isi private key ke chat, GitHub, APK, atau bundle frontend.

---

## 4. Simpan Secret di Vercel Dashboard

1. Buka dashboard proyek Vercel **central** → **Settings → Environment Variables**.
2. Tambahkan variabel baru:
   - **Name**: `FIREBASE_SERVICE_ACCOUNT`
   - **Value**: tempel seluruh isi JSON service account asli sebagai satu baris nilai (pertahankan `\n` pada `private_key`).
   - **Sensitivity**: aktifkan **Sensitive**.
   - **Environment**: pilih lingkungan yang diinginkan (mis. **Preview** terlebih dahulu untuk pengujian sebelum **Production**).
3. Lakukan **Redeploy** agar fungsi Serverless Vercel membaca variabel lingkungan terbaru.
4. Verifikasi melalui endpoint kesehatan (tanpa menampilkan rahasia):
   ```zsh
   curl -s https://central.bergerak.space/api/health
   ```
   Respons yang diharapkan setelah `FIREBASE_SERVICE_ACCOUNT` aktif:
   ```json
   {"ok":true,"nativeConfigured":true}
   ```

> **Catatan keamanan**: Nilai `nativeConfigured: true` hanya membuktikan bahwa variabel server tersedia — tetap lakukan pengujian pengiriman nyata pada perangkat Android uji dengan akun yang disetujui.

---

## 5. Daftar Environment Variables Lengkap (Tanpa Nilai Rahasia)

### Frontend Android (`.env.production.local` lokal pengembang)

| Nama | Wajib | Keterangan |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Ya | URL Supabase `central` (`https://ixrnjnqqqjdhnxtsrwxr.supabase.co`) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Ya | Publishable key Supabase (`sb_publishable_...`) |
| `VITE_API_ORIGIN` | Ya | Origin HTTPS backend Vercel (`https://central.bergerak.space`) |

### Backend Vercel (`Settings → Environment Variables`)

| Nama | Sifat | Keterangan |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Publik | URL Supabase `central` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publik | Publishable key Supabase |
| `SUPABASE_SECRET_KEY` | Rahasia server | Secret key Supabase (`sb_secret_...`) |
| `CRON_SECRET` | Rahasia server | Token Bearer acak min. 32 karakter untuk `/api/dispatch` |
| `VAPID_PUBLIC_KEY` | Publik (browser) | Kunci publik Web Push VAPID |
| `VAPID_PRIVATE_KEY` | Rahasia server | Kunci privat Web Push VAPID |
| `CENTRAL_CONTACT` | Kontak | Alamat `mailto:` valid pengelola CENTRAL |
| `FIREBASE_SERVICE_ACCOUNT` | Rahasia server | JSON service account khusus FCM (`roles/firebasecloudmessaging.admin`) |
| `VITE_API_ORIGIN` | Kosongkan | **Harus kosong** di Vercel agar web memanggil API di origin yang sama |
