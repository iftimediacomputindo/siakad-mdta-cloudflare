/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: AcademicService.gs
 * Deskripsi: Pengelolaan Jadwal Pelajaran (Anti-Bentrok), Jurnal Mengajar,
 *            dan Kalender Akademik / Kegiatan Madrasah
 * ============================================================================
 */

/**
 * Mengambil daftar jadwal pelajaran dengan filter (semester_id, rombel_id, guru_id, hari)
 * @param {Object} sessionUser
 * @param {Object} filters
 * @returns {Array<Object>}
 */
function getJadwalPelajaran(sessionUser, filters = {}) {
  requirePermission(sessionUser, ['jadwal.read', 'jadwal.write', 'dashboard.guru', 'dashboard.santri', 'dashboard.kelas']);

  const semesterList = getSheetObjects(SHEETS.SEMESTER, true);
  const activeSem = semesterList.find(s => String(s.is_aktif) === 'true' || s.is_aktif === true) || semesterList[0];
  const targetSemId = filters.semester_id || (activeSem ? activeSem.id : '');

  let jadwal = getSheetObjects(SHEETS.JADWAL, false);
  if (targetSemId) {
    jadwal = jadwal.filter(j => j.semester_id === targetSemId);
  }
  if (filters.rombel_id) {
    jadwal = jadwal.filter(j => j.rombel_id === filters.rombel_id);
  }
  if (filters.guru_id) {
    jadwal = jadwal.filter(j => j.guru_id === filters.guru_id);
  }
  if (filters.hari) {
    jadwal = jadwal.filter(j => String(j.hari).toUpperCase() === String(filters.hari).toUpperCase());
  }

  // Jika WALI_SANTRI, batasi hanya jadwal kelas anaknya
  if (sessionUser.role_code === 'WALI_SANTRI' && sessionUser.ref_id) {
    const siswa = getSheetObjects(SHEETS.SISWA, false).find(s => s.id === sessionUser.ref_id);
    if (siswa && siswa.kelas_aktif_id) {
      jadwal = jadwal.filter(j => j.rombel_id === siswa.kelas_aktif_id);
    }
  }

  const rombelMap = new Map(getSheetObjects(SHEETS.ROMBEL, true).map(r => [r.id, r.nama_rombel]));
  const mapelMap = new Map(getSheetObjects(SHEETS.MAPEL, true).map(m => [m.id, m.nama_mapel]));
  const guruMap = new Map(getSheetObjects(SHEETS.GURU, true).map(g => [g.id, g.nama_lengkap]));

  const hariOrder = { SENIN: 1, SELASA: 2, RABU: 3, KAMIS: 4, JUMAT: 5, SABTU: 6, AHAD: 7 };

  return jadwal
    .map(j => ({
      ...j,
      nama_rombel: rombelMap.get(j.rombel_id) || '-',
      nama_mapel: mapelMap.get(j.mapel_id) || '-',
      nama_guru: guruMap.get(j.guru_id) || '-'
    }))
    .sort((a, b) => {
      const dA = hariOrder[a.hari] || 99;
      const dB = hariOrder[b.hari] || 99;
      if (dA !== dB) return dA - dB;
      return Number(a.jam_ke || 0) - Number(b.jam_ke || 0);
    });
}

/**
 * Menyimpan atau memperbarui jadwal pelajaran dengan deteksi bentrok guru & rombel
 * @param {Object} sessionUser
 * @param {Object} payload
 */
