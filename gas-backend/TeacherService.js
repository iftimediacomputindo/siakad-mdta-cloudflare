/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: TeacherService.gs
 * Deskripsi: Pengelolaan Data Asatidz / Pendidik & Akun Login Guru
 * ============================================================================
 */

function saveTeacherRecord(sessionUser, payload) {
  requirePermission(sessionUser, ['guru.write']);
  validateRequired(payload, ['nama_lengkap', 'jenis_kelamin', 'jabatan']);

  const lock = LockService.getScriptLock();
  lock.waitLock(12000);

  try {
    const isNew = !payload.id;
    const guruId = isNew ? Utilities.getUuid() : payload.id;
    const nowStr = nowDateTime();

    const guruFields = {
      nip_internal: sanitizeString(payload.nip_internal || ''),
      nama_lengkap: sanitizeString(payload.nama_lengkap),
      jenis_kelamin: String(payload.jenis_kelamin).toUpperCase() === 'P' ? 'P' : 'L',
      tempat_lahir: sanitizeString(payload.tempat_lahir || ''),
      tanggal_lahir: payload.tanggal_lahir || '',
      pendidikan_terakhir: sanitizeString(payload.pendidikan_terakhir || ''),
      no_hp: sanitizeString(payload.no_hp || ''),
      email: sanitizeString(payload.email || ''),
      alamat: sanitizeString(payload.alamat || ''),
      jabatan: sanitizeString(payload.jabatan || 'Guru Mapel'),
      ttd_file_id: sanitizeString(payload.ttd_file_id || ''),
      status_guru: payload.status_guru || 'AKTIF'
    };

    if (isNew) {
      insertRowObject(SHEETS.GURU, {
        id: guruId,
        ...guruFields,
        created_at: nowStr
      });
    } else {
      updateRowObject(SHEETS.GURU, guruId, guruFields);
    }

    // Opsi pembuatan akun login guru/wali kelas otomatis
    let accountInfo = null;
    if (payload.create_account && payload.account_username) {
      const resAcc = createUserAccount(sessionUser, {
        username: payload.account_username,
        nama_lengkap: guruFields.nama_lengkap,
        email: guruFields.email,
        no_hp: guruFields.no_hp,
        role_code: payload.account_role || 'GURU',
        ref_id: guruId
      });
      accountInfo = { username: resAcc.user.username, password: resAcc.generatedPassword };
    }

    logAudit(sessionUser, isNew ? 'CREATE_GURU' : 'UPDATE_GURU', 'GURU', guruId, { nama: guruFields.nama_lengkap });

    return {
      success: true,
      message: isNew ? 'Data Ustadz/Guru berhasil ditambahkan.' : 'Data Ustadz/Guru berhasil diperbarui.',
      account: accountInfo
    };
  } finally {
    lock.releaseLock();
  }
}