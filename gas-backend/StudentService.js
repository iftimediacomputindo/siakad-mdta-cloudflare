/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: StudentService.gs
 * Deskripsi: Manajemen Lengkap Data Santri, Orang Tua/Wali, Impor/Ekspor,
 *            dan Biodata Cetak (Sesuai Halaman 4 Buku Raport)
 * ============================================================================
 */

/**
 * Mengambil daftar santri dengan filter kelas, status, pencarian & pagination
 */
function getStudentsList(sessionUser, params = {}) {
  requirePermission(sessionUser, ['siswa.write', 'siswa.read', 'siswa.read.kelas', 'siswa.read.self']);

  let siswaList = getSheetObjects(SHEETS.SISWA, false);
  const ortuMap = new Map(getSheetObjects(SHEETS.ORANG_TUA, false).map(o => [o.siswa_id, o]));
  const rombelMap = new Map(getSheetObjects(SHEETS.ROMBEL, true).map(r => [r.id, r.nama_rombel]));

  // Pembatasan khusus role WALI_SANTRI
  if (sessionUser.role_code === 'WALI_SANTRI') {
    siswaList = siswaList.filter(s => s.id === sessionUser.ref_id);
  } else {
    if (params.rombel_id) {
      siswaList = siswaList.filter(s => s.kelas_aktif_id === params.rombel_id);
    }
    if (params.status_siswa) {
      siswaList = siswaList.filter(s => s.status_siswa === params.status_siswa);
    }
    if (params.search) {
      const q = String(params.search).toLowerCase();
      siswaList = siswaList.filter(s =>
        String(s.nama_lengkap).toLowerCase().includes(q) ||
        String(s.nis).toLowerCase().includes(q) ||
        String(s.nisn || '').toLowerCase().includes(q)
      );
    }
  }

  siswaList.sort((a, b) => String(a.nama_lengkap).localeCompare(String(b.nama_lengkap)));

  const page = Math.max(1, parseInt(params.page || 1, 10));
  const limit = Math.min(100, Math.max(10, parseInt(params.limit || 20, 10)));
  const total = siswaList.length;
  const sliced = siswaList.slice((page - 1) * limit, page * limit);

  const items = sliced.map(s => ({
    ...s,
    nama_rombel: rombelMap.get(s.kelas_aktif_id) || 'Belum Ditempatkan',
    ortu: ortuMap.get(s.id) || {}
  }));

  return {
    items: items,
    total: total,
    page: page,
    totalPages: Math.max(1, Math.ceil(total / limit))
  };
}

/**
 * Menyimpan atau memperbarui data santri beserta data orang tua/wali (1-to-1)
 */
