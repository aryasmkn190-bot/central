# Panduan Setup & Build Android CENTRAL (Capacitor)

CENTRAL menggunakan **satu basis kode frontend bersama** di `src/` untuk versi **Web/PWA** dan **Android** melalui **Capacitor 9**.

- **Web / PWA**: Menggunakan Vite + React + TypeScript, Service Worker Web Push (`/push.js`), dan VAPID.
- **Android**: Menggunakan hasil build Vite (`dist/`) yang dibundel secara lokal di dalam proyek Capacitor `android/` (`id.central.app`) dan terhubung ke backend CENTRAL melalui HTTPS.
- **Pusat Data & Autentikasi**: **Supabase PostgreSQL** (`central`, region Seoul, ID `ixrnjnqqqjdhnxtsrwxr`) dan **Supabase Email OTP** (SMTP Resend).
- **Push Notification Android**: **Firebase Cloud Messaging (FCM HTTP v1)** saja — tanpa Firestore, Firebase Auth, atau Firebase Analytics.

---

## 1. Matriks Kompatibilitas Versi

| Komponen | Versi yang Digunakan & Diuji |
| --- | --- |
| Node.js | `24.x` LTS (Homebrew `node@24`, `.nvmrc`: `24.22.3`) |
| JDK | OpenJDK `21` (`JavaVersion.VERSION_21` di `capacitor.build.gradle`) |
| Gradle Wrapper | `9.8.2` |
| Android Gradle Plugin (AGP) | `9.4.1` |
| Google Services Gradle Plugin | `4.5.0` |
| Android SDK | `minSdkVersion = 26`, `compileSdkVersion = 37`, `targetSdkVersion = 37` |
| Capacitor | `@capacitor/core`, `@capacitor/cli`, `@capacitor/android` `9.2.1` |
| Plugin FCM | `@capacitor-firebase/messaging` `9.0.0` (`firebase-messaging:26.0.3`) |
| Firebase Admin SDK (Backend) | `firebase-admin` `14.7.0` |

> **Catatan macOS**: Jika `node@24` dan `openjdk@21` terpasang via Homebrew sebagai *keg-only*, aktifkan environment variabel berikut di shell sebelum menjalankan build:
>
> ```zsh
> export PATH="/opt/homebrew/opt/node@24/bin:/opt/homebrew/opt/openjdk@21/bin:/opt/homebrew/bin:$PATH"
> export JAVA_HOME="/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
> export ANDROID_HOME="$HOME/Library/Android/sdk"
> export ANDROID_SDK_ROOT="$ANDROID_HOME"
> ```

---

## 2. Environment Variables Frontend Android

Saat membangun aset lokal untuk aplikasi Android, buat berkas `.env.production.local` di akar repositori (berkas ini diabaikan oleh `.gitignore` dan **tidak boleh di-commit**):

```env
VITE_SUPABASE_URL=https://ixrnjnqqqjdhnxtsrwxr.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<ambil_dari_Supabase_Project_Settings_API_Keys>
VITE_API_ORIGIN=https://central.bergerak.space
```

| Variabel | Sifat | Keterangan |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Publik | URL proyek Supabase `central` tanpa garis miring akhir |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publik | Publishable key berawalan `sb_publishable_` |
| `VITE_API_ORIGIN` | Publik | Origin HTTPS backend CENTRAL tanpa garis miring akhir |

> **Penting**:
> - **Jangan pernah** menaruh `SUPABASE_SECRET_KEY`, `FIREBASE_SERVICE_ACCOUNT`, `VAPID_PRIVATE_KEY`, atau `CRON_SECRET` di `.env.production.local` atau di dalam proyek Android.
> - **Untuk pengujian web demo lokal** (`npm run test:e2e`), pindahkan sementara `.env.production.local` ke luar direktori proyek agar Vite membangun mode demo lokal, lalu kembalikan sebelum menjalankan build Android.

---

## 3. Konfigurasi Native Android yang Sudah Diterapkan

- **Application ID**: `id.central.app` (di `capacitor.config.ts` dan `android/app/build.gradle`)
- **Plugin Capacitor `CentralNative`** (`CentralNativePlugin.java`):
  - Pembuatan Notification Channel `central` (Pengumuman, `IMPORTANCE_DEFAULT`) dan `central-important` (Pengumuman penting, `IMPORTANCE_HIGH`), keduanya dengan `VISIBILITY_PRIVATE`.
  - Penanganan notifikasi foreground menggunakan `NotificationCompat` dengan `tag` per ID postingan untuk mencegah duplikasi.
  - Penangkapan `Intent` deep-link (`post` extra atau fragment `#post/<id>`) saat *cold start* maupun *warm start* (`onNewIntent`).
  - Integrasi tombol **Back** Android (`OnBackPressedCallback`) untuk menutup dialog → menutup menu drawer → membersihkan pencarian → kembali ke Beranda → meminimalkan aplikasi.
  - Pembukaan layar pengaturan notifikasi sistem Android (`ACTION_APP_NOTIFICATION_SETTINGS`).
  - Pemeriksaan kesiapan `google-services.json` (`google_app_id`) dan status izin notifikasi OS tanpa mengekspos token/FID mentah.
