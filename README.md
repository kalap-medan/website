# KALAP Management System v2.3.3

## Revisi v2.3.3 — Cabang dibuat Superadmin, penempatan SPV/Kasir wajib

- Login Superadmin, SPV, dan Kasir tidak menjalankan migrasi otomatis. Superadmin tetap dapat login sebagai akun pusat tanpa harus menunggu inisialisasi cabang.
- Superadmin membuat cabang melalui **Navbar → Cabang → Tambah Cabang**. Cabang pertama memakai ID tetap `cabang-1` untuk menampung data operasional lama; cabang berikutnya langsung tersimpan sebagai cabang terpisah.
- Setelah cabang pertama dibuat, aplikasi meminta Cloud Function `initializeBranchData` menghubungkan data operasional lama ke cabang tersebut. Jika gagal, Superadmin dapat mengulanginya dari banner Dashboard pusat. Fungsi tidak membuat cabang sendiri.
- Migrasi tidak lagi mengubah atau menempatkan akun SPV/Kasir secara otomatis. Akun SPV/Kasir harus dibuat melalui **Akun Pengguna** dengan memilih cabang aktif. Akun tanpa penempatan cabang tidak dapat masuk ke workspace operasional.
- Firestore Rules mengizinkan SPV/Kasir membaca dokumen cabang yang ditugaskan saja; daftar dan pengelolaan seluruh cabang tetap khusus Superadmin.
- Alur login, data, dan pengelolaan Mitra tidak diubah pada tahap ini.
- Cache PWA diperbarui ke v2.3.3.

## Cakupan sistem multi-cabang yang tetap berlaku dari v2.3.0

- Superadmin menjadi akun pusat tanpa penempatan cabang. Dashboard pusat menggabungkan informasi seluruh cabang.
- Navbar Superadmin memiliki menu **Cabang** berisi daftar cabang dan tombol **Tambah Cabang**. Memilih cabang membuka workspace operasional cabang tersebut.
- Pembuatan akun SPV dan Kasir mewajibkan penempatan ke satu cabang. Hak akses operasional mengikuti cabang pada profil akun.
- Data operasional diberi `branchId`; query, cache browser, transaksi, stok, dan closing dibedakan per cabang. Cabang 1 mempertahankan ID closing lama berdasarkan tanggal agar riwayat sebelumnya tetap cocok. Cabang lain memakai ID closing gabungan cabang dan tanggal.
- Grafik garis pada Dashboard pusat menampilkan garis berbeda untuk setiap cabang. Grafik lingkaran Dashboard menunjukkan kontribusi omzet setiap cabang dan total omzet gabungan di tengah. Grafik pembagian keuntungan di halaman Keuangan tetap dipertahankan.
- Pemisahan akun dan data Mitra belum dilakukan pada tahap ini; alur Mitra tetap seperti sebelumnya.

**Penting:** buat backup/export Firestore sebelum deploy. Ikuti urutan pada `MULTI_CABANG_SETUP.md`. Jangan deploy Rules sebelum file hosting dan Cloud Function baru siap, dan pastikan migrasi Cabang 1 selesai sebelum menguji login SPV/Kasir yang belum memiliki penempatan.

Berkas lengkap dan urutan deploy GitHub Hosting dijelaskan di `MULTI_CABANG_SETUP.md`.

---

## Revisi v2.2.42 — Loading login, penghapusan Mitra, dan indeks closing

