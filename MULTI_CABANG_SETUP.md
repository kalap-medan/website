# Panduan pemasangan KALAP Multi-Cabang v2.3.1

## Perubahan yang termasuk

1. **Superadmin pusat** tidak melekat pada cabang. Dashboard pusat merangkum seluruh cabang.
2. Menu navbar **Cabang** menampilkan daftar cabang dan tombol **Tambah Cabang**. Setiap cabang membuka workspace operasional khusus.
3. Akun **SPV dan Kasir** wajib ditetapkan ke satu cabang saat dibuat. Akun tersebut tetap memakai fitur role yang sama seperti sebelumnya, tetapi data operasionalnya dibatasi ke cabang yang ditetapkan.
4. Transaksi, menu, stok, pergerakan stok, pengajuan stok, closing, cashflow, dan pembukuan manual diberi `branchId`. Cache browser juga dipisahkan per cabang.
5. **Mitra belum dipisahkan** pada tahap ini. Data dan akun Mitra tetap mengikuti alur lama.

## Migrasi data lama

- Seluruh data operasional lama yang belum memiliki `branchId` akan ditetapkan sebagai **Cabang 1** (`cabang-1`).
- Dokumen lama tidak dihapus dan ID transaksi/menu/closing yang sudah ada tetap dipertahankan. ID closing Cabang 1 tetap memakai `YYYY-MM-DD`; cabang lain memakai `branchId__YYYY-MM-DD`.
- Akun SPV/Kasir yang sudah ada dan belum memiliki cabang akan ditempatkan otomatis ke Cabang 1 saat migrasi pertama.
- Cloud Function `initializeBranchData` berjalan otomatis di latar belakang setelah Superadmin berhasil login. Kegagalan migrasi tidak memblokir login akun pusat; status dan tombol **Coba lagi** akan muncul di dashboard. Function memakai penanda migrasi satu kali agar proses yang sudah berhasil tidak diulang.

**Sebelum memulai:** buat backup/export Firestore dan simpan salinan folder proyek lama. Lakukan pemasangan pada waktu operasional sedang dihentikan sementara; jangan biarkan SPV/Kasir login di tengah migrasi dan pergantian Rules.

## Urutan pemasangan untuk GitHub Hosting

Folder `.firebaserc` pada paket ini menunjuk ke project Firebase `kalap-63628`. Pastikan akun CLI memiliki hak akses yang sesuai. Jalankan perintah dari folder proyek hasil ekstrak.

1. Pasang Node.js 22 dan Firebase CLI, lalu login serta pastikan project aktif:

   ```bash
   npm install -g firebase-tools
   firebase login
   firebase use kalap-63628
   npm install --prefix functions
   ```

2. Deploy indeks Firestore yang menyertakan `branchId`:

   ```bash
   firebase deploy --only firestore:indexes
   ```

   Tunggu sampai semua indeks baru berstatus **Enabled** di Firebase Console → Firestore Database → Indexes. Jangan lanjut ke uji operasional jika indeks masih **Building**.

3. Deploy Cloud Function migrasi:

   ```bash
   firebase deploy --only functions:initializeBranchData
   ```

4. Unggah/commit file aplikasi baru ke repository GitHub yang menjadi sumber GitHub Pages, minimal `index.html` dan `service-worker.js`. Sertakan juga file proyek yang berubah (`firestore.rules`, `firestore.indexes.json`, `functions/index.js`, `functions/package.json`, `functions/package-lock.json`, `firebase.json`, dan README/panduan ini) pada repository sumber agar konfigurasi deployment tetap sinkron. Jangan menghapus aset/icon yang sudah ada di repository hosting.

5. Buka aplikasi hasil hosting yang baru dan login memakai akun **Superadmin pusat**. Login akan berhasil terlepas dari proses migrasi. Setelah dashboard terbuka, aplikasi menjalankan `initializeBranchData` di latar belakang. Pastikan proses berhasil dan menu **Cabang → Cabang 1** muncul. Tahap ini menambahkan `branches/cabang-1`, mengisi `branchId: "cabang-1"` pada data lama, dan menempatkan SPV/Kasir lama ke Cabang 1. Jika migrasi gagal, baca pesan di dashboard dan gunakan **Coba lagi** setelah memperbaiki penyebabnya.

6. Setelah migrasi Cabang 1 berhasil, deploy Firestore Rules baru:

   ```bash
   firebase deploy --only firestore:rules
   ```

7. Logout lalu login kembali sebagai Superadmin. Pastikan data lama terlihat pada Cabang 1. Setelah itu akun SPV/Kasir dapat login kembali dan hanya melihat data cabangnya. Buat cabang berikutnya melalui **Navbar → Cabang → Tambah Cabang**, lalu buat akun SPV/Kasir melalui **Akun Pengguna** dengan memilih cabang tujuan.

## Pengujian awal yang disarankan

- Pastikan Dashboard pusat menampilkan total data/omzet Cabang 1.
- Tambahkan Cabang 2, lalu buat satu akun SPV khusus Cabang 2.
- Pastikan workspace Cabang 2 kosong dari transaksi/stok Cabang 1, lalu buat transaksi uji di Cabang 2.
- Kembali ke Dashboard pusat dan pastikan grafik garis Cabang 1 dan Cabang 2 mempunyai warna berbeda serta total omzet gabungan berubah sesuai transaksi uji.
- Pastikan closing pada tanggal yang sama di Cabang 1 dan Cabang 2 tidak saling mengunci.
- Login dengan SPV Cabang 1 dan SPV Cabang 2 secara bergantian untuk memastikan data tidak tercampur.

## Catatan penting

- **Jangan menghapus atau mengedit manual `systemMeta/branchMigrationV1`** setelah migrasi berhasil. Penanda ini mencegah migrasi penuh dijalankan ulang.
- Jangan membuat SPV/Kasir untuk cabang baru melalui cara manual di Firestore; gunakan menu **Akun Pengguna** agar `branchId` dan `branchName` tersimpan dengan benar.
- Akun Superadmin tetap bersifat pusat. Untuk input omzet manual atau pembukuan manual, pilih cabang terlebih dahulu dari menu Cabang agar catatan masuk ke cabang yang tepat.
- Transferan Mitra dan pengelolaan Mitra belum dipisahkan berdasarkan cabang pada versi ini, sesuai ruang lingkup tahap pertama.
- `functions/node_modules` tidak disertakan dalam paket. Folder itu dibuat kembali melalui `npm install --prefix functions`; tidak perlu diunggah ke GitHub.
- Paket RAR sumber yang diterima tidak menyertakan folder aset `icons/`. Jika repository GitHub kamu memiliki ikon tersebut, pertahankan folder itu saat memperbarui file.
- File Firestore Rules telah diperbarui, tetapi tidak dapat dikompilasi oleh Firebase CLI/Emulator di lingkungan pemeriksaan ini. Deploy dan periksa hasilnya di project uji terlebih dahulu sebelum menerapkannya ke project produksi. Tidak ada deploy atau perubahan ke Firebase produksi yang dilakukan dari sesi ini.
