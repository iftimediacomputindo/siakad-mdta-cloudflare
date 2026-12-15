/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: AuditService.gs
 * Deskripsi: Pencatatan Jejak Audit (Audit Trail) untuk Aktivitas Sensitif
 * ============================================================================
 */

/**
 * Mencatat aktivitas pengguna ke sheet AUDIT_LOG
 * @param {Object|null} actor Objek user dari sesi aktif (atau null untuk sistem/login gagal)
 * @param {string} action Kode aksi (misal: LOGIN_SUCCESS, CREATE_SISWA, APPROVE_RAPOR)
 * @param {string} module Nama modul (AUTH, SISWA, NILAI, RAPOR, KEUANGAN, USER)
 * @param {string} recordId ID record terkait
 * @param {Object|string} details Detail ringkas perubahan
 */
function logAudit(actor, action, module, recordId = '', details = {}) {
  try {
    const detailStr = typeof details === 'string' ? details : JSON.stringify(details);
    const logEntry = {
      id: Utilities.getUuid(),
      timestamp: nowDateTime(),
      user_id: actor && actor.id ? actor.id : 'SYSTEM',
      username: actor && actor.username ? actor.username : 'anonymous',
      role_code: actor && actor.role_code ? actor.role_code : 'GUEST',
      action: action,
      module: module,
      record_id: String(recordId || ''),
      details: detailStr.substring(0, 2000) // Batasi panjang agar efisien
    };

    insertRowObject(SHEETS.AUDIT_LOG, logEntry);
  } catch (e) {
    // Kegagalan audit log tidak boleh menghentikan transaksi utama, cukup catat di Logger
    Logger.log('ERROR logAudit: ' + e.message);
  }
}

/**
 * Mengambil daftar log audit dengan filter dan pagination (Khusus Super Admin & Kepala Madrasah)
 * @param {Object} sessionUser
 * @param {Object} params { page, limit, module, search }
 * @returns {Object}
 */
function getAuditLogs(sessionUser, params = {}) {
  requirePermission(sessionUser, ['audit.read']);

  const page = Math.max(1, parseInt(params.page || 1, 10));
  const limit = Math.min(100, Math.max(10, parseInt(params.limit || 25, 10)));
  const moduleFilter = (params.module || '').toUpperCase();
  const search = (params.search || '').toLowerCase();

  let logs = getSheetObjects(SHEETS.AUDIT_LOG, false);
  // Urutkan terbaru di atas
  logs.reverse();

  if (moduleFilter) {
    logs = logs.filter(l => String(l.module).toUpperCase() === moduleFilter);
  }
  if (search) {
    logs = logs.filter(l =>
      String(l.username).toLowerCase().includes(search) ||
      String(l.action).toLowerCase().includes(search) ||
      String(l.details).toLowerCase().includes(search)
    );
  }

  const total = logs.length;
  const startIndex = (page - 1) * limit;
  const items = logs.slice(startIndex, startIndex + limit);

  return {
    items: items,
    total: total,
    page: page,
    totalPages: Math.ceil(total / limit)
  };
}