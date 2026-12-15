/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: ClassService.gs
 * Deskripsi: Pengelolaan Tahun Pelajaran, Semester, Rombongan Belajar,
 *            Penempatan Anggota Kelas, & Mata Pelajaran Rapor (1-10)
 * ============================================================================
 */

function getAcademicStructureData(sessionUser) {
  requirePermission(sessionUser, ['kelas.write', 'siswa.read', 'jadwal.read', 'dashboard.all', 'dashboard.admin']);

  const tahunList = getSheetObjects(SHEETS.TAHUN_AJARAN, false);
  const semesterList = getSheetObjects(SHEETS.SEMESTER, false);
  const kelasList = getSheetObjects(SHEETS.KELAS, true).sort((a, b) => Number(a.tingkat) - Number(b.tingkat));
  const rombelList = getSheetObjects(SHEETS.ROMBEL, false);
  const anggotaList = getSheetObjects(SHEETS.ANGGOTA_KELAS, false);
  const guruMap = new Map(getSheetObjects(SHEETS.GURU, true).map(g => [g.id, g.nama_lengkap]));
  const mapelList = getSheetObjects(SHEETS.MAPEL, false).sort((a, b) => Number(a.urutan_rapor) - Number(b.urutan_rapor));

  const enrichedRombel = rombelList.map(r => {
    const kls = kelasList.find(k => k.id === r.kelas_id) || {};
    const jumlahAnggota = anggotaList.filter(a => a.rombel_id === r.id && a.status_anggota === 'AKTIF').length;
    return {
      ...r,
      nama_tingkat: kls.nama_tingkat || '-',
      tingkat: kls.tingkat || 0,
      nama_wali_kelas: guruMap.get(r.wali_kelas_id) || 'Belum Ditentukan',
      jumlah_anggota: jumlahAnggota
    };
  });

  return {
    tahun_ajaran: tahunList,
    semester: semesterList,
    kelas: kelasList,
    rombel: enrichedRombel,
    mapel: mapelList
  };
}

/**
 * Membuat Tahun Pelajaran baru beserta Semester I (Ganjil) & Semester II (Genap)
 */
