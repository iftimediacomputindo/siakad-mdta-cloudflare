# Ringkasan Audit Backend SIAKAD MDTA

## Cakupan
Diperiksa 21 file JavaScript Google Apps Script dari `BACKUP_APPS.zip`.

## Arsitektur teramati
- Database: Google Sheets, skema 30 tabel.
- Entry point: `doGet`, `doPost`, `apiDispatch` di `Kode.js`.
- Autentikasi: token sesi disimpan sebagai hash di sheet USERS.
- Hak akses: role-based permission.
- Penyimpanan: `insertRowObject` dan `updateRowObject`.
- Cache: CacheService dengan TTL singkat/panjang.
- Logo: `MADRASAH.logo_file_id`, upload ke Drive, konversi Data URI tersedia untuk dokumen.

## Temuan
1. `doPost` awal menerima body JSON dan langsung memanggil `apiDispatch`, tanpa memvalidasi `_netlifyProxySecret` yang disisipkan Netlify Function. Patch pada paket ini menambahkan validasi secret.
2. `setupDatabase()` sudah membuat tabel berdasarkan DATABASE_SCHEMA dan seed data awal. Instalasi per madrasah dapat dilakukan dengan Spreadsheet dan deployment GAS terpisah.
3. `insertRowObject` dan `updateRowObject` memanggil `invalidateSheetCache` setelah perubahan.
4. Action `settings.branding.get` belum ada pada router awal. Paket ini menambahkannya melalui `BrandingService.js`.
5. Backend ini tidak memiliki mekanisme push realtime lintas perangkat. Tampilan pada perangkat pelaku CRUD harus diperbarui frontend setelah respons API sukses; sinkronisasi lintas perangkat membutuhkan polling/push.
6. ZIP backend tidak memuat HTML frontend atau Netlify Function. Karena itu integrasi UI logo, navbar, dan state CRUD tidak dapat diverifikasi hanya dari arsip ini.

## Batas audit
Tidak menjalankan fungsi Apps Script terhadap Spreadsheet nyata, tidak menguji izin Drive, dan tidak menguji deployment Web App live. Uji staging tetap wajib sebelum mengganti produksi.
