# Panduan Instalasi SIAKAD MDTA untuk Madrasah Baru

Paket ini adalah **frontend + Netlify Functions**. Database akademik dan autentikasi tetap dilayani backend Google Apps Script (GAS). Setiap madrasah sebaiknya memiliki instance, spreadsheet, deployment GAS, dan secret sendiri agar data tidak tercampur.

## A. Yang perlu disiapkan

- Akun GitHub.
- Akun Netlify.
- Google Spreadsheet khusus madrasah.
- Backend Google Apps Script yang kompatibel dengan kontrak `apiDispatch` pada frontend.
- URL Web App GAS berakhiran `/exec`.
- Secret acak untuk komunikasi proxy Netlify ke backend GAS.

> **Penting:** Source code backend GAS dan skema spreadsheet tidak termasuk dalam paket ZIP ini. Tanpa backend GAS yang sesuai, aplikasi dapat ter-deploy tetapi login, penyimpanan CRUD, dan data akademik tidak akan berfungsi.

## B. Instalasi untuk madrasah baru

1. Buat salinan repository ini di akun GitHub milik madrasah/penyedia.
2. Buat Google Spreadsheet baru khusus madrasah tersebut.
3. Salin/deploy backend GAS yang kompatibel, lalu hubungkan ke Spreadsheet baru.
4. Deploy GAS sebagai Web App dan salin URL `/exec`.
5. Di Netlify, pilih **Add new site → Import an existing project** dan hubungkan repository GitHub.
6. Atur:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
   - **Functions directory:** `netlify/functions`
7. Buka **Site configuration → Environment variables**, lalu tambahkan:
   - `GAS_WEB_APP_URL` = URL Web App GAS madrasah baru.
   - `NETLIFY_API_SECRET` = secret acak yang sama dengan nilai yang diverifikasi backend GAS.
8. Jalankan **Deploys → Trigger deploy → Clear cache and deploy site**.
9. Buka URL Netlify, login menggunakan akun administrator yang dibuat di backend.
10. Buka **Pengaturan & User → Profil/Identitas Madrasah**, lengkapi profil, lalu unggah logo madrasah.

## C. Logo dan identitas

Logo yang diunggah melalui Profil Madrasah digunakan sebagai logo asli tanpa frame dekoratif pada area branding aplikasi. Frontend menggunakan `logo_file_id`/URL logo yang dikembalikan backend untuk memperbarui sidebar, header, halaman login, favicon, dan manifest PWA.

Agar logo tampil di semua perangkat:
- Pastikan file logo dapat diakses oleh browser melalui URL thumbnail/URL publik yang dikembalikan backend.
- Setelah mengganti logo, lakukan hard refresh jika browser masih menampilkan favicon lama.
- Untuk ikon aplikasi yang telah di-install ke layar utama, mungkin perlu menghapus shortcut lama dan memasang ulang karena sebagian sistem operasi menyimpan ikon PWA.

## D. CRUD tanpa reload browser

Setiap operasi tulis yang berhasil dikonfirmasi API (misalnya tambah, ubah, hapus, impor, persetujuan, atau penugasan) akan memicu pembaruan modul aktif di dalam SPA. Browser tidak melakukan full page reload. Jika backend mengembalikan error, frontend tidak menganggap data berhasil disimpan.

**Batasan realtime:** Ini memastikan tampilan pengguna yang melakukan CRUD diperbarui setelah server mengonfirmasi penyimpanan. Sinkronisasi instan ke browser pengguna lain/perangkat lain memerlukan dukungan backend tambahan (misalnya polling terjadwal atau layanan push). Paket frontend ini tidak dapat menjamin push realtime lintas perangkat tanpa perubahan pada backend GAS.

## E. Isolasi setiap madrasah

Untuk setiap madrasah baru, buat konfigurasi terpisah:
- Repository atau branch deployment sendiri.
- Site Netlify sendiri.
- `GAS_WEB_APP_URL` sendiri.
- `NETLIFY_API_SECRET` sendiri.
- Spreadsheet dan deployment GAS sendiri.
- Akun administrator sendiri.

Jangan menggunakan spreadsheet atau secret yang sama untuk dua madrasah berbeda jika data mereka harus terisolasi.

## F. Checklist pengujian sebelum digunakan

- [ ] Login dan logout administrator.
- [ ] Tambah, edit, dan hapus data santri.
- [ ] Tambah dan edit data guru.
- [ ] Uji data kelas/rombel, jadwal, presensi, nilai, rapor, dan keuangan sesuai role.
- [ ] Pastikan daftar pada modul aktif berubah tanpa refresh browser setelah CRUD sukses.
- [ ] Pastikan kegagalan API menampilkan pesan error.
- [ ] Uji sidebar desktop dalam keadaan normal dan collapsed; logo harus tampil utuh.
- [ ] Uji bottom navigation mobile: Dashboard, Santri, Guru, Kelas, Menu.
- [ ] Unggah logo dan periksa sidebar, header, login, favicon, serta ikon PWA.
- [ ] Pastikan akun, spreadsheet, dan data milik madrasah ini terpisah dari madrasah lain.
