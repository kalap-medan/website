# KALAP Management System v2.2.37

## Revisi v2.2.35 — Koreksi warna harga dan stok Mitra

- Harga pada bagian **Menu milik Anda** dipaksa tampil merah dengan selector yang mengatasi aturan warna umum pada baris ringkasan.
- Jumlah terjual bulan ini pada bagian **Menu milik Anda** tetap merah.
- Warna hijau untuk unit stok masuk, jumlah diajukan, dan nilai penambahan (+) dibuat lebih cerah (`#00A83B`).

## Revisi v2.2.34 — Penyempurnaan tampilan akun Mitra

- Harga pada bagian **Menu milik Anda** dan **Katalog produk** di akun Mitra ditampilkan dengan warna merah.
- Jumlah terjual bulan ini pada daftar **Menu milik Anda** diberi penekanan warna merah.
- Kolom **Jumlah hari ini** pada halaman **Penjualan saya** diubah menjadi **Stok masuk**; jumlah stok masuk berwarna hijau dan sisa stok berwarna merah.
- Unit pada kolom **Jumlah diajukan** di akun Mitra diberi warna hijau, dan teks aksi **Ajukan edit stok** diubah menjadi **Edit stok**.
- Jumlah pada kolom **Jumlah / sumber** diberi warna hijau untuk nilai positif (+) dan merah untuk pengurangan (−).


## Revisi v2.2.33 — Cache data katalog 24 jam berdasarkan pukul 03.00 WIB

Untuk akun Superadmin dan SPV, katalog menu disimpan pada IndexedDB browser per akun. Untuk Superadmin, direktori mitra dan daftar akun juga disimpan. Cache berlaku mengikuti periode operasional WIB pukul 03.00 sampai sebelum pukul 03.00 hari berikutnya. Saat cache masih berlaku, aplikasi memakai data lokal dan hanya meminta dokumen katalog yang dibuat/diubah sejak awal periode; arsip menu yang baru dibuat juga dipakai untuk menghapus menu dari cache. Daftar menu akun Kasir/Mitra serta direktori mitra SPV tetap memakai listener live agar akses dan daftar operasional tetap mengikuti server.

Data transaksi, stok, pengajuan, closing, keuangan, dan permintaan cetak tetap memakai sinkronisasi Firestore seperti sebelumnya. Cache lokal hanya berlaku pada browser/perangkat yang sama. Verifikasi profil akun ke server tetap dilakukan untuk menjaga status dan hak akses akun.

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

- `index.html`: aplikasi KALAP v2.2.37.
- `service-worker.js`: cache shell v2.2.37 agar file baru dimuat.
- `firestore.rules`, `firestore.indexes.json`, dan konfigurasi lainnya dipertahankan dari paket v2.2.30.

Ganti `index.html` dan `service-worker.js` di GitHub, lalu lakukan hard refresh (`Ctrl + Shift + R`). Tidak ada perubahan Firestore Rules, indeks, atau skema Firestore.


## Revisi v2.2.36 — Closing historis dan filter grafik Keuangan

- Superadmin dapat membuat closing untuk tanggal lampau yang belum ditutup. Closing historis menyimpan arsip transaksi dan ringkasan stok berdasarkan ledger tanggal terpilih tanpa mengubah saldo stok maupun transaksi hari berjalan.
- Filter tanggal grafik penjualan dan diagram omzet/keuntungan pada halaman Keuangan menjadi satu rentang bersama yang terpisah dari filter tanggal informasi keuangan.
- Kedua grafik Keuangan menggunakan rentang tanggal dan sumber data transaksi/omzet manual yang sama seperti grafik pada Dashboard.


## Revisi v2.2.37 — Optimasi persetujuan stok Mitra

- Persetujuan satu pengajuan Mitra tidak lagi menjalankan sinkronisasi saldo untuk seluruh katalog menu dan seluruh pergerakan stok harian.
- Jika tanggal saldo menu mitra belum selaras, saldo direkonstruksi dari ledger tanggal bisnis untuk menu yang sedang diproses saja; ledger lama tanpa `businessDate` memiliki fallback berdasarkan tanggal `createdAt`.
- Proses kedaluwarsa pengajuan tidak lagi dijalankan sebagai pekerjaan sampingan setiap kali pengajuan diterima; mekanisme pembaruan kedaluwarsa pada halaman Pengajuan Stok tetap tersedia.
- Data pergerakan stok hari ini dipakai bersama oleh halaman Pengajuan Stok dan Manajemen Mitra pada akun Superadmin saat keduanya memakai tanggal yang sama, sehingga listener yang sama tidak dibuka dua kali.
- Klik persetujuan ganda untuk pengajuan yang sama dicegah selama proses berjalan. Pesan kuota Firestore juga dibuat lebih jelas.
- `firestore.rules` dan `firestore.indexes.json` tidak diubah.