function saveJadwalPelajaran(sessionUser, payload) {
  requirePermission(sessionUser, ['jadwal.write']);
  validateRequired(payload, ['semester_id', 'rombel_id', 'mapel_id', 'guru_id', 'hari', 'jam_ke']);

  const hari = String(payload.hari).toUpperCase();
  const jamKe = parseInt(payload.jam_ke, 10);
  if (isNaN(jamKe) || jamKe < 1 || jamKe > 12) {
    throw new Error('Jam ke- harus berupa angka antara 1 sampai 12.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(12000);

  try {
    const allJadwal = getSheetObjects(SHEETS.JADWAL, false);
    const sameSlot = allJadwal.filter(j =>
      j.id !== payload.id &&
      j.semester_id === payload.semester_id &&
      String(j.hari).toUpperCase() === hari &&
      Number(j.jam_ke) === jamKe
    );

    // 1. Cek bentrok kelas/rombel
    const rombelConflict = sameSlot.find(j => j.rombel_id === payload.rombel_id);
    if (rombelConflict) {
      throw new Error(`Bentrok Jadwal Kelas: Rombel tersebut sudah memiliki pelajaran pada hari ${hari} jam ke-${jamKe}.`);
    }

    // 2. Cek bentrok guru mengajar di kelas lain pada jam yang sama
    const guruConflict = sameSlot.find(j => j.guru_id === payload.guru_id);
    if (guruConflict) {
      throw new Error(`Bentrok Jadwal Guru: Ustadz/Guru tersebut sudah terjadwal mengajar di kelas lain pada hari ${hari} jam ke-${jamKe}.`);
    }

    const recordData = {
      semester_id: payload.semester_id,
      rombel_id: payload.rombel_id,
      mapel_id: payload.mapel_id,
      guru_id: payload.guru_id,
      hari: hari,
      jam_ke: jamKe,
      waktu_mulai: sanitizeString(payload.waktu_mulai || '14:00'),
      waktu_selesai: sanitizeString(payload.waktu_selesai || '14:45')
    };

    if (payload.id) {
      updateRowObject(SHEETS.JADWAL, payload.id, recordData);
      logAudit(sessionUser, 'UPDATE_JADWAL', 'ACADEMIC', payload.id, recordData);
      return { success: true, message: 'Jadwal pelajaran berhasil diperbarui.' };
    } else {
      const newRecord = { id: Utilities.getUuid(), ...recordData };
      insertRowObject(SHEETS.JADWAL, newRecord);
      logAudit(sessionUser, 'CREATE_JADWAL', 'ACADEMIC', newRecord.id, recordData);
      return { success: true, message: 'Jadwal pelajaran baru berhasil ditambahkan.' };
    }
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menghapus baris jadwal pelajaran
 */
function deleteJadwalPelajaran(sessionUser, payload) {
  requirePermission(sessionUser, ['jadwal.write']);
  validateRequired(payload, ['id']);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = getMainSpreadsheet();
    const sheet = ss.getSheetByName(SHEETS.JADWAL);
    const rows = getSheetObjects(SHEETS.JADWAL, false);
    const target = rows.find(r => r.id === payload.id);
    if (!target) throw new Error('Jadwal tidak ditemukan.');

    sheet.deleteRow(target._rowIndex);
    invalidateSheetCache(SHEETS.JADWAL);
    logAudit(sessionUser, 'DELETE_JADWAL', 'ACADEMIC', payload.id, target);
    return { success: true, message: 'Jadwal berhasil dihapus.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mengambil daftar jurnal mengajar guru
 */
function getJurnalMengajar(sessionUser, filters = {}) {
  requirePermission(sessionUser, ['jurnal.write', 'jadwal.read', 'dashboard.guru', 'dashboard.kelas']);

  let jurnals = getSheetObjects(SHEETS.JURNAL, false);
  if (filters.semester_id) {
    jurnals = jurnals.filter(j => j.semester_id === filters.semester_id);
  }
  if (filters.rombel_id) {
    jurnals = jurnals.filter(j => j.rombel_id === filters.rombel_id);
  }
  if (filters.guru_id) {
    jurnals = jurnals.filter(j => j.guru_id === filters.guru_id);
  }

  // Jika role GURU, tampilkan jurnal miliknya atau kelas yang diampu
  if (sessionUser.role_code === 'GURU' && sessionUser.ref_id) {
    jurnals = jurnals.filter(j => j.guru_id === sessionUser.ref_id);
  }

  const rombelMap = new Map(getSheetObjects(SHEETS.ROMBEL, true).map(r => [r.id, r.nama_rombel]));
  const mapelMap = new Map(getSheetObjects(SHEETS.MAPEL, true).map(m => [m.id, m.nama_mapel]));
  const guruMap = new Map(getSheetObjects(SHEETS.GURU, true).map(g => [g.id, g.nama_lengkap]));

  return jurnals
    .reverse()
    .map(j => ({
      ...j,
      nama_rombel: rombelMap.get(j.rombel_id) || '-',
      nama_mapel: mapelMap.get(j.mapel_id) || '-',
      nama_guru: guruMap.get(j.guru_id) || '-'
    }));
}

/**
 * Menyimpan entri jurnal mengajar baru
 */
function saveJurnalMengajar(sessionUser, payload) {
  requirePermission(sessionUser, ['jurnal.write', 'jadwal.write']);
  validateRequired(payload, ['semester_id', 'rombel_id', 'mapel_id', 'tanggal', 'materi_pokok']);
  validateDateISO(payload.tanggal, 'Tanggal Mengajar');

  const guruId = payload.guru_id || sessionUser.ref_id;
  if (!guruId) {
    throw new Error('Identitas Guru pengajar wajib ditentukan.');
  }

  const newJurnal = {
    id: Utilities.getUuid(),
    jadwal_id: sanitizeString(payload.jadwal_id || ''),
    semester_id: payload.semester_id,
    rombel_id: payload.rombel_id,
    mapel_id: payload.mapel_id,
    guru_id: guruId,
    tanggal: payload.tanggal,
    materi_pokok: sanitizeString(payload.materi_pokok),
    uraian_kegiatan: sanitizeString(payload.uraian_kegiatan || ''),
    jumlah_hadir: parseInt(payload.jumlah_hadir || 0, 10),
    jumlah_tidak_hadir: parseInt(payload.jumlah_tidak_hadir || 0, 10),
    catatan_kelas: sanitizeString(payload.catatan_kelas || ''),
    created_at: nowDateTime()
  };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    insertRowObject(SHEETS.JURNAL, newJurnal);
  } finally {
    lock.releaseLock();
  }

  logAudit(sessionUser, 'CREATE_JURNAL', 'ACADEMIC', newJurnal.id, {
    tanggal: newJurnal.tanggal,
    materi: newJurnal.materi_pokok
  });

  return { success: true, message: 'Jurnal mengajar berhasil disimpan.', data: newJurnal };
}

/**
 * Mengambil Kalender Akademik & Pengumuman Kegiatan Madrasah
 */
function getKalenderKegiatan(sessionUser) {
  const list = getSheetObjects(SHEETS.PENGUMUMAN, true);
  return list
    .filter(p => p.target_role === 'ALL' || String(p.target_role).includes(sessionUser.role_code))
    .reverse();
}

/**
 * Menambahkan agenda kalender akademik / pengumuman baru
 */
function saveKalenderKegiatan(sessionUser, payload) {
  requirePermission(sessionUser, ['jadwal.write', 'siswa.write']);
  validateRequired(payload, ['judul', 'isi', 'kategori']);

  const item = {
    id: Utilities.getUuid(),
    judul: sanitizeString(payload.judul),
    isi: sanitizeString(payload.isi),
    kategori: payload.kategori,
    tanggal_kegiatan: payload.tanggal_kegiatan || todayDate(),
    target_role: payload.target_role || 'ALL',
    is_pinned: Boolean(payload.is_pinned),
    created_by: sessionUser.id,
    created_at: nowDateTime()
  };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    insertRowObject(SHEETS.PENGUMUMAN, item);
  } finally {
    lock.releaseLock();
  }

  logAudit(sessionUser, 'CREATE_AGENDA', 'ACADEMIC', item.id, item.judul);
  return { success: true, message: 'Agenda / pengumuman berhasil dipublikasikan.' };
}