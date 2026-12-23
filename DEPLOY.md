# Menyiapkan Central dari awal

Gunakan komputer pribadi, akun GitHub yang memiliki akses ke repositori, dan [Node.js 24 LTS](https://nodejs.org/). Pengaturan ini membuat instalasi baru tanpa konten contoh. SQLite lokal tetap dipakai untuk demo. Data tamu lokal tidak dipindah otomatis karena tidak ada identitas email yang dapat dipetakan secara aman.

**Urutan yang disarankan** — Siapkan Supabase dan kunci, tinjau perubahan di GitHub, kemudian hubungkan Vercel. Firebase diperlukan ketika menguji push di aplikasi native. Browser memakai Web Push, termasuk web yang ditambahkan ke Layar Utama iPhone.

## 1. Buat proyek Supabase

1. Buka [Supabase Dashboard](https://supabase.com/dashboard), daftar dengan GitHub, buat organisasi dan pilih **New project**. Gunakan nama `central`, simpan kata sandi database di pengelola kata sandi dan pilih wilayah terdekat, misalnya Singapore. Tinjau biaya sebelum mengaktifkan layanan berbayar.
2. Setelah proyek siap, buka **SQL Editor → New query**. Salin seluruh isi [001_central.sql](supabase/migrations/001_central.sql) dari tampilan **Raw** di GitHub dan klik **Run** satu kali. Gunakan proyek baru. Skrip membuat skema privat, empat fungsi untuk server dan bucket gambar privat. Pastikan **Storage → Buckets** menampilkan `central-images` berstatus private.
3. Di **Authentication → Providers** atau **Sign In / Providers**, aktifkan email dan izinkan pendaftaran pengguna untuk uji awal. Di **Authentication → Email Templates**, ubah isi **Magic Link** dan **Confirm signup** agar menampilkan kode. Simpan masing-masing templat berikut.

   ```html
   <h2>Kode masuk Central</h2>
   <p>Masukkan kode ini di aplikasi Central.</p>
   <p><strong>{{ .Token }}</strong></p>
   <p>Jangan bagikan kode ini kepada siapa pun.</p>
   ```

4. Uji pertama dengan alamat email yang terdaftar sebagai anggota tim proyek Supabase. Pengirim bawaan Supabase membatasi penerima dan frekuensi email. Untuk pengguna lain, [atur SMTP sendiri](https://supabase.com/docs/guides/auth/auth-smtp) dan verifikasi domain pengirim dahulu.
5. Ambil **Project URL** dari **Connect** dan dua API key dari **Project Settings → API Keys**. Buat secret key khusus server Central. Jangan gunakan kata sandi database sebagai API key. Pastikan Data API aktif untuk skema `public`. Jangan mengekspos skema `central`.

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

1. Tinjau branch `feat/vercel-supabase-firebase`. Untuk produksi, buat pull request ke `main`, periksa perubahan, lalu gabungkan setelah menyetujuinya. Mengimpor `main` sebelum digabung akan memakai versi SQLite. Jika ingin mencoba tanpa menggabungkan, buat proyek uji terpisah dari checkout branch menggunakan Vercel CLI, dengan Supabase uji terpisah. Jangan memasukkan secret produksi ke preview dari kode yang belum dipercaya.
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
5. Catat alamat produksi HTTPS yang diberikan Vercel. Di Supabase **Authentication → URL Configuration**, isi **Site URL** dengan alamat itu. Buka jalur `/api/health` pada domain tersebut. Nilai `ok` harus `true`. Pemeriksaan ini memeriksa akses bucket. `nativeConfigured` hanya menunjukkan apakah variabel Firebase tersedia.

## 4. Jadikan akun pertama sebagai admin

1. Buka Central, masukkan email tim Supabase, ambil kode dari kotak masuk dan ketik di Central. Beranda kosong adalah kondisi awal yang benar.
2. Buka **Authentication → Users** di Supabase. Cocokkan email dan salin **User UID** akun Anda. Di SQL Editor ganti teks pengganti berikut dengan UID tersebut, lalu jalankan.

   ```sql
   insert into central.admins(member)
   values ('GANTI-DENGAN-UID-ANDA'::uuid)
   on conflict do nothing;
   ```

3. Muat ulang Central, pilih **Buat pengumuman** dari menu atau **Profil Saya → Ruang Admin**. Buat saluran pertama, misalnya *Informasi Program*. Terbitkan berita percobaan untuk semua anggota. Coba gambar JPEG, PNG atau WebP maksimal 2 MB. Untuk mencabut peran, hapus baris akun terkait dari `central.admins`.
4. Semua akun yang dapat mendaftar bisa mengikuti saluran. Sebelum membagikan informasi internal, matikan pendaftaran umum lewat pengaturan Auth dan batasi akun yang terdaftar. Periksa akun yang telah ada. Pemilihan pengikut hanya mengatur distribusi. Untuk pembatasan per program, tambahkan pemeriksaan keanggotaan program dahulu.

## 5. Aktifkan pengiriman ulang terjadwal

Saat admin menerbitkan, server mencoba mengirim satu kelompok berisi hingga 40 perangkat. Langkah ini **wajib** untuk penerima berikutnya dan percobaan ulang. Gunakan Supabase Cron agar jadwal per menit tidak bergantung pada paket Vercel Cron.

1. Di Supabase aktifkan **Cron** (`pg_cron`) dan ekstensi `pg_net` lewat Integrations atau Database → Extensions. Buka **Vault** di dashboard.
2. Tambahkan dua secret Vault. Gunakan nama `central_url` untuk URL HTTPS produksi Vercel tanpa garis miring akhir dan `central_cron_secret` untuk nilai persis `CRON_SECRET` di Vercel. Gunakan domain produksi yang dapat diakses Supabase. Endpoint pengiriman dilindungi token server.
3. Jalankan [schedule.sql](supabase/schedule.sql) di SQL Editor. Pastikan pekerjaan `central-delivery` tampil di Cron. Setiap menit, pekerjaan hanya menghubungi Vercel jika ada antrean yang siap diproses.
4. Di perangkat kedua, masuk, buka **Pengaturan → Aktifkan notifikasi**, dan beri izin. Di iOS 16.4 atau lebih baru, tambahkan situs ke Layar Utama sebelum membuka dan memberi izin. Terbitkan pengumuman penting dengan push dari admin. Tutup tab penerima, uji notifikasi, ketuk untuk membuka postingan, lalu konfirmasi baca. Uji juga pengumuman khusus pengikut pada akun yang belum mengikuti.
5. Gunakan kueri berikut untuk memantau antrean tanpa menampilkan alamat perangkat. Periksa log Vercel jika ada pekerjaan yang mencapai lima percobaan. Pengiriman dapat terulang saat proses berhenti di tengah pengiriman. Status baca hanya berubah setelah konfirmasi anggota.

   ```sql
   select attempts, count(*) as pending, min(due) as next_attempt
   from central.queue group by attempts order by attempts;
   ```

## 6. Siapkan Firebase untuk Android dan iOS

1. Masuk ke [Firebase Console](https://console.firebase.google.com/) dengan akun Google dan pilih **Create a project**. Beri nama Central, gunakan ID unik yang ditawarkan. Analytics opsional. Di **Project settings → Cloud Messaging** pastikan Firebase Cloud Messaging API (V1) aktif.
2. Tentukan ID aplikasi sebelum mendaftar. Nilai sementara proyek ini `id.central.app`. Ganti secara konsisten di Capacitor, Android dan Xcode bila Anda memilih ID lain. Tambahkan aplikasi Android dengan package name itu. Unduh `google-services.json` ke `android/app/`. Tambahkan aplikasi iOS dengan Bundle ID yang sama. Di Xcode masukkan `GoogleService-Info.plist` ke target App. Berkas konfigurasi ini tidak di-commit.
3. Di Apple Developer buat kunci APNs. Unggah ke Firebase **Project settings → Cloud Messaging → Apple app configuration** beserta Key ID dan Team ID. Aktifkan Push Notifications di Signing & Capabilities target App. Ini memerlukan akses Apple Developer dan macOS untuk build iOS.
4. Di [Google Cloud IAM](https://console.cloud.google.com/iam-admin/serviceaccounts) pilih proyek Firebase yang sama. Buat akun layanan khusus Central dengan peran **Firebase Cloud Messaging API Admin** (`roles/firebasecloudmessaging.admin`). Jika organisasi mengizinkan kunci JSON, buat satu di **Keys → Add key → Create new key**. Simpan berkas di luar repositori. Tempel seluruh JSON asli sebagai satu nilai `FIREBASE_SERVICE_ACCOUNT` di Vercel, pertahankan escape pada private key, lalu redeploy. Jangan memasukkan JSON ini ke aplikasi mobile. Jika pembuatan kunci dilarang, gunakan federasi identitas yang disetujui organisasi setelah menyesuaikan autentikasi server.
5. Buat `.env.production.local` di komputer pengembang berisi hanya `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` dan `VITE_API_ORIGIN` (alamat HTTPS produksi Vercel tanpa garis miring akhir). Jalankan `npm run mobile:sync`, kemudian `npx cap open android` atau `npx cap open ios`. Untuk kembali ke demo lokal pindahkan berkas ini keluar dari proyek sebelum build.
6. Uji perangkat fisik saat aplikasi aktif, di latar belakang dan tertutup. Android membutuhkan Google Play services. Periksa izin notifikasi dan mode fokus. Mengaktifkan variabel server saja belum membuktikan pengiriman.

## Catatan operasional

- Proyek ini menggunakan Supabase Auth, Data API, Storage privat, Cron, Vercel Functions dan Firebase Admin. Tinjau kuota pengiriman email, fungsi, penyimpanan, dan biaya saat pengguna bertambah. Aktifkan proteksi penyalahgunaan dan cadangan database sebelum membuka pendaftaran luas.
- Riwayat dimuat seluruhnya setiap 15 detik saat halaman aktif. Sebelum peluncuran besar, tambahkan paginasi dan ukur kuota. URL gambar bertanda tangan berlaku satu jam. Jangan bagikan tautan gambar privat.
- Bila login berhasil tetapi beranda gagal, periksa RPC, proyek dan pasangan kunci Supabase, lalu log fungsi Vercel. Bila email hanya berisi tautan, periksa dua templat di langkah 1.
