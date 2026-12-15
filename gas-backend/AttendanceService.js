/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: AttendanceService.gs
 * Deskripsi: Presensi Harian/Mapel, Input Massal per Kelas, Validasi Rapor,
 *            dan Rekapitulasi Kehadiran Semester/Tahunan
 * ============================================================================
 */

/**
 * Mengambil daftar santri dalam satu rombel beserta status absensinya pada tanggal tertentu
 * @param {Object} sessionUser
 * @param {Object} params { semester_id, rombel_id, tanggal, tipe_absensi, jadwal_id }
 * @returns {Object}
 */
function getAbsensiByClassDate(sessionUser, params) {
  requirePermission(sessionUser, ['absensi.write.kelas', 'absensi.write.mapel', 'siswa.read']);
  validateRequired(params, ['semester_id', 'rombel_id', 'tanggal']);
  validateDateISO(params.tanggal, 'Tanggal Presensi');

  const tipe = params.tipe_absensi || 'HARIAN';
  const jadwalId = params.jadwal_id || '';

  // Ambil daftar siswa aktif pada rombel tersebut
  const anggota = getSheetObjects(SHEETS.ANGGOTA_KELAS, false)
    .filter(a => a.rombel_id === params.rombel_id && a.status_anggota === 'AKTIF');
  const siswaMap = new Map(getSheetObjects(SHEETS.SISWA, false).map(s => [s.id, s]));

  // Ambil record absensi yang sudah ada pada tanggal & filter tersebut
  const existingAbs = getSheetObjects(SHEETS.ABSENSI, false).filter(a =>
    a.semester_id === params.semester_id &&
    a.rombel_id === params.rombel_id &&
    String(a.tanggal).substring(0, 10) === params.tanggal &&
    a.tipe_absensi === tipe &&
    (tipe === 'HARIAN' || a.jadwal_id === jadwalId)
  );
  const absBySiswa = new Map(existingAbs.map(a => [a.siswa_id, a]));

  const rows = anggota
    .map(a => {
      const s = siswaMap.get(a.siswa_id);
      if (!s || s.status_siswa !== 'AKTIF') return null;
      const rec = absBySiswa.get(s.id);
      return {
        siswa_id: s.id,
        nis: s.nis,
        nama_lengkap: s.nama_lengkap,
        jenis_kelamin: s.jenis_kelamin,
        absensi_id: rec ? rec.id : '',
        status: rec ? rec.status : 'H', // Default Hadir untuk mempercepat input massal
        keterangan: rec ? rec.keterangan : '',
        is_validated: rec ? (String(rec.is_validated) === 'true' || rec.is_validated === true) : false,
        sudah_tercatat: Boolean(rec)
      };
    })
    .filter(Boolean)
    .sort((a, b) => String(a.nama_lengkap).localeCompare(String(b.nama_lengkap)));

  return {
    tanggal: params.tanggal,
    tipe_absensi: tipe,
    sudah_diinput: existingAbs.length > 0,
    siswa_list: rows
  };
}

/**
 * Menyimpan atau memperbarui presensi massal satu kelas (Upsert Batch)
 * @param {Object} sessionUser
 * @param {Object} payload { semester_id, rombel_id, tanggal, tipe_absensi, jadwal_id, items: [{ siswa_id, status, keterangan }] }
 */