function createTahunAjaranWithSemesters(sessionUser, payload) {
  requirePermission(sessionUser, ['kelas.write']);
  validateRequired(payload, ['nama_tahun', 'tanggal_mulai', 'tanggal_selesai']);

  const lock = LockService.getScriptLock();
  lock.waitLock(12000);

  try {
    const taId = Utilities.getUuid();
    const setActive = Boolean(payload.is_aktif);

    if (setActive) {
      getSheetObjects(SHEETS.TAHUN_AJARAN, false).forEach(t => {
        if (String(t.is_aktif) === 'true' || t.is_aktif === true) {
          updateRowObject(SHEETS.TAHUN_AJARAN, t.id, { is_aktif: false });
        }
      });
      getSheetObjects(SHEETS.SEMESTER, false).forEach(s => {
        if (String(s.is_aktif) === 'true' || s.is_aktif === true) {
          updateRowObject(SHEETS.SEMESTER, s.id, { is_aktif: false });
        }
      });
    }

    insertRowObject(SHEETS.TAHUN_AJARAN, {
      id: taId,
      nama_tahun: sanitizeString(payload.nama_tahun),
      tanggal_mulai: payload.tanggal_mulai,
      tanggal_selesai: payload.tanggal_selesai,
      is_aktif: setActive
    });

    // Otomatis buat Semester I (Ganjil) & Semester II (Genap)
    insertRowObject(SHEETS.SEMESTER, {
      id: Utilities.getUuid(),
      tahun_ajaran_id: taId,
      kode_semester: '1',
      nama_semester: 'Semester I (Ganjil)',
      tanggal_mulai: payload.tanggal_mulai,
      tanggal_selesai: payload.tanggal_mulai,
      is_aktif: setActive,
      is_nilai_locked: false
    });

    insertRowObject(SHEETS.SEMESTER, {
      id: Utilities.getUuid(),
      tahun_ajaran_id: taId,
      kode_semester: '2',
      nama_semester: 'Semester II (Genap)',
      tanggal_mulai: payload.tanggal_selesai,
      tanggal_selesai: payload.tanggal_selesai,
      is_aktif: false,
      is_nilai_locked: false
    });

    logAudit(sessionUser, 'CREATE_TAHUN_AJARAN', 'ACADEMIC', taId, payload.nama_tahun);
    return { success: true, message: `Tahun Pelajaran ${payload.nama_tahun} beserta Semester I & II berhasil dibuat.` };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mengaktifkan Semester tertentu atau mengatur kunci input nilai semester
 */
function updateSemesterStatus(sessionUser, payload) {
  requirePermission(sessionUser, ['kelas.write', 'rapor.approve']);
  validateRequired(payload, ['semester_id']);

  const lock = LockService.getScriptLock();
  lock.waitLock(12000);

  try {
    const allSem = getSheetObjects(SHEETS.SEMESTER, false);
    const target = allSem.find(s => s.id === payload.semester_id);
    if (!target) throw new Error('Semester tidak ditemukan.');

    if (payload.set_active) {
      allSem.forEach(s => {
        updateRowObject(SHEETS.SEMESTER, s.id, { is_aktif: s.id === target.id });
      });
      getSheetObjects(SHEETS.TAHUN_AJARAN, false).forEach(t => {
        updateRowObject(SHEETS.TAHUN_AJARAN, t.id, { is_aktif: t.id === target.tahun_ajaran_id });
      });
    }

    if (payload.is_nilai_locked !== undefined) {
      updateRowObject(SHEETS.SEMESTER, target.id, { is_nilai_locked: Boolean(payload.is_nilai_locked) });
    }

    logAudit(sessionUser, 'UPDATE_SEMESTER', 'ACADEMIC', target.id, payload);
    return { success: true, message: 'Pengaturan semester berhasil diperbarui.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Membuat atau memperbarui Rombongan Belajar (Rombel)
 */
function saveRombelRecord(sessionUser, payload) {
  requirePermission(sessionUser, ['kelas.write']);
  validateRequired(payload, ['tahun_ajaran_id', 'kelas_id', 'nama_rombel']);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const data = {
      tahun_ajaran_id: payload.tahun_ajaran_id,
      kelas_id: payload.kelas_id,
      nama_rombel: sanitizeString(payload.nama_rombel),
      wali_kelas_id: sanitizeString(payload.wali_kelas_id || ''),
      kapasitas: Math.max(5, parseInt(payload.kapasitas || 30, 10)),
      status_rombel: payload.status_rombel || 'AKTIF'
    };

    if (payload.id) {
      updateRowObject(SHEETS.ROMBEL, payload.id, data);
    } else {
      insertRowObject(SHEETS.ROMBEL, { id: Utilities.getUuid(), ...data });
    }

    logAudit(sessionUser, 'SAVE_ROMBEL', 'ACADEMIC', payload.id || 'NEW', data.nama_rombel);
    return { success: true, message: `Rombongan belajar ${data.nama_rombel} berhasil disimpan.` };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menempatkan atau memindahkan santri ke dalam Rombel tertentu
 */
function assignStudentsToRombel(sessionUser, payload) {
  requirePermission(sessionUser, ['kelas.write', 'siswa.write']);
  validateRequired(payload, ['rombel_id', 'siswa_ids']);

  if (!Array.isArray(payload.siswa_ids) || payload.siswa_ids.length === 0) {
    throw new Error('Pilih minimal satu santri untuk ditempatkan ke kelas.');
  }

  const rombel = getSheetObjects(SHEETS.ROMBEL, false).find(r => r.id === payload.rombel_id);
  if (!rombel) throw new Error('Rombongan belajar tidak ditemukan.');

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const anggotaAll = getSheetObjects(SHEETS.ANGGOTA_KELAS, false);
    const today = todayDate();

    payload.siswa_ids.forEach(sId => {
      // Nonaktifkan keanggotaan aktif sebelumnya pada tahun ajaran yang sama jika ada
      anggotaAll.forEach(a => {
        if (a.siswa_id === sId && a.tahun_ajaran_id === rombel.tahun_ajaran_id && a.status_anggota === 'AKTIF') {
          updateRowObject(SHEETS.ANGGOTA_KELAS, a.id, {
            tanggal_keluar: today,
            status_anggota: 'PINDAH_ROMBEL'
          });
        }
      });

      insertRowObject(SHEETS.ANGGOTA_KELAS, {
        id: Utilities.getUuid(),
        rombel_id: rombel.id,
        siswa_id: sId,
        tahun_ajaran_id: rombel.tahun_ajaran_id,
        tanggal_masuk: today,
        tanggal_keluar: '',
        status_anggota: 'AKTIF'
      });

      updateRowObject(SHEETS.SISWA, sId, {
        kelas_aktif_id: rombel.id,
        updated_at: nowDateTime()
      });
    });

    logAudit(sessionUser, 'ASSIGN_ANGGOTA_KELAS', 'ACADEMIC', rombel.id, { jumlah_siswa: payload.siswa_ids.length });
    return { success: true, message: `${payload.siswa_ids.length} santri berhasil ditempatkan ke Rombel ${rombel.nama_rombel}.` };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menyimpan / memperbarui konfigurasi Mata Pelajaran Rapor (Urutan 1 - 10)
 */
function saveMapelRecord(sessionUser, payload) {
  requirePermission(sessionUser, ['kelas.write']);
  validateRequired(payload, ['kode_mapel', 'nama_mapel', 'urutan_rapor']);

  const urutan = parseInt(payload.urutan_rapor, 10);
  if (isNaN(urutan) || urutan < 1 || urutan > 10) {
    throw new Error('Urutan mata pelajaran pada Buku Raport harus antara 1 sampai 10.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const data = {
      kode_mapel: sanitizeString(payload.kode_mapel).toUpperCase(),
      nama_mapel: sanitizeString(payload.nama_mapel),
      urutan_rapor: urutan,
      kkm: Number(payload.kkm || 6.0),
      is_aktif: payload.is_aktif !== false && String(payload.is_aktif) !== 'false'
    };

    if (payload.id) {
      updateRowObject(SHEETS.MAPEL, payload.id, data);
    } else {
      insertRowObject(SHEETS.MAPEL, { id: Utilities.getUuid(), ...data });
    }

    logAudit(sessionUser, 'SAVE_MAPEL', 'ACADEMIC', payload.id || 'NEW', data.nama_mapel);
    return { success: true, message: `Mata pelajaran ${data.nama_mapel} berhasil disimpan.` };
  } finally {
    lock.releaseLock();
  }
}