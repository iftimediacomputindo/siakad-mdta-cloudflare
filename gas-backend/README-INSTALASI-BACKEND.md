# SIAKAD MDTA — Backend GAS Reviewed

Paket ini berisi 21 file backend asli dari `BACKUP_APPS.zip`, ditambah:
- `Installer.js` — helper instalasi satu instance madrasah.
- `BrandingService.js` — endpoint untuk mengambil identitas dan logo asli madrasah.
- Perubahan pada `Kode.js` — validasi secret gateway Netlify sebelum request diteruskan ke API.

## Temuan audit penting

1. Backend memakai Google Sheets sebagai database dengan 30 tabel.
2. `setupDatabase()` sudah idempoten: membuat tabel yang belum ada dan seed data awal bila tabel masih kosong.
3. Fungsi `insertRowObject()` dan `updateRowObject()` sudah membatalkan cache sheet terkait.
4. Frontend Netlify Function mengirim `_netlifyProxySecret`, tetapi `doPost()` backend awal belum memvalidasinya. Ini berarti secret gateway belum benar-benar melindungi endpoint GAS. Versi `Kode.js` di paket ini menambahkan validasi tersebut.
5. Profil madrasah sudah menyimpan `logo_file_id`. `BrandingService.js` menambahkan action `settings.branding.get` untuk mengirim logo sebagai Data URI kepada frontend setelah autentikasi.
6. Sinkronisasi tampilan setelah CRUD di perangkat yang melakukan perubahan harus tetap ditangani frontend setelah API mengembalikan `ok: true`. GAS/Google Sheets tidak menyediakan push WebSocket bawaan; sinkronisasi ke perangkat lain membutuhkan polling berkala atau layanan push tambahan.

## Instalasi satu madrasah

Setiap madrasah sebaiknya memiliki Spreadsheet, project/deployment GAS, Netlify site, dan secret sendiri.

1. Buat Google Spreadsheet kosong khusus madrasah.
2. Buka Apps Script dan masukkan seluruh file `.js` dari paket ini sebagai file script.
3. Pada **Project Settings → Script Properties**, isi:
   - `SPREADSHEET_ID` = ID Spreadsheet khusus madrasah.
   - `NETLIFY_API_SECRET` = secret acak minimal 32 karakter.
4. Jalankan `installMadrasahInstance()` dari editor Apps Script. Berikan izin Google yang diminta. Fungsi ini memvalidasi Spreadsheet dan menjalankan `setupDatabase()`.
   - Alternatif: isi kedua parameter saat menjalankan fungsi dari pemanggilan manual, misalnya `installMadrasahInstance('ID_SPREADSHEET', 'SECRET_ACAK_PANJANG')`. Jangan simpan secret di source code atau commit ke GitHub.
5. Simpan username/password administrator sementara yang dihasilkan saat setup. Login lalu segera ganti password.
6. Deploy Apps Script sebagai **Web App**, execute as pemilik/deployer, akses sesuai kebutuhan integrasi Netlify. URL yang dipakai harus URL `/exec`.
7. Di Netlify, atur environment variables:
   - `GAS_WEB_APP_URL` = URL Web App GAS `/exec`.
   - `NETLIFY_API_SECRET` = nilai yang sama persis dengan Script Property GAS.
8. Deploy ulang Netlify.

## Branding dinamis

Backend menambahkan action terproteksi:
- `settings.branding.get`

Setelah login, frontend dapat memanggil action ini dengan token sesi. Respons memuat `nama_madrasah`, `nsdt`, `logo_file_id`, dan `logo_data_uri` (jika file logo tersedia dan ukuran data URI tidak lebih dari 600 KB). Frontend perlu menerapkan `logo_data_uri` pada logo sidebar, header, login setelah sesi diketahui, favicon, dan ikon PWA. Jangan membungkus gambar dengan frame/border dekoratif.

Logo yang diunggah harus berupa gambar yang dapat dibaca oleh akun Google yang menjalankan GAS. Untuk performa terbaik gunakan PNG transparan atau WebP yang dioptimasi.

## CRUD dan realtime

- Backend melakukan penyimpanan ke Google Sheets secara sinkron dan mengembalikan hasil setelah operasi server selesai.
- Frontend harus menunggu respons sukses, lalu memperbarui state/list modul tanpa `window.location.reload()`.
- Jika perlu memuat ulang data modul, panggil endpoint list yang sesuai setelah operasi sukses; tampilkan error bila API gagal.
- Untuk memperbarui perangkat lain, gunakan polling ringan (misalnya interval 15–30 detik hanya saat tab aktif) atau layanan push. Jangan menyebutnya realtime instan jika hanya mengandalkan Google Sheets.

## Catatan keamanan

- Jangan pernah menaruh `NETLIFY_API_SECRET` di HTML, JavaScript frontend, repository publik, atau URL.
- Secret hanya berada di Script Properties GAS dan Environment Variables Netlify.
- Jika secret bocor, ganti di kedua tempat dan deploy ulang.
- Jangan memakai Spreadsheet yang sama untuk dua madrasah yang datanya harus terpisah.

## File yang disertakan

21 file backend dari arsip pengguna, plus:
- `Installer.js`
- `BrandingService.js`
- `README-INSTALASI-BACKEND.md`