function saveBulkAbsensi(sessionUser, payload) {
  requirePermission(sessionUser, ['absensi.write.kelas', 'absensi.write.mapel']);
  validateRequired(payload, ['semester_id', 'rombel_id', 'tanggal', 'items']);
  validateDateISO(payload.tanggal, 'Tanggal Presensi');

  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw new Error('Daftar kehadiran santri tidak boleh kosong.');
  }

  const tipe = payload.tipe_absensi || 'HARIAN';
  const jadwalId = payload.jadwal_id || '';
  const allowedStatus = ['H', 'S', 'I', 'A'];
  const nowStr = nowDateTime();

  // Hanya Wali Kelas, Operator, Kepala Madrasah, atau Super Admin yang dapat langsung memvalidasi absensi harian untuk rapor
  const autoValidate = ['SUPER_ADMIN', 'KEPALA_MADRASAH', 'OPERATOR', 'WALI_KELAS'].includes(sessionUser.role_code) && tipe === 'HARIAN';

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getMainSpreadsheet();
    const sheet = ss.getSheetByName(SHEETS.ABSENSI);
    const headers = DATABASE_SCHEMA[SHEETS.ABSENSI].headers;
    const allAbs = getSheetObjects(SHEETS.ABSENSI, false);

    // Peta record lama berdasarkan siswa_id pada tanggal & tipe yang sama
    const existingMap = new Map();
    allAbs.forEach(a => {
      if (
        a.semester_id === payload.semester_id &&
        a.rombel_id === payload.rombel_id &&
        String(a.tanggal).substring(0, 10) === payload.tanggal &&
        a.tipe_absensi === tipe &&
        (tipe === 'HARIAN' || a.jadwal_id === jadwalId)
      ) {
        existingMap.set(a.siswa_id, a);
      }
    });

    const newRowsToAppend = [];

    payload.items.forEach(item => {
      const status = String(item.status || 'H').toUpperCase();
      if (!allowedStatus.includes(status)) {
        throw new Error(`Status absensi '${status}' tidak valid.`);
      }

      const existing = existingMap.get(item.siswa_id);
      if (existing) {
        // Update baris yang sudah ada
        const rowValues = [
          existing.id,
          payload.semester_id,
          payload.rombel_id,
          item.siswa_id,
          payload.tanggal,
          tipe,
          jadwalId,
          status,
          sanitizeString(item.keterangan || ''),
          autoValidate ? true : existing.is_validated,
          sessionUser.id,
          nowStr
        ];
        sheet.getRange(existing._rowIndex, 1, 1, headers.length).setValues([rowValues]);
      } else {
        // Siapkan baris baru untuk batch append
        newRowsToAppend.push([
          Utilities.getUuid(),
          payload.semester_id,
          payload.rombel_id,
          item.siswa_id,
          payload.tanggal,
          tipe,
          jadwalId,
          status,
          sanitizeString(item.keterangan || ''),
          autoValidate,
          sessionUser.id,
          nowStr
        ]);
      }
    });

    if (newRowsToAppend.length > 0) {
      const startRow = sheet.getLastRow() + 1;
      sheet.getRange(startRow, 1, newRowsToAppend.length, headers.length).setValues(newRowsToAppend);
    }

    invalidateSheetCache(SHEETS.ABSENSI);

    logAudit(sessionUser, 'BULK_SAVE_ABSENSI', 'ABSENSI', payload.rombel_id, {
      tanggal: payload.tanggal,
      tipe: tipe,
      jumlah_siswa: payload.items.length
    });

    return {
      success: true,
      message: `Presensi ${payload.items.length} santri tanggal ${formatTanggalIndonesia(payload.tanggal)} berhasil disimpan.`
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menghitung Rekapitulasi Kehadiran Semester per Kelas (Digunakan juga oleh Modul Rapor)
 * @param {Object} sessionUser
 * @param {Object} params { semester_id, rombel_id, bulan (opsional YYYY-MM) }
 * @returns {Array<Object>}
 */
function getRekapAbsensiSemester(sessionUser, params) {
  requirePermission(sessionUser, ['absensi.write.kelas', 'absensi.write.mapel', 'siswa.read', 'rapor.draft']);
  validateRequired(params, ['semester_id', 'rombel_id']);

  const anggota = getSheetObjects(SHEETS.ANGGOTA_KELAS, false)
    .filter(a => a.rombel_id === params.rombel_id && a.status_anggota === 'AKTIF');
  const siswaMap = new Map(getSheetObjects(SHEETS.SISWA, false).map(s => [s.id, s]));

  let absRecords = getSheetObjects(SHEETS.ABSENSI, false).filter(a =>
    a.semester_id === params.semester_id &&
    a.rombel_id === params.rombel_id &&
    a.tipe_absensi === 'HARIAN'
  );

  if (params.bulan) {
    absRecords = absRecords.filter(a => String(a.tanggal).startsWith(params.bulan));
  }

  return anggota
    .map(a => {
      const s = siswaMap.get(a.siswa_id);
      if (!s) return null;

      const myAbs = absRecords.filter(r => r.siswa_id === s.id);
      // Untuk rapor resmi, hanya hitung ketidakhadiran yang sudah divalidasi
      const validatedAbs = myAbs.filter(r => String(r.is_validated) === 'true' || r.is_validated === true);

      const hadir = myAbs.filter(r => r.status === 'H').length;
      const sakit = validatedAbs.filter(r => r.status === 'S').length;
      const izin = validatedAbs.filter(r => r.status === 'I').length;
      const alpha = validatedAbs.filter(r => r.status === 'A').length;
      const unvalidatedCount = myAbs.length - validatedAbs.length;

      const totalHari = hadir + sakit + izin + alpha;
      const persentase = totalHari > 0 ? Math.round((hadir / totalHari) * 100) : 100;

      return {
        siswa_id: s.id,
        nis: s.nis,
        nama_lengkap: s.nama_lengkap,
        hadir: hadir,
        sakit: sakit,
        izin: izin,
        alpha: alpha,
        total_hari: totalHari,
        persentase_hadir: persentase,
        unvalidated_count: unvalidatedCount
      };
    })
    .filter(Boolean)
    .sort((a, b) => String(a.nama_lengkap).localeCompare(String(b.nama_lengkap)));
}

/**
 * Memvalidasi seluruh data absensi harian pada rombel & semester terpilih agar siap masuk ke Rapor
 */
function validateAbsensiSemester(sessionUser, payload) {
  requirePermission(sessionUser, ['absensi.write.kelas', 'rapor.draft']);
  validateRequired(payload, ['semester_id', 'rombel_id']);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getMainSpreadsheet();
    const sheet = ss.getSheetByName(SHEETS.ABSENSI);
    const allAbs = getSheetObjects(SHEETS.ABSENSI, false);
    let updatedCount = 0;

    allAbs.forEach(a => {
      if (
        a.semester_id === payload.semester_id &&
        a.rombel_id === payload.rombel_id &&
        a.tipe_absensi === 'HARIAN' &&
        String(a.is_validated) !== 'true' && a.is_validated !== true
      ) {
        sheet.getRange(a._rowIndex, 10).setValue(true); // Kolom ke-10 adalah is_validated
        updatedCount++;
      }
    });

    invalidateSheetCache(SHEETS.ABSENSI);
    logAudit(sessionUser, 'VALIDATE_ABSENSI_RAPOR', 'ABSENSI', payload.rombel_id, {
      semester_id: payload.semester_id,
      records_validated: updatedCount
    });

    return {
      success: true,
      message: `${updatedCount} catatan absensi berhasil divalidasi untuk perhitungan Rapor.`
    };
  } finally {
    lock.releaseLock();
  }
}