# SisaBerapa — Budget Tracker MVP

Aplikasi web/PWA personal finance berbasis HTML, CSS, JavaScript, Firebase Authentication, dan Cloud Firestore. Hosting statis melalui GitHub Pages.

## Fitur versi pertama
- Dashboard saldo semua dompet dan ringkasan bulan berjalan
- Tambah pemasukan/pengeluaran, kategori, tanggal, dan dompet
- Anggaran bulanan per kategori
- Laporan arus kas dan ringkasan kategori per bulan
- Target tabungan, transaksi rutin, utang/piutang dan cicilan (pencatatan)
- Kalender berupa daftar transaksi berurutan tanggal
- Backup/restore JSON
- Beberapa dompet
- Tema otomatis mengikuti sistem (bisa diganti manual)
- Mode lokal tanpa akun; sinkronisasi lintas perangkat jika Firebase diaktifkan

> Catatan MVP: target tabungan, transaksi rutin, dan utang/cicilan saat ini merupakan pencatatan data. Pengulangan transaksi otomatis, pembayaran cicilan terjadwal, dan transfer antar-dompet belum diimplementasikan. Fitur grafik masih ringkas.

## A. Jalankan secara lokal
Karena menggunakan JavaScript module, jalankan melalui local web server (bukan membuka file HTML langsung).
1. Ekstrak ZIP.
2. Buka folder dengan VS Code.
3. Pasang ekstensi Live Server, lalu klik kanan `index.html` > Open with Live Server.
   Alternatif: `python -m http.server 8000`, lalu buka `http://localhost:8000`.

## B. Aktifkan sinkronisasi multi-perangkat (Firebase Spark gratis)
1. Buka https://console.firebase.google.com/ dan buat project.
2. Tambahkan aplikasi Web (ikon `</>`), beri nama SisaBerapa, lalu salin konfigurasi Firebase.
3. Ganti nilai placeholder di `firebase-config.js` dengan konfigurasi project milikmu.
4. Firebase Console > Authentication > Get started > Sign-in method > aktifkan Email/Password.
5. Firebase Console > Firestore Database > Create database. Pilih production mode dan lokasi terdekat yang tersedia.
6. Buka tab Rules, ganti dengan isi file `firestore.rules`, lalu Publish.
7. Pastikan domain GitHub Pages nanti diizinkan di Authentication > Settings > Authorized domains (tambahkan `username.github.io` jika belum ada).
8. Firebase Spark memiliki batas gratis dan dapat berubah; cek halaman pricing sebelum penggunaan intensif. Jangan aktifkan billing jika ingin tetap pada paket gratis.

### Aturan keamanan
Firestore rules di repo membatasi setiap pengguna hanya membaca/menulis dokumen di UID miliknya. Jangan mengganti rules dengan `allow read, write: if true`.
Firebase web config memang terlihat di browser, tetapi akses data dilindungi oleh Authentication dan Firestore Rules. Jangan simpan password, API rahasia, atau data sensitif di source code.

## C. Publikasikan gratis dengan GitHub Pages
1. Buat akun di https://github.com/.
2. Buat repository baru bernama `sisaberapa` (Public).
3. Upload seluruh isi folder ini ke root repository, termasuk `firestore.rules`.
4. Masuk Settings > Pages.
5. Build and deployment: pilih `Deploy from a branch`, branch `main`, folder `/ (root)`, lalu Save.
6. Tunggu deployment selesai. URL biasanya `https://USERNAME.github.io/sisaberapa/`.
7. Buka URL di Chrome Android > menu ⋮ > Install app / Add to Home Screen.

## D. Sinkronisasi di perangkat lain
Buka URL yang sama di perangkat lain, masuk dengan email dan password Firebase yang sama. Data utama akan tersinkron melalui Firestore. Gunakan satu akun untuk data pribadi milikmu; jangan bagikan login.

## E. Batasan dan saran
- Mode lokal menyimpan data di browser perangkat tersebut saja.
- Firebase diperlukan untuk sinkronisasi. Hosting GitHub Pages saja tidak menyinkronkan data.
- Backup JSON tetap disarankan secara berkala.
- Aplikasi ini belum merupakan aplikasi akuntansi atau layanan perbankan; periksa kembali hasil pencatatan.
- Data disimpan sebagai satu dokumen per pengguna agar MVP sederhana. Jika transaksi menjadi sangat banyak, perlu migrasi ke model koleksi transaksi terpisah.
