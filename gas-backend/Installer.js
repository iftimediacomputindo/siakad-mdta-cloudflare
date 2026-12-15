/**
 * INSTALLER INSTANCE SIAKAD MDTA
 *
 * Jalankan installMadrasahInstance() satu kali dari editor Apps Script
 * setelah membuat Spreadsheet khusus untuk madrasah.
 *
 * Isi SPREADSHEET_ID dan NETLIFY_API_SECRET pada Script Properties terlebih
 * dahulu, atau panggil fungsi dengan parameter yang sesuai.
 */
function installMadrasahInstance(spreadsheetId, netlifyApiSecret) {
  const props = PropertiesService.getScriptProperties();
  const id = String(spreadsheetId || props.getProperty('SPREADSHEET_ID') || '').trim();
  const secret = String(netlifyApiSecret || props.getProperty('NETLIFY_API_SECRET') || '').trim();

  if (!id) {
    throw new Error('SPREADSHEET_ID wajib diisi dengan ID Google Spreadsheet milik madrasah ini.');
  }
  if (secret.length < 32) {
    throw new Error('NETLIFY_API_SECRET wajib berupa secret acak minimal 32 karakter.');
  }

  // Validasi akses Spreadsheet sebelum menyimpan konfigurasi.
  const ss = SpreadsheetApp.openById(id);
  props.setProperties({
    SPREADSHEET_ID: id,
    NETLIFY_API_SECRET: secret
  }, false);

  const setup = setupDatabase();

  return {
    success: true,
    spreadsheetName: ss.getName(),
    spreadsheetId: id,
    setup: setup,
    message: 'Instance SIAKAD MDTA berhasil diinisialisasi. Simpan kredensial administrator awal secara aman.'
  };
}

/**
 * Pemeriksaan konfigurasi instance tanpa mengubah data.
 */
function checkMadrasahInstanceConfig() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SPREADSHEET_ID') || '';
  const secret = props.getProperty('NETLIFY_API_SECRET') || '';
  let spreadsheetName = '';

  if (id) {
    try {
      spreadsheetName = SpreadsheetApp.openById(id).getName();
    } catch (err) {
      throw new Error('SPREADSHEET_ID tersimpan tetapi tidak dapat diakses: ' + err.message);
    }
  }

  return {
    spreadsheetConfigured: Boolean(id),
    spreadsheetName: spreadsheetName,
    proxySecretConfigured: secret.length >= 32,
    proxySecretLength: secret.length
  };
}
