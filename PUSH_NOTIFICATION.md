# Arsitektur & Mekanisme Push Notification CENTRAL

CENTRAL mengintegrasikan **Firebase Cloud Messaging (FCM HTTP v1)** untuk Android dan **Web Push (VAPID)** untuk browser/PWA di atas satu basis data dan antrean terpusat di **Supabase PostgreSQL**.

---

## 1. Alur Pengiriman End-to-End

```text
Administrator menerbitkan pengumuman (Web / Android)
  → API Vercel /api/admin memvalidasi JWT Supabase & peran central.admins
  → Data disimpan di Supabase PostgreSQL (central.posts) & lampiran di bucket privat (central-images)
  → Jika notify = true, antrean dibuat di central.queue untuk semua perangkat penerima yang berhak
  → API memicu pengiriman langsung di latar belakang via waitUntil(drainQueue(db)) (hingga 200 perangkat / 5 batch)
  → Supabase Cron (pg_cron + pg_net, setiap 1 menit) memanggil POST /api/dispatch jika masih ada antrean siap kirim
  → Backend mengirim via:
       • Android: FCM HTTP v1 (firebase-admin/messaging, target token registrasi FCM standar; backend juga tetap kompatibel dengan fid)
       • Web/PWA: Web Push (web-push + VAPID)
  → Perangkat menerima notifikasi (foreground / background / aplikasi tertutup / layar terkunci)
  → Pengguna mengetuk notifikasi → aplikasi memulihkan sesi (atau menampilkan login OTP dulu jika sesi berakhir)
  → Aplikasi membuka detail #post/<id> setelah hak akses divalidasi server via central_feed
  → Status baca (seen) HANYA diperbarui ketika pengguna menekan "Tandai sudah dibaca"
```

---

## 2. Identitas Perangkat: Token Registrasi FCM (`token`) & Kompatibilitas `fid`

Proyek ini memakai `@capacitor-firebase/messaging` versi `9.0.0` dan `firebase-admin` versi `14.7.0`. Di Android, aplikasi menggunakan **token registrasi FCM standar (`getToken` / `deleteToken` / `tokenReceived`)** dengan `firebase_messaging_installation_id_enabled = false` dan `firebase_messaging_auto_init_enabled = true` di `AndroidManifest.xml` agar kompatibel 100% di seluruh perangkat Android dan versi Google Play Services (termasuk perangkat yang belum menggunakan Google Play Services `>= 261200000`). Backend dan RPC `central_write` juga tetap kompatibel mundur untuk `{ fid }` (mis. iOS) serta Web Push (`endpoint`, `keys`).

- **Multi-perangkat**: Satu akun Supabase dapat mendaftarkan banyak perangkat secara bersamaan (`unique(member, installation)` di `central.devices`).
- **Pencegahan duplikasi**: Kolom `destination` di `central.devices` bersifat `UNIQUE`. Ketika perangkat yang sama diregistrasikan ulang oleh akun baru, asosiasi akun sebelumnya dihapus secara atomik di RPC `central_write`.
- **Token/FID kedaluwarsa**: Saat FCM mengembalikan `messaging/registration-token-not-registered`, `messaging/installation-id-not-registered`, atau `messaging/invalid-registration-token` (maupun HTTP `404`/`410` di Web Push), backend otomatis menghapus perangkat terkait dari `central.devices` beserta antreannya.
- **Privasi pengguna**: Nilai mentah FID/token **tidak pernah** ditampilkan di UI Pengaturan maupun dicetak ke log aplikasi.

---

## 3. Penanganan Penerimaan Notifikasi di Android

| Kondisi Aplikasi | Mekanisme Penampilan | Deep-Link saat Diketuk |
| --- | --- | --- |
| **Foreground** (sedang dibuka) | FCM memanggil `MessagingService.onMessageReceived` → event JS `notificationReceived` → `CentralNative.showForegroundNotification` menampilkan notifikasi sistem + toast in-app + menyegarkan feed (dideduplikasi 5 detik). | Membuka `#post/<id>` langsung & menyegarkan feed. |
| **Background** | FCM menampilkan notifikasi sistem otomatis pada channel `central-alerts` atau `central-important` dengan `android.priority = "high"`. | `onNewIntent` & `notificationActionPerformed` menangkap `post` → membuka `#post/<id>`. |
| **Ditutup normal (Closed)** | FCM menampilkan notifikasi sistem otomatis. | Cold start menangkap extra `post` melalui `CentralNative.captureLaunchIntent` → menunggu pemulihan sesi (atau login OTP) → membuka `#post/<id>`. |
| **Layar terkunci (Lock screen)** | Channel dan payload FCM menyetel `VISIBILITY_PRIVATE` sehingga isi pengumuman sensitif tidak terbuka pada layar terkunci yang aman. | Setelah perangkat dibuka, ketukan membuka `#post/<id>`. |

### Notification Channel Android

| Channel ID | Nama | Kepentingan | Perilaku |
| --- | --- | --- | --- |
| `central-alerts` | Pengumuman Central | `IMPORTANCE_HIGH` (4) | Heads-up banner, suara default, getar aktif, lampu `#245FF5`, `VISIBILITY_PRIVATE`. |
| `central` | Pengumuman | `IMPORTANCE_HIGH` (4) | Channel kompatibilitas lama; suara default, getar aktif, `VISIBILITY_PRIVATE`. |
| `central-important` | Pengumuman penting | `IMPORTANCE_HIGH` (4) | Heads-up banner, suara default, getar aktif, lampu `#245FF5`, `VISIBILITY_PRIVATE`. |

