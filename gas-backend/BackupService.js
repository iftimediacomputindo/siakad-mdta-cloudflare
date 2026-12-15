/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: BackupService.gs
 * Deskripsi: Pencadangan Database Spreadsheet ke Google Drive, Log Backup,
 *            dan Pembaruan Profil Institusi Madrasah
 * ============================================================================
 */

const DRIVE_BACKUP_FOLDER = 'BACKUP_DATABASE_SIAKAD';

/**
 * Membuat salinan cadangan penuh Google Spreadsheet utama ke folder Drive khusus
 * dan mencatatnya ke sheet BACKUP_LOG.
 */
function createDatabaseBackup(sessionUser, triggerType = 'MANUAL') {
  if (sessionUser) {
    requirePermission(sessionUser, ['*']);
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const ss = getMainSpreadsheet();
    const ssFile = DriveApp.getFileById(ss.getId());
    const backupFolder = getOrCreateDriveSubFolder(DRIVE_BACKUP_FOLDER);

    const stamp = Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyyMMdd_HHmmss');
    const backupName = `BACKUP_SIAKAD_MDTA_${stamp}`;
    const copiedFile = ssFile.makeCopy(backupName, backupFolder);
    const sizeKb = Math.round(copiedFile.getSize() / 1024);

    const logEntry = {
      id: Utilities.getUuid(),
      timestamp: nowDateTime(),
      file_name: backupName,
      drive_file_id: copiedFile.getId(),
      file_size_kb: sizeKb,
      trigger_type: triggerType,
      triggered_by: sessionUser ? sessionUser.id : 'SYSTEM_CRON',
      status: 'SUCCESS'
    };

    insertRowObject(SHEETS.BACKUP_LOG, logEntry);
    if (sessionUser) {
      logAudit(sessionUser, 'BACKUP_DATABASE', 'SYSTEM', copiedFile.getId(), backupName);
    }

    return {
      success: true,
      message: `Backup database berhasil dibuat: ${backupName} (${sizeKb} KB).`,
      backup: logEntry
    };
  } catch (err) {
    insertRowObject(SHEETS.BACKUP_LOG, {
      id: Utilities.getUuid(),
      timestamp: nowDateTime(),
      file_name: 'FAILED_BACKUP',
      drive_file_id: '',
      file_size_kb: 0,
      trigger_type: triggerType,
      triggered_by: sessionUser ? sessionUser.id : 'SYSTEM_CRON',
      status: 'FAILED'
    });
    throw new Error('Gagal membuat backup database: ' + err.message);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Fungsi Trigger Otomatis Harian (Dapat dijadwalkan via Apps Script Triggers)
 */
function scheduledDailyBackupTrigger() {
  createDatabaseBackup(null, 'AUTO_SCHEDULE');
}

function getBackupLogsList(sessionUser) {
  requirePermission(sessionUser, ['*', 'audit.read']);
  return getSheetObjects(SHEETS.BACKUP_LOG, false).reverse().slice(0, 30);
}

/**
 * Mengambil & Memperbarui Profil Madrasah (Kop Surat & Rapor)
 */
function getMadrasahProfile(sessionUser) {
  return getSheetObjects(SHEETS.MADRASAH, true)[0] || {};
}

function updateMadrasahProfile(sessionUser, payload) {
  requirePermission(sessionUser, ['kelas.write', 'siswa.write']);
  validateRequired(payload, ['nama_madrasah', 'kepala_madrasah']);

  const existing = getSheetObjects(SHEETS.MADRASAH, false)[0];
  if (!existing) throw new Error('Data profil madrasah tidak ditemukan.');

  const updates = {
    nama_madrasah: sanitizeString(payload.nama_madrasah),
    nsdt: sanitizeString(payload.nsdt || ''),
    nama_yayasan: sanitizeString(payload.nama_yayasan || ''),
    alamat: sanitizeString(payload.alamat || ''),
    desa_kelurahan: sanitizeString(payload.desa_kelurahan || ''),
    kecamatan: sanitizeString(payload.kecamatan || ''),
    kabupaten_kota: sanitizeString(payload.kabupaten_kota || ''),
    provinsi: sanitizeString(payload.provinsi || ''),
    kode_pos: sanitizeString(payload.kode_pos || ''),
    telepon: sanitizeString(payload.telepon || ''),
    email: sanitizeString(payload.email || ''),
    kepala_madrasah: sanitizeString(payload.kepala_madrasah),
    nip_kepala: sanitizeString(payload.nip_kepala || ''),
    kota_titimangsa: sanitizeString(payload.kota_titimangsa || ''),
    updated_at: nowDateTime()
  };

  if (payload.logo_file_id !== undefined) updates.logo_file_id = sanitizeString(payload.logo_file_id);
  if (payload.logo_kemenag_id !== undefined) updates.logo_kemenag_id = sanitizeString(payload.logo_kemenag_id);
  if (payload.ttd_kepala_id !== undefined) updates.ttd_kepala_id = sanitizeString(payload.ttd_kepala_id);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    updateRowObject(SHEETS.MADRASAH, existing.id, updates);
  } finally {
    lock.releaseLock();
  }

  logAudit(sessionUser, 'UPDATE_PROFIL_MADRASAH', 'SYSTEM', existing.id, updates.nama_madrasah);
  return { success: true, message: 'Profil madrasah berhasil diperbarui untuk Kop & Buku Raport.' };
}