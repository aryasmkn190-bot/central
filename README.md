# Central

Central adalah aplikasi pengumuman satu arah untuk program dan komunitas. Admin membuat saluran, menulis judul dan isi, lalu memilih penerima, prioritas, dan pengiriman push. Anggota dapat mengikuti saluran, mencari, bereaksi, menyimpan, membagikan tautan, dan mengonfirmasi sudah membaca.

## Deploy ke Vercel

Mulai dari [panduan instalasi Supabase, Vercel dan Firebase](DEPLOY.md). Di Vercel, Central menggunakan fungsi Node di `api/[route].ts`, login kode email Supabase, PostgreSQL, Storage privat, dan pengiriman push lewat antrean. Anggota perlu masuk. Admin ditetapkan melalui SQL. Akun dan data contoh lokal tidak terbawa ke cloud.

Langkah selanjutnya di README ini khusus untuk **demo lokal** dengan Express dan SQLite tanpa variabel Supabase. Kunci `npm run admin` hanya berlaku di demo.

## Menjalankan web

Gunakan Node.js 24 LTS sesuai `.nvmrc` dan npm. Jalankan dari akar repositori.

```sh
npm ci
npm run dev
```

Buka http://127.0.0.1:3000 di komputer yang menjalankan server. Vite dan API berbagi port. Port untuk pembaruan modul saat pengembangan adalah port aplikasi ditambah 101. Untuk menjalankan hasil kompilasi, gunakan `npm run build` lalu `npm start`. Gunakan HTTPS di depan server untuk akses di luar komputer lokal.

### Masuk sebagai admin

1. Di terminal pribadi pada server yang sama, jalankan `npm run admin`. Perintah ini membuat kunci acak baru, mencetaknya sekali dan langsung mencabut kunci lama. Simpan di pengelola kata sandi. Server menyimpan hash kunci.
2. Buka **Ruang Admin** dari menu, masukkan kunci, lalu pilih saluran atau buat saluran baru. Kunci hanya berada di memori tab. Muat ulang untuk keluar atau pilih **Keluar admin**.
3. Pilih **Semua anggota** untuk menjangkau anggota yang belum mengikuti saluran. **Pengikut saluran** membatasi tampilan pada pengikut saat ini. Siapa saja dapat mengikuti saluran. Gunakan hanya untuk informasi publik.
4. Pilih **Tandai penting** untuk menampilkan kabar di daftar penting dan menaikkan prioritas push. **Kirim notifikasi push** memasukkan pesan ke antrean bagi perangkat yang sudah berlangganan. Pengumuman tetap tersedia di aplikasi walau push tidak aktif.
5. Buka jendela privat untuk menguji sebagai anggota lain. Gunakan **Tandai sudah dibaca** di kartu. Admin dapat melihat jumlah konfirmasi setelah penyegaran otomatis setiap 15 detik. Satu profil per penyimpanan peramban atau instalasi aplikasi. Menghapus data peramban akan memulai profil baru.

## Data dan pengaturan

Web memakai React 19, TypeScript 7 dan Vite 8. Express 5 menjalankan API dan pekerja antrean dalam satu proses Node. SQLite menyimpan saluran, anggota, preferensi, postingan, kunci VAPID dan antrean. Kode antarmuka dan tipe bersama ada di `src/`. Logika server dan data contoh ada di `server/`. Gambar Pulau Padar dan avatar adalah ilustrasi buatan AI. Saluran, angka pengikut dan konten awal adalah contoh.

| Variabel proses | Kegunaan |
| --- | --- |
| `PORT`, `HOST` | Bawaan 3000 dan 127.0.0.1 |
| `CENTRAL_DATA_DIR` | Direktori privat untuk `central.db`. Bawaan `../.central-data` relatif ke akar proyek. Gunakan jalur persisten di luar checkout dan gunakan nilai sama saat membuat kunci admin. |
| `CENTRAL_DEMO` | Tetapkan `0` saat menjalankan server dan CLI admin untuk basis data baru tanpa contoh. Mengubah nilai tidak menghapus data yang sudah ada. |
| `CENTRAL_CONTACT` | Alamat kontak VAPID berbentuk `mailto:` yang valid untuk layanan Anda. Ganti kontak contoh sebelum mengirim push nyata. |
| `CENTRAL_FIREBASE_FILE` | Jalur absolut berkas akun layanan Firebase di server. Tanpa berkas ini push native dinonaktifkan. |
| `VITE_API_ORIGIN` | URL dasar HTTPS server tanpa garis miring akhir saat membangun aplikasi mobile. Untuk web dengan API di origin yang sama, biarkan kosong. |

