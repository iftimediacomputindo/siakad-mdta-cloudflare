# SIAKAD MDTA — Cloudflare Pages Edition

Paket ini menggunakan Cloudflare Pages + Pages Functions. Tidak memerlukan Netlify.

## Isi
- `site/`: source frontend.
- `functions/api.js`: API proxy `/api` menuju Google Apps Script.
- `functions/manifest.js`: manifest dinamis `/manifest`.
- `scripts/build-site.mjs`: build frontend ke `dist` dan menghasilkan `dist/_routes.json`.
- `gas-backend/`: backend GAS hasil review, termasuk validasi secret dan BrandingService.

## Prasyarat backend
Gunakan file-file di `gas-backend/` pada project Google Apps Script yang sesuai. Backend awal dari `BACKUP_APPS.zip` belum memvalidasi secret proxy. Versi `gas-backend/Kode.js` pada paket ini menambahkan validasi `body._netlifyProxySecret` dan action `settings.branding.get`.

Di Apps Script > Project Settings > Script Properties, set: 
- `SPREADSHEET_ID`: ID spreadsheet madrasah.
- `NETLIFY_API_SECRET`: secret acak minimal 32 karakter. Nama properti dipertahankan agar kompatibel dengan backend GAS hasil review, meskipun gateway sekarang Cloudflare.

Pastikan backend GAS yang dipasang adalah versi pada folder `gas-backend`, bukan file `Kode.js` lama dari backup awal. Deploy sebagai Web App dan gunakan URL `/exec`.

## Deploy melalui Dashboard Cloudflare
1. Push isi folder project ini ke repository GitHub (isi folder, bukan folder pembungkus ZIP).
2. Cloudflare Dashboard > Workers & Pages > Create application > Pages > Connect to Git.
3. Pilih repository.
4. Framework preset: `None`; Production branch: `main`; Root directory: `/`; Build command: `npm run build`; Build output directory: `dist`.
5. Save and Deploy.
6. Project > Settings > Variables and Secrets > Production: tambahkan `GAS_WEB_APP_URL` sebagai variable dan `NETLIFY_API_SECRET` sebagai secret. Nilainya harus sama persis dengan Script Property GAS.
7. Jalankan redeploy setelah menambahkan atau mengubah binding.

## Build lokal (opsional)
Gunakan Node.js 20 atau versi LTS yang didukung. Jalankan `npm install`, kemudian `npm run build`. Folder `dist` harus berisi `index.html`, aset, `sw.js`, dan `_routes.json`. Folder `functions` tetap di root repository; jangan pindahkan ke `site` atau `dist`.

## Endpoint
- `POST /api`: API proxy ke GAS.
- `GET /manifest`: manifest PWA dinamis.
- Asset statis dilayani langsung dari Pages; `_routes.json` membatasi Functions hanya untuk dua route tersebut.

## Pengujian wajib
1. Buka `/manifest` dan pastikan JSON manifest tampil.
2. Login melalui aplikasi.
3. Uji `system.ping`, dashboard, tambah/edit/hapus data.
4. Uji upload logo dan tampilan logo pada halaman setelah login.
5. Uji sidebar desktop/mobile, PWA, serta service worker.
6. Periksa Functions logs jika `/api` gagal.

## Keamanan dan batasan
- Jangan commit `.dev.vars`, token, secret, atau file kredensial.
- Secret hanya disimpan pada Cloudflare Pages Secret dan GAS Script Properties.
- Fungsi ini mengandalkan validasi secret pada GAS hasil review. Jangan deploy frontend ke produksi jika backend GAS masih versi awal tanpa validasi secret.
- Google Apps Script dan Sheets tetap memiliki kuota dan batas eksekusi sendiri.
- Paket ini tidak memindahkan database dan tidak membuat satu database bersama untuk banyak madrasah. Setiap madrasah harus memakai GAS, spreadsheet, secret, dan konfigurasi Pages masing-masing.
- Netlify Functions telah dihapus dari edisi ini. Jangan arahkan frontend kembali ke `/.netlify/functions/*`.
