/**
 * Endpoint identitas visual madrasah untuk frontend.
 * Mengembalikan logo asli sebagai Data URI agar browser tidak bergantung
 * pada URL publik Google Drive dan tidak perlu menambahkan frame dekoratif.
 *
 * Disarankan memanggil endpoint ini setelah login dan cache hasilnya di frontend.
 */
function getMadrasahBranding(sessionUser) {
  if (!sessionUser || !sessionUser.id) throw new Error('UNAUTHORIZED: Sesi tidak valid.');

  const madrasah = getSheetObjects(SHEETS.MADRASAH, true)[0] || {};
  const result = {
    nama_madrasah: madrasah.nama_madrasah || APP_CONFIG.APP_NAME,
    nsdt: madrasah.nsdt || '',
    logo_file_id: madrasah.logo_file_id || '',
    updated_at: madrasah.updated_at || ''
  };

  if (result.logo_file_id) {
    const dataUri = getDriveImageAsDataUri(result.logo_file_id);
    // Batasi payload API supaya branding tidak memperlambat semua request.
    if (dataUri && dataUri.length <= 600000) {
      result.logo_data_uri = dataUri;
    } else if (dataUri) {
      result.logo_data_uri = '';
      result.logo_warning = 'Ukuran logo terlalu besar untuk dikirim sebagai data URI. Gunakan PNG/WebP teroptimasi.';
    } else {
      result.logo_data_uri = '';
      result.logo_warning = 'File logo tidak dapat dibaca dari Google Drive.';
    }
  } else {
    result.logo_data_uri = '';
  }

  return result;
}