Gunakan variabel lingkungan proses untuk server. Hanya variabel berawalan `VITE_` yang boleh berisi pengaturan publik untuk klien. Jangan taruh kredensial di repositori, aset aplikasi, atau percakapan.

## Push dan aplikasi mobile

**Web** — Buka **Pengaturan → Aktifkan notifikasi** lalu izinkan akses. Web Push memakai service worker dan VAPID. Pada iOS 16.4 ke atas, tambahkan web ke Layar Utama dan jalankan dari sana. HTTPS diperlukan kecuali untuk pengembangan di loopback. Pertahankan basis data agar pasangan kunci VAPID tetap sama.

**Android dan iOS** — Proyek Capacitor 9 di `android/` dan `ios/` menggunakan Firebase Cloud Messaging dengan Firebase Installation ID. Sebelum pengujian perangkat:

1. Daftarkan aplikasi dengan ID sementara `id.central.app` atau ganti ID secara konsisten di kedua proyek dan konfigurasi Capacitor. Aktifkan Firebase Cloud Messaging HTTP v1 dan siapkan akun layanan dengan akses pengiriman minimum di server.
2. Android memerlukan Android Studio, SDK dan `android/app/google-services.json`. Untuk iOS, gunakan macOS dengan Xcode. Tambahkan `GoogleService-Info.plist` ke target App, aktifkan kapabilitas Push Notifications, atur signing dan unggah kunci APNs ke Firebase.
3. Jalankan `VITE_API_ORIGIN=https://central.example.org npm run mobile:sync` dengan domain server sendiri. Buka proyek melalui `npx cap open android` atau `npx cap open ios`. Pasang di perangkat, aktifkan notifikasi, dan uji saat aplikasi terbuka, di latar belakang, serta tertutup. Periksa bahwa mengetuk push membuka postingan yang tepat.
4. Izinkan koneksi keluar ke penyedia push yang dipakai. Firebase memerlukan akses ke OAuth Google dan FCM. Web Push memakai endpoint langganan peramban. Simpan berkas privat di luar direktori yang dapat diakses web.

Antrean memproses maksimal 20 pengiriman per putaran, mencoba hingga lima kali dengan jeda bertambah, dan menghapus langganan yang sudah tidak berlaku. Izin perangkat, konektivitas dan kebijakan sistem operasi memengaruhi pengiriman. Konfirmasi baca adalah tindakan pengguna. Sistem tidak menjamin semua orang membaca sebuah pesan.

## Pemeriksaan

```sh
npm run lint
npm test
npm run build
npm run test:e2e
```

Tes API lokal memakai SQLite di memori. Pengujian cloud juga memakai PostgreSQL melalui PGlite dan Chromium dengan layanan eksternal simulasi. Pasang Chromium sebelum menjalankan tes. Playwright menjalankan hasil build di port 4217 dengan data uji terisolasi. Gunakan Chromium sistem di Linux atau pasang dengan `npx playwright install chromium`. Pengiriman ke penyedia push disimulasikan. Pengujian perangkat fisik tetap diperlukan.

Di Codex Cloud, arahkan cache npm ke `/workspace/scratch/npm` dengan `npm_config_cache`. Untuk sinkronisasi platform jalankan `XDG_CONFIG_HOME=/workspace/scratch/config XDG_STATE_HOME=/workspace/scratch/state npm run mobile:sync`.

## Batas versi awal

Versi ini untuk uji coba dengan satu server, satu kunci admin dan profil tamu. Sebelum digunakan untuk program tertutup, tambahkan autentikasi anggota, otorisasi per program, akun admin individual, pembatasan laju, pemantauan pengiriman, kebijakan retensi dan pencadangan. Feed saat ini mengambil seluruh riwayat. Tambahkan paginasi untuk volume besar.