### Pencegahan Notifikasi Ganda
- Setiap baris antrean dikunci dengan primary key `(device, post)` dan mekanisme *lease* 2 menit (`FOR UPDATE SKIP LOCKED`) di fungsi RPC `central_claim`.
- Payload FCM (`android.notification.tag`), `showForegroundNotification` (`notify(tag, 0, ...)`), APNs (`apns-collapse-id`), dan Web Push (`tag`) seluruhnya memakai ID postingan.
- Sisi JS juga mendeduplikasi notifikasi foreground dengan jendela 5 detik.

---

## 4. Isolasi Akun & Logout

1. **Saat pengguna menekan "Keluar dari akun"**:
   - Selama JWT Supabase akun lama masih aktif, `disablePushOnLogout()` menghapus status push lokal, memanggil `POST /api/action { action: "device", value: null }` untuk menghapus baris perangkat akun lama dari `central.devices`, memanggil `FirebaseMessaging.deleteToken()` (Android) / `unregister()` (iOS) atau `pushManager.unsubscribe()` (Web), menghapus notifikasi aktif dari tray (`removeAllDeliveredNotifications()`), lalu merotasi `central.installation`.
   - Setelah pembersihan selesai, aplikasi menjalankan `auth.signOut({ scope: "local" })`.
2. **Saat sesi berakhir atau berganti akun tanpa logout eksplisit**:
   - `ensurePushAccountOwner()` membandingkan pemilik sesi saat ini dengan `central.push.owner`. Jika berbeda atau kosong, flag push dibersihkan, `central.installation` dirotasi, registrasi lama dicabut, dan notifikasi lama dihapus dari tray sehingga notifikasi akun lama tidak dapat bocor ke akun baru.

---

## 5. Scheduler Antrean Kompatibel Vercel Hobby

Paket Vercel Hobby membatasi Vercel Cron (maksimal 1x/hari). Oleh karena itu, CENTRAL menggunakan **Supabase Cron (`pg_cron` + `pg_net`)** sebagaimana terdokumentasi di `supabase/schedule.sql`:

- Pengiriman utama terjadi **segera** setelah admin menerbitkan pengumuman melalui `waitUntil(drainQueue(db))` di fungsi Serverless Vercel (hingga 5 batch × 40 perangkat = 200 perangkat dalam satu pemicu).
- `central-delivery` berjalan setiap menit **hanya jika** ada baris di `central.queue` dengan `due <= now() and attempts < 5`.
- Jika pengiriman mengalami kegagalan sementara, fungsi `central_finish` menerapkan *exponential backoff* (`1, 2, 4, 8, ...` menit) hingga maksimal 5 percobaan.

---

## 6. Pengaturan Notifikasi & Uji Mandiri di Aplikasi

Menu **Pengaturan → Notifikasi push** menampilkan:
- Status izin notifikasi (`Diizinkan` / `Ditolak` / `Belum diminta` / `Tidak didukung`).
- Status registrasi perangkat (`Aktif pada akun ini` / `Tidak aktif`).
- Informasi kesiapan konfigurasi `google-services.json` (APK) dan `FIREBASE_SERVICE_ACCOUNT` (server).
- Tombol **Aktifkan / Nonaktifkan notifikasi**.
- Tombol **Uji notifikasi perangkat ini** (`action: "testPush"`), dibatasi laju 1× per 15 detik per perangkat dan hanya mengirim ke perangkat milik akun sendiri (bukan broadcast).
- Tombol **Pengaturan notifikasi Android** dan **Pengaturan aplikasi & baterai** (khusus aplikasi Android, aman sesuai kebijakan Google Play tanpa izin `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`).

---

## 7. Batasan Sistem Operasi Android

1. **Force-Stop (Paksa Berhenti)**: Jika pengguna melakukan *Force Stop* melalui Pengaturan Aplikasi Android, sistem menandai aplikasi sebagai *stopped state* dan **tidak akan** membangunkan aplikasi untuk menerima notifikasi FCM sampai pengguna membuka aplikasi kembali secara manual. Ini adalah perilaku keamanan bawaan Android.
2. **Doze Mode & App Standby**: Saat perangkat tidak digunakan dan tidak terhubung pengisi daya, Android menunda koneksi jaringan. Pengumuman dikirim dengan `android.priority = "high"` agar dapat segera bangun dari Doze Mode saat pengumuman baru diterbitkan.
3. **Izin Runtime Android 13+ (API 33+)**: Pengguna harus secara eksplisit memberikan izin `POST_NOTIFICATIONS`. Jika ditolak permanen, pengguna dapat mengaktifkannya kembali lewat tombol **Pengaturan notifikasi Android** di dalam aplikasi.
4. **Pembatasan Baterai & Kebijakan Produsen (OEM)**: Beberapa vendor Android (mis. Xiaomi/HyperOS, Samsung, OPPO/ColorOS, Realme, Vivo) membatasi proses latar belakang secara agresif. Apabila notifikasi sering terlambat pada perangkat tertentu:
   - Buka **Pengaturan → Aplikasi → Central → Baterai**, lalu pilih **Tidak dibatasi (Unrestricted)**.
   - Aktifkan **Mulai otomatis (Autostart)** bila tersedia pada perangkat Xiaomi/OPPO/Vivo.
   - Pastikan mode **Jangan Ganggu (Do Not Disturb)** tidak memblokir channel **Pengumuman penting**.
5. **Ketergantungan Google Play Services**: FCM di Android memerlukan perangkat yang memiliki Google Play Services aktif dan terbarui.
