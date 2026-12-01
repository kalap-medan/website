# KALAP Management System v2.2.31

## Revisi v2.2.31 — Mempertahankan keempat opsi ekspor menu

Pada bagian **Semua Menu KALAP** di akun Superadmin, seluruh opsi ekspor tersedia bersamaan:

1. **Ekspor Semua Menu (CSV)** — mengekspor seluruh menu yang belum dihapus, baik berstatus aktif maupun nonaktif, beserta mitra, harga, ID QR, dan status.
2. **Ekspor Menu Tersedia Hari Ini (PDF)** — fitur real-time yang dipertahankan dari versi sebelumnya. Hanya menu aktif yang memiliki stok tersedia lebih dari nol pada tanggal Jakarta hari ini yang dimasukkan.
3. **Ekspor Menu Aktif (PDF)** — hanya menu aktif, dikelompokkan ke dalam tabel terpisah per mitra.
4. **Ekspor Menu Nonaktif (PDF)** — hanya menu nonaktif, dikelompokkan ke dalam tabel terpisah per mitra.

Ekspor PDF menu aktif/nonaktif tetap menggunakan format KALAP dengan latar merah, teks putih, dan garis krem-khaki. CSV berisi semua menu (aktif dan nonaktif), bukan hanya menu yang sedang tampil atau terfilter pada tabel.

Untuk akun SPV, tombol ekspor CSV semua menu tetap tersedia seperti sebelumnya.

## Berkas dan pemasangan

- `index.html`: aplikasi KALAP v2.2.31.
- `service-worker.js`: cache shell v2.2.31 agar file baru dimuat.
- `firestore.rules`, `firestore.indexes.json`, dan konfigurasi lainnya dipertahankan dari paket v2.2.30.

Ganti `index.html` dan `service-worker.js` di GitHub, lalu lakukan hard refresh (`Ctrl + Shift + R`). Tidak ada perubahan Firestore Rules, indeks, atau skema Firestore.
