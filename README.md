# KALAP Management System v2.2.32

## Revisi v2.2.32 — Memuat data role secara menyeluruh sejak login

Seluruh listener data yang memang dibutuhkan oleh role akun sekarang dimulai bersamaan setelah profil berhasil diverifikasi. Listener tetap aktif selama sesi, sehingga berpindah halaman tidak menutup lalu memasang ulang listener halaman tersebut. Filter tanggal/bulan tetap dapat memuat ulang rentang yang dipilih. Perubahan ini menggeser pembacaan data ke awal sesi; jumlah dokumen Firestore tetap dihitung sesuai dokumen yang dikembalikan oleh setiap query.

## Revisi v2.2.31 — Mempertahankan keempat opsi ekspor menu

Pada bagian **Semua Menu KALAP** di akun Superadmin, seluruh opsi ekspor tersedia bersamaan:

1. **Ekspor Semua Menu (CSV)** — mengekspor seluruh menu yang belum dihapus, baik berstatus aktif maupun nonaktif, beserta mitra, harga, ID QR, dan status.
2. **Ekspor Menu Tersedia Hari Ini (PDF)** — fitur real-time yang dipertahankan dari versi sebelumnya. Hanya menu aktif yang memiliki stok tersedia lebih dari nol pada tanggal Jakarta hari ini yang dimasukkan.
3. **Ekspor Menu Aktif (PDF)** — hanya menu aktif, dikelompokkan ke dalam tabel terpisah per mitra.
4. **Ekspor Menu Nonaktif (PDF)** — hanya menu nonaktif, dikelompokkan ke dalam tabel terpisah per mitra.

Ekspor PDF menu aktif/nonaktif tetap menggunakan format KALAP dengan latar merah, teks putih, dan garis krem-khaki. CSV berisi semua menu (aktif dan nonaktif), bukan hanya menu yang sedang tampil atau terfilter pada tabel.

Untuk akun SPV, tombol ekspor CSV semua menu tetap tersedia seperti sebelumnya.

## Berkas dan pemasangan

- `index.html`: aplikasi KALAP v2.2.32.
- `service-worker.js`: cache shell v2.2.32 agar file baru dimuat.
- `firestore.rules`, `firestore.indexes.json`, dan konfigurasi lainnya dipertahankan dari paket v2.2.30.

Ganti `index.html` dan `service-worker.js` di GitHub, lalu lakukan hard refresh (`Ctrl + Shift + R`). Tidak ada perubahan Firestore Rules, indeks, atau skema Firestore.
