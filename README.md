# KALAP Management System v2.2.30

## Revisi v2.2.30 — Ekspor PDF Menu Aktif dan Nonaktif per Mitra

### Perubahan

1. Pada bagian **Semua menu KALAP**, ditambahkan dua tombol ekspor PDF terpisah: **Ekspor Menu Aktif (PDF)** dan **Ekspor Menu Nonaktif (PDF)**.
2. Ekspor menu aktif hanya mengambil menu yang `active` bukan `false`, dan ekspor menu nonaktif hanya mengambil menu dengan `active === false`. Menu yang sudah dihapus (`deleted === true`) tidak disertakan.
3. Setiap PDF mengelompokkan menu berdasarkan mitra. Nama mitra menjadi judul tabel, lalu semua menu mitra yang sesuai status dimasukkan ke dalam tabel yang sama.
4. Setiap baris tabel menampilkan nama menu dan harga. Garis pemisah krem-khaki dan desain latar merah dengan teks putih tetap dipertahankan.
5. Pengelompokan mengutamakan `partnerId` dan menggunakan `partnerName` untuk kompatibilitas dengan data menu lama yang belum memiliki `partnerId`.
6. Pada katalog Superadmin, tombol ekspor CSV dan PDF menu tersedia hari ini diganti dengan tepat dua tombol PDF berdasarkan status aktif/nonaktif. Ekspor CSV pada halaman pemantauan stok SPV tetap dipertahankan.

### Berkas dan pemasangan

- `index.html`: aplikasi KALAP v2.2.30.
- `service-worker.js`: cache shell v2.2.30.
- `firestore.rules`, `firestore.indexes.json`, dan `manifest.webmanifest` dipertahankan dari paket v2.2.29.

Ganti `index.html` dan `service-worker.js` di GitHub, lalu lakukan hard refresh (`Ctrl + Shift + R`). Tidak ada perubahan Firestore Rules atau skema Firestore.