function saveStudentRecord(sessionUser, payload) {
  requirePermission(sessionUser, ['siswa.write']);
  validateRequired(payload, ['nis', 'nama_lengkap', 'jenis_kelamin']);

  const nisClean = sanitizeString(payload.nis);
  const allSiswa = getSheetObjects(SHEETS.SISWA, false);
  const duplicateNis = allSiswa.find(s => String(s.nis) === nisClean && s.id !== payload.id);
  if (duplicateNis) {
    throw new Error(`Nomor Induk (NIS) '${nisClean}' sudah terdaftar atas nama ${duplicateNis.nama_lengkap}.`);
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const nowStr = nowDateTime();
    let siswaId = payload.id;
    const isNew = !siswaId;

    const siswaFields = {
      nis: nisClean,
      nisn: sanitizeString(payload.nisn || ''),
      nama_lengkap: sanitizeString(payload.nama_lengkap),
      jenis_kelamin: String(payload.jenis_kelamin).toUpperCase() === 'P' ? 'P' : 'L',
      tempat_lahir: sanitizeString(payload.tempat_lahir || ''),
      tanggal_lahir: payload.tanggal_lahir || '',
      alamat: sanitizeString(payload.alamat || ''),
      foto_file_id: sanitizeString(payload.foto_file_id || ''),
      tahun_masuk: sanitizeString(payload.tahun_masuk || '2026/2027'),
      tanggal_diterima: payload.tanggal_diterima || todayDate(),
      riwayat_pendidikan: sanitizeString(payload.riwayat_pendidikan || ''),
      status_siswa: payload.status_siswa || 'AKTIF',
      kelas_aktif_id: sanitizeString(payload.kelas_aktif_id || ''),
      updated_at: nowStr
    };

    if (isNew) {
      siswaId = Utilities.getUuid();
      insertRowObject(SHEETS.SISWA, {
        id: siswaId,
        ...siswaFields,
        created_at: nowStr
      });

      // Jika rombel dipilih saat pendaftaran baru, masukkan ke ANGGOTA_KELAS
      if (siswaFields.kelas_aktif_id) {
        const rombel = getSheetObjects(SHEETS.ROMBEL, true).find(r => r.id === siswaFields.kelas_aktif_id);
        insertRowObject(SHEETS.ANGGOTA_KELAS, {
          id: Utilities.getUuid(),
          rombel_id: siswaFields.kelas_aktif_id,
          siswa_id: siswaId,
          tahun_ajaran_id: rombel ? rombel.tahun_ajaran_id : '',
          tanggal_masuk: todayDate(),
          tanggal_keluar: '',
          status_anggota: 'AKTIF'
        });
      }
    } else {
      updateRowObject(SHEETS.SISWA, siswaId, siswaFields);
    }

    // Upsert data Orang Tua & Wali (Sheet ORANG_TUA)
    const ortuData = {
      siswa_id: siswaId,
      nama_ayah: sanitizeString(payload.nama_ayah || ''),
      pekerjaan_ayah: sanitizeString(payload.pekerjaan_ayah || ''),
      nama_ibu: sanitizeString(payload.nama_ibu || ''),
      pekerjaan_ibu: sanitizeString(payload.pekerjaan_ibu || ''),
      alamat_ortu: sanitizeString(payload.alamat_ortu || payload.alamat || ''),
      telepon_ortu: sanitizeString(payload.telepon_ortu || ''),
      nama_wali: sanitizeString(payload.nama_wali || ''),
      pekerjaan_wali: sanitizeString(payload.pekerjaan_wali || ''),
      alamat_wali: sanitizeString(payload.alamat_wali || ''),
      telepon_wali: sanitizeString(payload.telepon_wali || ''),
      updated_at: nowStr
    };

    const existingOrtu = getSheetObjects(SHEETS.ORANG_TUA, false).find(o => o.siswa_id === siswaId);
    if (existingOrtu) {
      updateRowObject(SHEETS.ORANG_TUA, existingOrtu.id, ortuData);
    } else {
      insertRowObject(SHEETS.ORANG_TUA, {
        id: Utilities.getUuid(),
        ...ortuData
      });
    }

    // Opsi pembuatan akun login WALI_SANTRI otomatis
    let waliAccountInfo = null;
    if (payload.create_wali_account) {
      const waliUsername = 'wali.' + nisClean.toLowerCase().replace(/[^a-z0-9]/g, '');
      const existingUser = getSheetObjects(SHEETS.USERS, false).find(u => u.username === waliUsername);
      if (!existingUser) {
        const resAcc = createUserAccount(sessionUser, {
          username: waliUsername,
          nama_lengkap: 'Wali dari ' + siswaFields.nama_lengkap,
          no_hp: ortuData.telepon_ortu || ortuData.telepon_wali,
          role_code: 'WALI_SANTRI',
          ref_id: siswaId
        });
        waliAccountInfo = { username: resAcc.user.username, password: resAcc.generatedPassword };
      }
    }

    logAudit(sessionUser, isNew ? 'CREATE_SISWA' : 'UPDATE_SISWA', 'SISWA', siswaId, { nis: nisClean, nama: siswaFields.nama_lengkap });

    return {
      success: true,
      message: isNew ? 'Data santri baru berhasil disimpan.' : 'Data santri berhasil diperbarui.',
      siswa_id: siswaId,
      waliAccount: waliAccountInfo
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Impor massal data santri dari array JSON hasil parsing CSV/Excel di frontend
 */
function importStudentsBatch(sessionUser, payload) {
  requirePermission(sessionUser, ['siswa.write']);
  validateRequired(payload, ['rows']);

  if (!Array.isArray(payload.rows) || payload.rows.length === 0) {
    throw new Error('Data baris impor kosong.');
  }

  let successCount = 0;
  const errors = [];

  payload.rows.forEach((row, idx) => {
    try {
      if (!row.nis || !row.nama_lengkap) return;
      saveStudentRecord(sessionUser, {
        nis: row.nis,
        nisn: row.nisn || '',
        nama_lengkap: row.nama_lengkap,
        jenis_kelamin: row.jenis_kelamin || 'L',
        tempat_lahir: row.tempat_lahir || '',
        tanggal_lahir: row.tanggal_lahir || '',
        alamat: row.alamat || '',
        nama_ayah: row.nama_ayah || '',
        pekerjaan_ayah: row.pekerjaan_ayah || '',
        nama_ibu: row.nama_ibu || '',
        pekerjaan_ibu: row.pekerjaan_ibu || '',
        telepon_ortu: row.telepon_ortu || '',
        kelas_aktif_id: payload.default_rombel_id || ''
      });
      successCount++;
    } catch (err) {
      errors.push(`Baris ${idx + 1} (${row.nama_lengkap || row.nis}): ${err.message}`);
    }
  });

  return {
    success: true,
    message: `Impor selesai: ${successCount} santri berhasil masuk database.`,
    errors: errors
  };
}

/**
 * Mengambil detail lengkap biodata santri termasuk Data URI Pas Foto untuk cetak profil
 */
function getStudentFullBiodata(sessionUser, params) {
  requirePermission(sessionUser, ['siswa.write', 'siswa.read', 'siswa.read.kelas', 'siswa.read.self']);
  validateRequired(params, ['siswa_id']);

  if (sessionUser.role_code === 'WALI_SANTRI' && params.siswa_id !== sessionUser.ref_id) {
    throw new Error('FORBIDDEN: Akses ditolak.');
  }

  const siswa = getSheetObjects(SHEETS.SISWA, false).find(s => s.id === params.siswa_id);
  if (!siswa) throw new Error('Data santri tidak ditemukan.');

  const ortu = getSheetObjects(SHEETS.ORANG_TUA, false).find(o => o.siswa_id === siswa.id) || {};
  const madrasah = getSheetObjects(SHEETS.MADRASAH, true)[0] || {};
  const rombel = getSheetObjects(SHEETS.ROMBEL, true).find(r => r.id === siswa.kelas_aktif_id) || {};

  return {
    siswa: {
      ...siswa,
      tanggal_lahir_indo: formatTanggalIndonesia(siswa.tanggal_lahir),
      tanggal_diterima_indo: formatTanggalIndonesia(siswa.tanggal_diterima),
      foto_uri: getDriveImageAsDataUri(siswa.foto_file_id)
    },
    ortu: ortu,
    madrasah: madrasah,
    nama_rombel: rombel.nama_rombel || '-'
  };
}