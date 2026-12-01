# KALAP Management System v2.2.26

## Pembaruan v2.2.26
- Riwayat/pencarian transaksi POS dipindahkan ke bawah area daftar menu dan keranjang.
- Daftar menu POS dan data PDF menu tersedia diurutkan alfabetis (A–Z) dengan urutan lokal Indonesia.
- PDF menu tersedia memakai latar merah KALAP, teks putih, dan garis pemisah krem-khaki; label kolom "Nama menu" dan "Harga" dihilangkan, sedangkan nama menu dan harga tetap ditampilkan.
- Halaman Closing saat dibuka menggunakan tanggal real-time Asia/Jakarta, bukan otomatis memilih tanggal closing terakhir.
- Tombol/status Closing mengikuti tanggal yang sedang dipilih. Closing lama yang sudah selesai menampilkan aksi "Batalkan Closing" untuk Superadmin.
- Pembatalan closing tanggal lampau hanya membatalkan status closing dan mempertahankan arsip ringkasan; stok hari berjalan tidak ditimpa snapshot stok dari tanggal lama. Pembatalan closing hari ini tetap memakai pemulihan snapshot seperti sebelumnya.
- Saat tanggal Jakarta berganti ketika halaman Closing sedang terbuka, tanggal pilihan otomatis maju ke tanggal baru.

## Fitur yang dipertahankan dari v2.2.25
- Status cetak stiker Mitra aktif selama 24 jam sejak `printedAt`, lalu kembali tidak aktif tanpa menghapus riwayat pengajuan.
- Optimasi render awal Dashboard dan pembacaan Firestore yang tidak diperlukan.
- Pengamanan input stok agar pengajuan Mitra tidak menggandakan input manual tim.
- Pencarian transaksi POS, riwayat transaksi dengan searchbar/pagination, dan ekspor PDF menu tersedia.
- Firestore Rules, indeks, konfigurasi Firebase, dan alur transaksi tetap dipertahankan dari paket v2.2.25.

## Berkas paket
- `index.html`: aplikasi KALAP v2.2.26.
- `service-worker.js`: cache shell v2.2.26.
- `firestore.rules`, `firestore.indexes.json`, `manifest.webmanifest`, ikon, dan berkas pendukung dipertahankan dari paket sebelumnya.

## Pemasangan
1. Cadangkan berkas hosting sebelum mengganti file.
2. Ganti `index.html` dan `service-worker.js` di hosting dengan versi paket ini.
3. Pertahankan `firestore.rules`, `firestore.indexes.json`, `manifest.webmanifest`, serta folder `icons/` yang sudah ada di hosting; tidak ada perubahan Rules yang diperlukan untuk pembaruan ini.
4. Lakukan hard refresh (`Ctrl + Shift + R`) dan pastikan aplikasi menampilkan v2.2.26.

## Catatan pengujian
- Pemeriksaan sintaks JavaScript dilakukan menggunakan Node.js.
- Logika tanggal closing, status tanggal terpilih, pengurutan alfabetis, dan struktur PDF diperiksa secara statis.
- Operasi Firestore nyata dan proses cetak fisik tidak dapat dijalankan dari lingkungan ini; uji pembatalan closing tanggal lampau dan hari ini pada salinan/staging sebelum penggunaan produksi.