- **Splash Screen & Tema Terang**: `SplashScreen.installSplashScreen(this)` dengan `postSplashScreenTheme` `Theme.AppCompat.Light.NoActionBar` agar status bar tetap terbaca pada OS bermode gelap.
- **Safe Area & Edge-to-Edge**: `EdgeToEdge.enable(this)` dan konfigurasi plugin `SystemBars` (`insetsHandling: "native"`, `style: "LIGHT"`, `initialViewportFitValueHint: "cover"`).
- **Keamanan Manifest**: `android:allowBackup="false"`, `firebase_messaging_auto_init_enabled="false"`, `firebase_analytics_collection_enabled="false"`, `firebase_messaging_installation_id_enabled="true"`.

---

## 4. Build APK Debug (CLI & Android Studio)

1. Pastikan dependensi npm terpasang:
   ```zsh
   npm ci
   ```
2. Jika ingin mengaktifkan FCM nyata pada perangkat, letakkan berkas konfigurasi Firebase yang telah diunduh ke:
   ```
   android/app/google-services.json
   ```
   *(Build Debug tetap berhasil tanpa berkas ini untuk keperluan uji antarmuka, namun fitur registrasi FCM di perangkat akan otomatis menampilkan status belum terkonfigurasi.)*
3. Sinkronkan hasil build web ke proyek Android:
   ```zsh
   npm run mobile:sync
   npx cap sync android
   ```
4. Build APK Debug melalui Gradle:
   ```zsh
   cd android && ./gradlew assembleDebug
   ```
   Hasil APK tersedia di:
   ```
   android/app/build/outputs/apk/debug/app-debug.apk
   ```
5. **Melalui Android Studio**: jalankan `npx cap open android`, tunggu Gradle Sync selesai, pilih perangkat fisik atau emulator dengan **Google Play Services**, lalu tekan **Run**.
6. **Instalasi via ADB**:
   ```zsh
   adb install -r android/app/build/outputs/apk/debug/app-debug.apk
   ```

---

## 5. Panduan Build APK Release & AAB untuk Google Play

> **Jangan** membuat signing key release sebelum Anda siap rilis dan **jangan pernah** meng-commit file `.jks`, `.keystore`, atau `keystore.properties` ke repositori Git.

1. **Buat Upload Keystore di luar direktori repositori**:
   ```zsh
   keytool -genkeypair -v -storetype PKCS12 \
     -keystore "$HOME/central-secrets/central-upload.jks" \
     -alias central-upload \
     -keyalg RSA -keysize 2048 -validity 10000
   ```
   Simpan file keystore dan kata sandinya di pengelola kata sandi / cadangan offline yang aman.

2. **Daftarkan fingerprint SHA-1 dan SHA-256 ke Firebase Console**:
   ```zsh
   keytool -list -v -keystore "$HOME/central-secrets/central-upload.jks" -alias central-upload
   ```
   Tambahkan nilai SHA-1 dan SHA-256 tersebut ke aplikasi Android `id.central.app` di **Firebase Console → Project settings → Your apps**.

3. **Konfigurasikan signing release tanpa hardcode secret** (`android/app/build.gradle` sudah mendukung dua opsi):
   - **Opsi A — Environment variables (direkomendasikan untuk CI/lokal)**:
     ```zsh
     export CENTRAL_KEYSTORE_PATH="$HOME/central-secrets/central-upload.jks"
     export CENTRAL_KEYSTORE_PASSWORD="<password_keystore>"
     export CENTRAL_KEY_ALIAS="central-upload"
     export CENTRAL_KEY_PASSWORD="<password_key>"
     ```
   - **Opsi B — File lokal `android/keystore.properties`** (pastikan tidak di-commit):
     ```properties
     storeFile=/path/absolut/ke/central-upload.jks
     storePassword=<password_keystore>
     keyAlias=central-upload
     keyPassword=<password_key>
     ```

4. **Pastikan `.env.production.local` dan `android/app/google-services.json` tersedia**, lalu naikkan `versionCode` dan `versionName` di `android/app/build.gradle`.

5. **Bangun AAB (untuk Google Play) dan APK Release (untuk uji rilis internal)**:
   ```zsh
   npm run mobile:sync
   npx cap sync android
   cd android
   ./gradlew bundleRelease
   ./gradlew assembleRelease
   ```
   Lokasi berkas keluaran:
   - AAB: `android/app/build/outputs/bundle/release/app-release.aab`
   - APK Release: `android/app/build/outputs/apk/release/app-release.apk`

6. **Publikasi ke Google Play Console**:
   - Aktifkan **Play App Signing** saat membuat rilis pertama di Google Play Console.
   - Unggah `app-release.aab` ke jalur **Internal testing** terlebih dahulu untuk menguji login OTP, tampilan, dan push notification FCM nyata sebelum rilis ke produksi.
   - Setelah Play App Signing aktif, salin juga **App signing key certificate (SHA-1 & SHA-256)** dari Play Console ke Firebase Console.
