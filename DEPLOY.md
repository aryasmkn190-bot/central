# Menyiapkan Central dari awal

Gunakan komputer pribadi, akun GitHub yang memiliki akses ke repositori, dan [Node.js 24 LTS](https://nodejs.org/). Pengaturan ini membuat instalasi baru tanpa konten contoh. SQLite lokal tetap dipakai untuk demo. Data tamu lokal tidak dipindah otomatis karena tidak ada identitas email yang dapat dipetakan secara aman.

**Urutan yang disarankan** — Siapkan Supabase dan kunci, tinjau perubahan di GitHub, kemudian hubungkan Vercel. Firebase diperlukan ketika menguji push di aplikasi native. Browser memakai Web Push, termasuk web yang ditambahkan ke Layar Utama iPhone.

## 1. Periksa Supabase dan siapkan login

1. Buka [Supabase Dashboard](https://supabase.com/dashboard) dan pilih **Central** yang sudah ada. Cocokkan organisasi, wilayah, status dan ID proyek. Jika pernah membagikan token, cabut di **Account → Access Tokens**. Gunakan koneksi resmi dan jangan menyalin token ke chat.
2. Sebelum menulis apa pun, jalankan [inspect.sql](supabase/inspect.sql) di **SQL Editor**. Periksa juga daftar migrasi, skema, tabel, fungsi dan bucket melalui Dashboard atau MCP. Jika `migration_history_available` bernilai benar, riwayat versi dapat dibaca dengan `select version from supabase_migrations.schema_migrations order by version;`. SQL Editor tidak selalu mencatat skrip manual sebagai migrasi. Cocokkan definisi objek dengan berkas migrasi.
   - Pada proyek kosong tanpa skema, fungsi, bucket atau migrasi Central, jalankan [001_central.sql](supabase/migrations/001_central.sql) sekali, lalu [002_hardening.sql](supabase/migrations/002_hardening.sql) sekali sebagai pemilik yang sama.
   - Jika `001` sudah lengkap dan sesuai, jalankan hanya `002` yang belum diterapkan. Jika keduanya lengkap, langsung verifikasi. Jika ada data lain, objek parsial, perbedaan definisi atau riwayat ambigu, hentikan dan tinjau sebelum mengubah apa pun.
3. Jalankan kembali pemeriksaan. Harus ada tujuh tabel, empat fungsi (`central_feed`, `central_write`, `central_claim`, `central_finish`) dan indeks `posts_channel_idx`, `posts_author_idx`, `queue_post_idx`. Pastikan `direct_schema_access`, `check_table_access` dan `check_rpc_access` kosong. Semua tabel Central memakai RLS tanpa kebijakan klien. Fungsi berjalan dengan hak pemilik, dengan jalur pencarian kosong dan izin eksekusi untuk `service_role`. Di pengaturan Data API, sertakan `public` dan jangan ekspos `central`. Periksa isi setiap kebijakan di `review_policies` agar akses langsung ke gambar tidak terbuka. Bucket `central-images` harus privat, 2.097.152 byte, hanya JPEG, PNG dan WebP. Jalankan Security Advisor dan Performance Advisor setelah migrasi.
4. Di **Authentication → Providers**, aktifkan email dan pendaftaran untuk uji terkendali. Pada **Email Templates**, gunakan [otp.html](supabase/otp.html) untuk **Magic Link** dan **Confirm signup**. Gunakan subjek *Kode verifikasi Central*. Pertahankan `{{ .Token }}`. Rekomendasi awal adalah 8 digit, masa berlaku 10 menit dan jeda pengiriman minimal 60 detik. Atur batas di server melalui pengaturan Auth. Hitung mundur di aplikasi hanya membantu pengguna. Periksa juga batas percobaan verifikasi.
5. Uji memakai email anggota tim Supabase. [Pengirim bawaan](https://supabase.com/docs/guides/auth/auth-smtp) membatasi penerima dan frekuensi. Periksa kuota aktual di **Rate Limits**. Untuk pengguna umum, pertimbangkan SMTP Resend dengan domain terverifikasi dan evaluasi kuota gratis sebelum mengaktifkannya. Simpan kredensial SMTP hanya di Supabase.
6. Ambil **Project URL** dari **Connect** dan dua API key dari **Project Settings → API Keys**. Buat secret key khusus server Central. Simpan hanya di pengelola rahasia. Setelah ada preview, uji kode salah, kode benar, pemuatan ulang dan logout pada perangkat ini. OTP diketik langsung di aplikasi. Batasi Redirect URLs ke alamat HTTPS yang dikendalikan sendiri, tanpa wildcard lintas proyek. Gunakan Site URL sesuai lingkungan.

## 2. Siapkan kunci push di komputer Anda

Jalankan di terminal pribadi. Jika sudah punya checkout, cukup pindah ke branch tinjauan dalam checkout yang bersih lalu jalankan dua perintah npm.

```sh
git clone --branch feat/vercel-supabase-firebase https://github.com/aryasmkn190-bot/central.git
cd central
npm ci
npm run deploy:keys
```

Buka berkas tersembunyi `.env.push.local` di editor lokal. Simpan tiga nilai yang dihasilkan ke pengelola kata sandi. Skrip menolak menimpa berkas lama. Pertahankan pasangan kunci VAPID yang sama untuk deployment berikutnya agar langganan browser tetap berfungsi. Berkas ini diabaikan Git dan Vercel. Jangan kirim berkas, kode masuk, atau tangkapan layar yang berisi rahasia ke chat.

## 3. Hubungkan Vercel ke GitHub

1. Uji branch `feat/vercel-supabase-firebase` sebagai **Preview** terlebih dahulu. Jika proyek sudah terhubung, periksa bahwa `main` tetap cabang produksi. Untuk proyek baru, gunakan Vercel CLI dari branch yang sudah ditinjau, jalankan `vercel link`, siapkan variabel **Preview** untuk cabang ini, lalu `vercel deploy` tanpa flag produksi. Pastikan build memakai commit yang benar. Gunakan Supabase uji terpisah dari produksi. Jangan bagikan secret dengan preview yang belum dipercaya.
   Langkah impor produksi berikut hanya dilakukan setelah preview diuji dan persetujuan eksplisit untuk penggabungan dan produksi diterima. Mengimpor `main` sebelum penggabungan akan memakai versi SQLite.
2. Buka [Vercel New Project](https://vercel.com/new), masuk melalui GitHub dan berikan akses ke repositori `aryasmkn190-bot/central`. Pilih **Import**, direktori akar repositori, preset **Vite**, Node.js **24.x**. Biarkan `vercel.json` mengatur instalasi, build, dan folder `dist`.
3. Sebelum memilih **Deploy**, buka **Environment Variables**. Isi variabel di bawah untuk **Production**. Tandai rahasia sebagai **Sensitive** apabila tersedia. Untuk preview, gunakan nilai terpisah. Ganti setiap nilai contoh dengan nilai Anda, tanpa tanda kutip tambahan.

| Nama | Sumber | Akses |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Project URL berbentuk `https://<ref>.supabase.co` tanpa garis miring akhir | Publik |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable key berawalan `sb_publishable_` | Publik |
| `SUPABASE_SECRET_KEY` | Secret key berawalan `sb_secret_` | Rahasia server |
| `CRON_SECRET` | Baris bernama sama di `.env.push.local` | Rahasia server |
| `VAPID_PUBLIC_KEY` | Baris bernama sama di `.env.push.local` | Dibagikan ke browser |
| `VAPID_PRIVATE_KEY` | Baris bernama sama di `.env.push.local` | Rahasia server |
| `CENTRAL_CONTACT` | `mailto:alamat-email-aktif-Anda` | Kontak pengelola |
| `FIREBASE_SERVICE_ACCOUNT` | JSON akun layanan pada langkah 6. Abaikan dahulu untuk uji web | Rahasia server |

4. Kosongkan `VITE_API_ORIGIN` di Vercel. Jangan tambahkan awalan `VITE_` ke rahasia. Pilih **Deploy**. Setiap perubahan environment variable memerlukan **Redeploy**.
5. Catat alamat produksi HTTPS yang diberikan Vercel. Di Supabase **Authentication → URL Configuration**, isi **Site URL** dengan alamat itu. Buka jalur `/api/health` pada domain tersebut. Nilai `ok` harus `true`. Endpoint ini memeriksa akses, privasi, ukuran dan jenis berkas bucket. Verifikasi RPC secara terpisah dengan login dan pengujian feed. `nativeConfigured` hanya menunjukkan apakah variabel Firebase tersedia.

## 4. Jadikan akun pertama sebagai admin

1. Buka Central, masukkan email tim Supabase, ambil kode dari kotak masuk dan ketik di Central. Beranda kosong adalah kondisi awal yang benar.
2. Buka **Authentication → Users** di Supabase. Verifikasi pemilik akun secara langsung, pastikan email sudah dikonfirmasi dan salin UID. Di SQL Editor, buka [first-admin.sql](supabase/first-admin.sql) dan ganti dua penanda dengan UID dan email yang telah diverifikasi. Jalankan sekali. Skrip menolak akun yang tidak cocok, anonim, belum dikonfirmasi, dihapus atau diblokir dan menolak jika sudah ada admin. Jangan menyimpan salinan yang sudah diisi di Git.
3. Muat ulang Central, pilih **Buat pengumuman** dari menu atau **Profil Saya → Ruang Admin**. Buat saluran pertama, misalnya *Informasi Program*. Terbitkan berita percobaan untuk semua anggota. Coba gambar JPEG, PNG atau WebP maksimal 2 MB. Untuk mencabut peran, hapus baris akun terkait dari `central.admins`.
4. Semua akun yang dapat mendaftar bisa mengikuti saluran. Sebelum membagikan informasi internal, matikan pendaftaran umum lewat pengaturan Auth dan batasi akun yang terdaftar. Periksa akun yang telah ada. Pemilihan pengikut hanya mengatur distribusi. Untuk pembatasan per program, tambahkan pemeriksaan keanggotaan program dahulu.

## 5. Aktifkan pengiriman ulang terjadwal

Saat admin menerbitkan, server mencoba mengirim satu kelompok berisi hingga 40 perangkat. Langkah ini **wajib** untuk penerima berikutnya dan percobaan ulang. Gunakan Supabase Cron agar jadwal per menit tidak bergantung pada paket Vercel Cron.

1. Di Supabase aktifkan **Cron** (`pg_cron`) dan ekstensi `pg_net` lewat Integrations atau Database → Extensions. Buka **Vault** di dashboard.
2. Tambahkan dua secret Vault. Gunakan nama `central_url` untuk URL HTTPS produksi Vercel tanpa garis miring akhir dan `central_cron_secret` untuk nilai persis `CRON_SECRET` di Vercel. Gunakan domain produksi yang dapat diakses Supabase. Endpoint pengiriman dilindungi token server.
3. Jalankan [schedule.sql](supabase/schedule.sql) di SQL Editor. Pastikan pekerjaan `central-delivery` tampil di Cron. Setiap menit, pekerjaan hanya menghubungi Vercel jika ada antrean yang siap diproses.
4. Di perangkat kedua, masuk, buka **Pengaturan → Aktifkan notifikasi**, dan beri izin. Di iOS 16.4 atau lebih baru, tambahkan situs ke Layar Utama sebelum membuka dan memberi izin. Terbitkan pengumuman penting dengan push dari admin. Tutup tab penerima, uji notifikasi, ketuk untuk membuka postingan, lalu konfirmasi baca. Uji juga pengumuman khusus pengikut pada akun yang belum mengikuti.
5. Gunakan kueri berikut untuk memantau antrean tanpa menampilkan alamat perangkat. Periksa log Vercel jika ada pekerjaan yang mencapai lima percobaan. Klaim memakai penguncian baris dan lease dua menit. Hasil dengan lease lama diabaikan setelah klaim baru. Pengiriman dapat terulang saat proses berhenti di tengah pengiriman. Tag Android dan Web serta APNs collapse ID memakai ID postingan untuk mengurangi tampilan ganda. Status baca hanya berubah setelah konfirmasi anggota.

   ```sql
   select attempts, count(*) as pending, min(due) as next_attempt
   from central.queue group by attempts order by attempts;
   ```

## 6. Siapkan Firebase untuk Android dan iOS

1. Masuk ke [Firebase Console](https://console.firebase.google.com/) dengan akun Google dan periksa dahulu daftar proyek dan gunakan proyek Central yang sesuai. Hanya jika belum ada, pilih **Create a project**. Beri nama Central, gunakan ID unik yang ditawarkan. Analytics opsional. Di **Project settings → Cloud Messaging** pastikan Firebase Cloud Messaging API (V1) aktif.
2. Tentukan ID aplikasi sebelum mendaftar. Nilai sementara proyek ini `id.central.app`. Ganti secara konsisten di Capacitor, Android dan Xcode bila Anda memilih ID lain. Tambahkan aplikasi Android dengan package name itu. Unduh `google-services.json` ke `android/app/`. Tambahkan aplikasi iOS dengan Bundle ID yang sama. Di Xcode masukkan `GoogleService-Info.plist` ke target App. Berkas konfigurasi ini tidak di-commit.
3. Di Apple Developer buat kunci APNs. Unggah ke Firebase **Project settings → Cloud Messaging → Apple app configuration** beserta Key ID dan Team ID. Aktifkan Push Notifications di Signing & Capabilities target App. Ini memerlukan akses Apple Developer dan macOS untuk build iOS.
4. Di [Google Cloud IAM](https://console.cloud.google.com/iam-admin/serviceaccounts) pilih proyek Firebase yang sama. Buat akun layanan khusus Central dengan peran **Firebase Cloud Messaging API Admin** (`roles/firebasecloudmessaging.admin`). Jika organisasi mengizinkan kunci JSON, buat satu di **Keys → Add key → Create new key**. Simpan berkas di luar repositori. Tempel seluruh JSON asli sebagai satu nilai `FIREBASE_SERVICE_ACCOUNT` di Vercel, pertahankan escape pada private key, lalu redeploy. Jangan memasukkan JSON ini ke aplikasi mobile. Jika pembuatan kunci dilarang, gunakan federasi identitas yang disetujui organisasi setelah menyesuaikan autentikasi server.
5. Buat `.env.production.local` di komputer pengembang berisi hanya `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` dan `VITE_API_ORIGIN` (alamat HTTPS produksi Vercel tanpa garis miring akhir). Jalankan `npm run mobile:sync`, kemudian `npx cap open android` atau `npx cap open ios`. Untuk kembali ke demo lokal pindahkan berkas ini keluar dari proyek sebelum build.
6. Uji perangkat fisik saat aplikasi aktif, di latar belakang dan tertutup. Android membutuhkan Google Play services. Periksa izin notifikasi dan mode fokus. Mengaktifkan variabel server saja belum membuktikan pengiriman.

## Catatan operasional

- Proyek ini menggunakan Supabase Auth, Data API, Storage privat, Cron, Vercel Functions dan Firebase Admin. Tinjau kuota pengiriman email, fungsi, penyimpanan, dan biaya saat pengguna bertambah. Aktifkan proteksi penyalahgunaan dan cadangan database sebelum membuka pendaftaran luas.
- Riwayat dimuat seluruhnya setiap 15 detik saat tab terlihat. Sebelum peluncuran besar, tambahkan paginasi dan ukur kuota. URL gambar bertanda tangan berlaku satu jam. Jangan bagikan tautan gambar privat.
- Bila login berhasil tetapi beranda gagal, periksa RPC, proyek dan pasangan kunci Supabase, lalu log fungsi Vercel. Bila email hanya berisi tautan, periksa dua templat di langkah 1.

## Pemeriksaan sebelum preview

- Gunakan commit yang sudah ditinjau di `feat/vercel-supabase-firebase`. Jika proyek Vercel belum dihubungkan ke Git, variabel Preview berlaku untuk **semua** preview di proyek itu. Batasi akses deploy dan jangan jalankan kode dari kontributor luar dengan secret. Jangan aktifkan integrasi otomatis sebelum membatasi variabel ke cabang tepercaya. Jangan gunakan proyek berisi data produksi untuk uji.
- Workflow `.github/workflows/ci.yml` hanya menjalankan pemeriksaan. Node mengikuti `.nvmrc`. CI memasang Chromium sebelum `npm test` karena tes OTP simulasi juga memerlukannya. Artefak kegagalan hanya berisi status tahap. Jangan menambahkan secret ke CI.
- Di Supabase, nonaktifkan login anonim. Verifikasi **Authentication → Rate Limits** untuk pengiriman dan verifikasi token. Pastikan masa berlaku, templat dan jeda kirim diterapkan di server. Uji OTP nyata secara terkendali. Jangan menaruh kode OTP atau kunci di laporan.
- Periksa `GET /api/health` dengan sesi yang lolos proteksi preview. Harapkan HTTP 200 dan `ok: true`. `GET /api/feed` tanpa sesi aplikasi serta `POST /api/dispatch` tanpa bearer harus menghasilkan 401 dari aplikasi. Jangan menguji dispatch dengan token sah saat ada antrean perangkat nyata. Hindari menyimpan log header otorisasi.
- Konfirmasi akses skema privat dengan permintaan REST memakai publishable key, header `Accept-Profile: central` dan kueri tanpa baris. Kode PostgREST `PGRST106` berarti skema tidak tersedia. HTTP 401 dari gateway saja belum membuktikan status skema.
- Di perangkat Android, aktifkan ulang aplikasi untuk membuat kanal Pengumuman dan Pengumuman penting saat mendaftarkan notifikasi. Periksa izin keduanya. Web memakai VAPID terpisah per lingkungan. Pengguna yang pindah origin perlu berlangganan kembali.
- Untuk autentikasi Firebase tanpa kunci jangka panjang, evaluasi OIDC Vercel dan Google Workload Identity Federation. Batasi identitas ke tim, proyek dan lingkungan yang tepat. Kode saat ini masih memakai kredensial JSON server. Jangan pasang file privat di checkout.
- Jangan jalankan Cron untuk preview. Sebelum mengaktifkan di lingkungan tujuan, cek daftar pekerjaan di **Integrations → Cron** untuk nama `central-delivery`. Skrip penjadwalan tidak memvalidasi tujuan atau token.
- Untuk melihat dampak kuota, satu tab aktif selama satu jam memicu sekitar 240 polling ditambah pemuatan awal dan interaksi. Tab tersembunyi melewati polling. Ukur transfer feed dan biaya penandatanganan gambar sebelum memperluas penggunaan.
