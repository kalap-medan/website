# Perbaikan login Superadmin — KALAP v2.3.1

## Penyebab pada v2.3.0

Aplikasi memanggil Cloud Function `initializeBranchData` di dalam jalur verifikasi login dan baru menampilkan aplikasi setelah fungsi tersebut berhasil. Jika Cloud Function tidak tersedia atau mengembalikan error `internal`, handler autentikasi membatalkan sesi dengan `signOut`. Akibatnya akun Superadmin pusat tidak dapat masuk meskipun profil Superadmin valid.

## Perbaikan

- Superadmin diverifikasi dari Firebase Authentication dan `users/{UID}` seperti biasa.
- Dashboard pusat dibuka terlebih dahulu.
- Migrasi Cabang 1 dijalankan di latar belakang dan dapat dicoba kembali dari dashboard.
- Kegagalan migrasi tidak mematikan sesi Superadmin.
- Akun SPV/Kasir tetap tidak dapat masuk apabila belum memiliki `branchId`, agar isolasi data cabang tidak dilemahkan.
- Cloud Function mencatat code, message, dan stack error ke Cloud Logging untuk diagnosis yang lebih akurat.

## Pemasangan

1. Perbarui `index.html` dan `service-worker.js` pada repository GitHub Hosting.
2. Pastikan `initializeBranchData` dideploy dari folder `functions` dengan perintah `firebase deploy --only functions:initializeBranchData`.
3. Bila file `functions/index.js` turut diperbarui, deploy fungsi tersebut agar diagnostik Cloud Logging ikut diperbarui.
4. Muat ulang website setelah service worker v2.3.1 aktif, lalu login menggunakan akun Superadmin pusat.
5. Jika migrasi gagal, dashboard tetap terbuka dan menampilkan pesan. Periksa Firebase Console → Functions → Logs sebelum mencoba kembali.
6. Jangan login SPV/Kasir sebelum migrasi Cabang 1 berhasil.

Tidak ada perubahan Firebase produksi atau data Firestore yang dilakukan saat pembuatan paket ini.
