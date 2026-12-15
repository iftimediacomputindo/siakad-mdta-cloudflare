/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: DriveService.gs
 * Deskripsi: Manajemen Folder Google Drive, Unggah Pas Foto/Logo/TTD,
 *            Konversi Data URI untuk Cetak Rapor, & Arsip PDF Rapor
 * ============================================================================
 */

const DRIVE_FOLDERS = {
  ROOT: 'SIAKAD_MDTA_FILES',
  FOTO_SISWA: 'PAS_FOTO_SISWA',
  LOGO_MADRASAH: 'LOGO_MADRASAH',
  TTD_DIGITAL: 'TTD_DIGITAL',
  ARSIP_RAPOR: 'ARSIP_RAPOR_PDF'
};

/**
 * Mengambil atau membuat folder terstruktur di Google Drive
 * @param {string} subFolderName
 * @returns {GoogleAppsScript.Drive.Folder}
 */
function getOrCreateDriveSubFolder(subFolderName) {
  const props = PropertiesService.getScriptProperties();
  let rootId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  let rootFolder = null;

  if (rootId) {
    try {
      rootFolder = DriveApp.getFolderById(rootId);
    } catch (e) {
      rootFolder = null;
    }
  }

  if (!rootFolder) {
    const existing = DriveApp.getFoldersByName(DRIVE_FOLDERS.ROOT);
    rootFolder = existing.hasNext() ? existing.next() : DriveApp.createFolder(DRIVE_FOLDERS.ROOT);
    props.setProperty('DRIVE_ROOT_FOLDER_ID', rootFolder.getId());
  }

  if (!subFolderName) return rootFolder;

  const subIter = rootFolder.getFoldersByName(subFolderName);
  return subIter.hasNext() ? subIter.next() : rootFolder.createFolder(subFolderName);
}

/**
 * Mengunggah gambar Base64 (Pas Foto 3x4, Logo, TTD) ke Google Drive
 * @param {Object} sessionUser
 * @param {Object} payload { base64Data, fileName, category }
 * @returns {Object} { fileId, fileName }
 */
function uploadBase64ImageToDrive(sessionUser, payload) {
  requirePermission(sessionUser, ['siswa.write', 'guru.write', 'kelas.write']);
  validateRequired(payload, ['base64Data', 'fileName']);

  const categoryMap = {
    FOTO_SISWA: DRIVE_FOLDERS.FOTO_SISWA,
    LOGO: DRIVE_FOLDERS.LOGO_MADRASAH,
    TTD: DRIVE_FOLDERS.TTD_DIGITAL
  };
  const folderName = categoryMap[payload.category] || DRIVE_FOLDERS.FOTO_SISWA;
  const folder = getOrCreateDriveSubFolder(folderName);

  // Ekstrak mimeType dan data murni dari string Data URI
  const raw = String(payload.base64Data);
  const matches = raw.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.*)$/);
  let mimeType = 'image/jpeg';
  let base64Body = raw;

  if (matches && matches.length === 3) {
    mimeType = matches[1];
    base64Body = matches[2];
  }

  const decodedBytes = Utilities.base64Decode(base64Body);
  // Batasi ukuran maksimal 2MB agar ringan saat dicetak di rapor
  if (decodedBytes.length > 2 * 1024 * 1024) {
    throw new Error('Ukuran file gambar maksimal 2 MB.');
  }

  const blob = Utilities.newBlob(decodedBytes, mimeType, sanitizeString(payload.fileName));
  const file = folder.createFile(blob);

  logAudit(sessionUser, 'UPLOAD_DRIVE_FILE', 'DRIVE', file.getId(), {
    fileName: file.getName(),
    category: folderName
  });

  return {
    fileId: file.getId(),
    fileName: file.getName()
  };
}

/**
 * Membaca file gambar dari Google Drive dan mengonversinya menjadi Base64 Data URI.
 * Menjamin gambar/pas foto tidak pernah pecah atau terblokir CORS saat cetak PDF rapor.
 * @param {string} fileId
 * @returns {string} Data URI (data:image/...;base64,...) atau string kosong
 */
function getDriveImageAsDataUri(fileId) {
  if (!fileId) return '';
  const cacheKey = 'IMG_URI_' + fileId;
  const cache = CacheService.getScriptCache();
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  try {
    const file = DriveApp.getFileById(String(fileId).trim());
    const blob = file.getBlob();
    const mime = blob.getContentType();
    const b64 = Utilities.base64Encode(blob.getBytes());
    const dataUri = `data:${mime};base64,${b64}`;

    if (dataUri.length < 95000) {
      cache.put(cacheKey, dataUri, APP_CONFIG.CACHE_TTL_LONG);
    }
    return dataUri;
  } catch (e) {
    Logger.log('Gagal memuat gambar Drive ID ' + fileId + ': ' + e.message);
    return '';
  }
}