- Login menampilkan loading overlay saat aplikasi menginisialisasi Firebase, memverifikasi kredensial, dan memeriksa profil akses. Pada login pertama tanpa cache, halaman tidak lagi tampak diam saat profil sedang dimuat; dashboard dibuka setelah profil akses berhasil dimuat. Pada sesi yang memiliki cache profil, dashboard dapat tampil lebih cepat dari cache lalu diverifikasi ulang di background.
- Penghapusan Mitra dan penghapusan akun Mitra dari halaman Akun Pengguna menampilkan loading overlay selama proses pembersihan, bukan hanya mengubah teks tombol.
- Query ringkasan closing `partnerSummaries` memakai indeks cakupan `COLLECTION_GROUP` untuk `partnerId` dan `partnerName`. Indeks cakupan koleksi biasa tetap dipertahankan.
- Pembacaan transaksi dalam proses penghapusan dijalankan per kelompok paralel terbatas; pencarian cashflow cadangan tidak diulang setelah hasilnya sudah diperoleh.
- Cloud Function menghapus identitas Authentication dalam kelompok paralel terbatas. UID yang sudah tidak ada di Authentication tetap diperlakukan sebagai kondisi selesai, sehingga penghapusan dapat dilanjutkan saat dicoba ulang.
- Tidak mengubah Firestore Rules, struktur dokumen, alur POS, stok, closing, keuangan, maupun tampilan halaman lain.

### Deploy revisi v2.2.42

1. Dari folder proyek, deploy indeks Firestore: `firebase deploy --only firestore:indexes`. Jika Firebase CLI menampilkan indeks lama yang belum tercantum di file lokal, pilih **No** untuk mempertahankan indeks tersebut; jangan menyetujui penghapusan indeks lama.
2. Tunggu sampai indeks `partnerSummaries` untuk `partnerId` dan `partnerName` berstatus **Enabled** di Firebase Console → Firestore Database → Indexes.
3. Deploy Cloud Function yang diperbarui: `firebase deploy --only functions:deletePartnerAuthUsers`.
4. Unggah `index.html` dan `service-worker.js` terbaru ke hosting KALAP, lalu lakukan hard refresh (`Ctrl + Shift + R`).

Indeks dan Cloud Function perlu dideploy ke project `kalap-63628`; memperbarui file hosting saja belum menerapkan perubahan server tersebut.

## Revisi v2.2.41 — Penghapusan permanen akun Mitra

- Ketika Superadmin menghapus Mitra, seluruh data Firestore yang terkait tetap dibersihkan melalui alur penghapusan yang ada: profil akses, data Mitra, menu aktif/nonaktif, arsip menu, pengajuan stok, kunci pengajuan, pergerakan stok, permintaan cetak stiker, penjualan Mitra, pembayaran, dan ringkasan closing.
- Bagian transaksi yang hanya berisi item Mitra tersebut dihapus beserta cashflow transaksinya. Jika transaksi memuat item dari Mitra lain, hanya item milik Mitra yang dihapus; item dan total Mitra lain tetap dipertahankan.
- Identitas login Firebase Authentication Mitra juga dihapus melalui Cloud Function dengan Admin SDK. Penghapusan ini membuat email dapat didaftarkan kembali setelah akun lama berhasil dihapus.
- Penghapusan akun Mitra yatim dari halaman Akun Pengguna juga menghapus identitas Authentication tanpa menghapus data Mitra lain yang mungkin sudah ditautkan ke akun berbeda.
- Akun lama yang sebelumnya sudah terhapus dari aplikasi tetapi identitas Authentication-nya masih tertinggal perlu dibersihkan satu kali secara manual di Firebase Console → Authentication → Users.
- Tidak mengubah Firestore Rules, indeks, alur POS, stok, closing, keuangan, maupun tampilan halaman lain.

### Deploy Cloud Function (wajib sebelum memakai penghapusan Mitra)

Cloud Function diperlukan karena browser tidak boleh memakai Admin SDK untuk menghapus akun Authentication milik pengguna lain. Project sudah diarahkan ke `kalap-63628` melalui `.firebaserc`, dan fungsi ditempatkan di region Jakarta (`asia-southeast2`).

1. Pasang Node.js 22 dan Firebase CLI (`npm install -g firebase-tools`).
2. Buka terminal pada folder hasil ekstrak proyek KALAP.
3. Jalankan `firebase login` menggunakan akun Google yang memiliki akses Owner pada project `kalap-63628`.
4. Jalankan `npm install --prefix functions`.
5. Jalankan `firebase deploy --only functions:deletePartnerAuthUsers`.
6. Setelah deployment berhasil, unggah `index.html` dan `service-worker.js` yang baru ke tempat hosting web KALAP, lalu lakukan hard refresh (`Ctrl + Shift + R`).

Deployment hanya mengirim Cloud Function `deletePartnerAuthUsers`; tidak memublikasikan ulang Firestore Rules atau indeks.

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

## Revisi v2.2.39 — Ekspor menu aktif dan masa tampil status stiker

- Tombol CSV pada **Semua Menu KALAP** sekarang mengekspor hanya menu aktif yang belum dihapus. Menu nonaktif tidak lagi disertakan; nama berkas juga menggunakan `KALAP-menu-aktif`.
- Ekspor PDF menu tersedia hari ini, menu aktif, dan menu nonaktif tetap dipertahankan.
- Di halaman **Cetak stiker** Mitra, status tidak tampil sebelum ada pengajuan.
- Pengajuan yang belum dicetak menampilkan status **Belum dicetak**. Setelah Admin menyelesaikan proses cetak, status berubah menjadi **Sudah dicetak**.
- Status **Sudah dicetak** dihitung selama tepat 1 × 24 jam sejak `printedAt`, lalu disembunyikan otomatis. Jika ada beberapa pengajuan, status yang masih berlaku ditampilkan terpisah.
- Tidak mengubah Firestore Rules, indeks, struktur koleksi, atau alur persetujuan stok.

## Revisi v2.2.38 — Perbaikan proses persetujuan stok

- Menghapus pembacaan cadangan dua query besar hingga 10.000 catatan per query yang sebelumnya dijalankan ketika listener stok harian belum siap. Pembacaan cadangan tersebut dapat memperlambat persetujuan dan menghabiskan kuota Firestore.
- Menghapus pembacaan server tambahan untuk dokumen menu sebelum transaksi persetujuan.
- Proses persetujuan sekarang menggunakan hasil listener stok harian yang sudah aktif. Jika data belum siap, proses menunggu sampai 12 detik; jika masih belum siap, persetujuan dibatalkan sebelum penulisan stok dilakukan.
- Sinkronisasi saldo untuk menu yang tanggal saldonya belum sesuai tetap dihitung dari pergerakan stok pada tanggal bisnis yang sama, tetapi menggunakan data listener yang telah dimuat.
- Pesan kesalahan kini menampilkan tahap dan kode error agar gangguan `unavailable`, kuota, batas waktu, dan konflik transaksi tidak disamakan dengan masalah internet.
- Tidak mengubah alur input stok manual, tampilan halaman, Firestore Rules, indeks, atau skema koleksi.

## Berkas dan pemasangan

- `index.html`: aplikasi KALAP v2.2.42.
- `service-worker.js`: cache shell v2.2.42 agar file baru dimuat.
- `functions/index.js` dan `functions/package.json`: Cloud Function untuk menghapus akun login Mitra melalui Admin SDK.
- `firebase.json` dan `.firebaserc`: konfigurasi deployment yang menunjuk ke project `kalap-63628`.
- `firestore.rules` dan `firestore.indexes.json` dipertahankan tanpa perubahan.

Setelah Cloud Function berhasil di-deploy, ganti `index.html` dan `service-worker.js` di hosting web KALAP, lalu lakukan hard refresh (`Ctrl + Shift + R`). Tidak perlu memublikasikan ulang Firestore Rules maupun indeks untuk revisi ini.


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


## Revisi v2.2.40 — Ringkasan dashboard harian SPV dan persentase sisa stok

- Dashboard SPV menampilkan ringkasan penjualan, barang masuk, barang terjual, pengeluaran, transaksi terbaru, dan ringkasan sisa stok berdasarkan hari Jakarta saat ini. Filter tanggal hanya memengaruhi grafik penjualan.
- Ringkasan stok SPV mengganti pengajuan stok menunggu menjadi sisa stok dan menampilkan persentase sisa terhadap jumlah stok masuk hari ini.
- Dashboard Superadmin hanya mendapatkan tambahan persentase sisa stok di samping jumlah sisa; informasi lain dan perilaku filter tanggalnya tetap.
- Dashboard Mitra tidak diubah.
