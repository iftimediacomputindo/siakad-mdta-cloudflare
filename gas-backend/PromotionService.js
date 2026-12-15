/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: PromotionService.gs
 * Deskripsi: Evaluasi Kriteria Akademik/Absensi/Kepribadian, Rekomendasi Sistem,
 *            dan Persetujuan Keputusan Kenaikan Kelas & Kelulusan MDTA
 * ============================================================================
 */

/**
 * Mengambil atau memperbarui konfigurasi kriteria kenaikan kelas & kelulusan
 * @param {Object} sessionUser
 */
function getPromotionCriteriaConfig(sessionUser) {
  requirePermission(sessionUser, ['rapor.draft', 'rapor.approve', 'kenaikan.approve', 'kelulusan.approve']);
  const defaultCriteria = {
    max_nilai_kurang: 3,
    min_kehadiran_persen: 75,
    min_kepribadian: 'C'
  };
  return getConfigValue('PROMOTION_CRITERIA', defaultCriteria);
}

function updatePromotionCriteriaConfig(sessionUser, payload) {
  requirePermission(sessionUser, ['kenaikan.approve', 'kelulusan.approve']);
  validateRequired(payload, ['max_nilai_kurang', 'min_kehadiran_persen', 'min_kepribadian']);

  const newCriteria = {
    max_nilai_kurang: Math.max(0, parseInt(payload.max_nilai_kurang, 10)),
    min_kehadiran_persen: Math.min(100, Math.max(0, parseInt(payload.min_kehadiran_persen, 10))),
    min_kepribadian: ['B', 'C', 'K'].includes(String(payload.min_kepribadian).toUpperCase())
      ? String(payload.min_kepribadian).toUpperCase()
      : 'C'
  };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    updateRowObject(SHEETS.CONFIG, 'PROMOTION_CRITERIA', {
      value: JSON.stringify(newCriteria),
      updated_at: nowDateTime(),
      updated_by: sessionUser.id
    }, 'key');
  } finally {
    lock.releaseLock();
  }

  logAudit(sessionUser, 'UPDATE_PROMOTION_CRITERIA', 'ACADEMIC', 'PROMOTION_CRITERIA', newCriteria);
  return { success: true, message: 'Kriteria kenaikan kelas dan kelulusan berhasil diperbarui.', data: newCriteria };
}

/**
 * Mengevaluasi seluruh santri dalam rombel untuk Kenaikan Kelas (Tingkat 1-3)
 * atau Kelulusan Akhir (Tingkat Akhir MDTA) beserta rekomendasi sistem.
 * @param {Object} sessionUser
 * @param {Object} params { semester_id, rombel_id }
 */
function getAcademicDecisionEvaluation(sessionUser, params) {
  requirePermission(sessionUser, ['rapor.draft', 'rapor.approve', 'kenaikan.approve', 'kelulusan.approve']);
  validateRequired(params, ['semester_id', 'rombel_id']);

  const semester = getSheetObjects(SHEETS.SEMESTER, true).find(s => s.id === params.semester_id) || {};
  const tahunAjaran = getSheetObjects(SHEETS.TAHUN_AJARAN, true).find(t => t.id === semester.tahun_ajaran_id) || {};
  const rombel = getSheetObjects(SHEETS.ROMBEL, true).find(r => r.id === params.rombel_id) || {};
  const kelas = getSheetObjects(SHEETS.KELAS, true).find(k => k.id === rombel.kelas_id) || {};
  const isTingkatAkhir = String(kelas.is_tingkat_akhir) === 'true' || kelas.is_tingkat_akhir === true;

  const criteria = getPromotionCriteriaConfig(sessionUser);
  const ledger = getClassGradeLedgerAndRanking(sessionUser, params);
  const rekapAbs = getRekapAbsensiSemester(sessionUser, params);
  const kepList = getKepribadianByClass(sessionUser, params);

  const absMap = new Map(rekapAbs.map(a => [a.siswa_id, a]));
  const kepMap = new Map(kepList.map(k => [k.siswa_id, k]));

  const existingKenaikan = getSheetObjects(SHEETS.KENAIKAN, false)
    .filter(k => k.tahun_ajaran_id === tahunAjaran.id && k.rombel_asal_id === params.rombel_id);
  const existingKelulusan = getSheetObjects(SHEETS.KELULUSAN, false)
    .filter(l => l.tahun_ajaran_id === tahunAjaran.id && l.rombel_id === params.rombel_id);

  const kenMap = new Map(existingKenaikan.map(k => [k.siswa_id, k]));
  const lulMap = new Map(existingKelulusan.map(l => [l.siswa_id, l]));
  const guruMap = new Map(getSheetObjects(SHEETS.GURU, true).map(g => [g.id, g.nama_lengkap]));
  const userMap = new Map(getSheetObjects(SHEETS.USERS, false).map(u => [u.id, u.nama_lengkap]));

  const kepRank = { B: 3, C: 2, K: 1 };
  const minKepScore = kepRank[criteria.min_kepribadian] || 2;

  // Hitung tingkat tujuan default jika naik kelas
  const nextTingkatNum = Number(kelas.tingkat || 1) + 1;
  const tingkatLabelMap = { 2: 'II (Dua)', 3: 'III (Tiga)', 4: 'IV (Empat)' };
  const defaultTingkatTujuan = tingkatLabelMap[nextTingkatNum] || `Kelas ${nextTingkatNum}`;

  const rows = ledger.students.map(st => {
    const abs = absMap.get(st.siswa_id) || { sakit: 0, izin: 0, alpha: 0, persentase_hadir: 100 };
    const kep = kepMap.get(st.siswa_id) || { kelakuan: 'B', kerajinan: 'B', kebersihan: 'B' };

    const lowestKep = Math.min(
      kepRank[kep.kelakuan] || 3,
      kepRank[kep.kerajinan] || 3,
      kepRank[kep.kebersihan] || 3
    );

    const passNilai = st.jumlah_nilai_kurang <= criteria.max_nilai_kurang && st.jumlah_nilai > 0;
    const passAbsensi = abs.persentase_hadir >= criteria.min_kehadiran_persen;
    const passKepribadian = lowestKep >= minKepScore;

    let rekomendasi = isTingkatAkhir ? 'LULUS' : 'NAIK';
    const alasanList = [];

    if (st.jumlah_nilai === 0) {
      rekomendasi = 'PERTIMBANGAN';
      alasanList.push('Nilai belum lengkap');
    } else {
      if (!passNilai) alasanList.push(`Poin nilai kurang (${st.jumlah_nilai_kurang} > maks ${criteria.max_nilai_kurang})`);
      if (!passAbsensi) alasanList.push(`Kehadiran (${abs.persentase_hadir}% < min ${criteria.min_kehadiran_persen}%)`);
      if (!passKepribadian) alasanList.push(`Kepribadian di bawah batas (${criteria.min_kepribadian})`);

      if (alasanList.length >= 2) {
        rekomendasi = isTingkatAkhir ? 'TIDAK_LULUS' : 'TINGGAL';
      } else if (alasanList.length === 1) {
        rekomendasi = 'PERTIMBANGAN';
      }
    }

    const savedRecord = isTingkatAkhir ? lulMap.get(st.siswa_id) : kenMap.get(st.siswa_id);

    return {
      siswa_id: st.siswa_id,
      nis: st.nis,
      nama_lengkap: st.nama_lengkap,
      jumlah_nilai: st.jumlah_nilai,
      rata_rata_siswa: st.rata_rata_siswa,
      ranking: st.ranking,
      jumlah_nilai_kurang: st.jumlah_nilai_kurang,
      absensi: abs,
      kepribadian: kep,
      rekomendasi_sistem: rekomendasi,
      catatan_evaluasi_sistem: alasanList.length > 0 ? alasanList.join('; ') : 'Memenuhi seluruh kriteria akademik & sikap',
      decision_id: savedRecord ? savedRecord.id : '',
      keputusan_final: savedRecord ? savedRecord.keputusan_final : 'MENUNGGU_PERSETUJUAN',
      tingkat_tujuan: savedRecord && savedRecord.tingkat_tujuan ? savedRecord.tingkat_tujuan : defaultTingkatTujuan,
      nomor_ijazah_mdta: savedRecord && savedRecord.nomor_ijazah_mdta ? savedRecord.nomor_ijazah_mdta : '',
      catatan_keputusan: savedRecord && savedRecord.catatan_keputusan ? savedRecord.catatan_keputusan : '',
      approved_by_name: savedRecord && savedRecord.approved_by ? (userMap.get(savedRecord.approved_by) || 'Kepala Madrasah') : '',
      approved_at: savedRecord ? savedRecord.approved_at : ''
    };
  });

  return {
    mode: isTingkatAkhir ? 'KELULUSAN' : 'KENAIKAN',
    tahun_ajaran: tahunAjaran,
    semester: semester,
    rombel: rombel,
    kelas: kelas,
    criteria: criteria,
    rows: rows
  };
}

/**
 * Menyimpan draf usulan keputusan kenaikan kelas / kelulusan (Status: MENUNGGU_PERSETUJUAN)
 * Tidak mengubah keputusan yang sudah disahkan Kepala Madrasah kecuali oleh pejabat berwenang.
 */
function saveAcademicDecisionDrafts(sessionUser, payload) {
  requirePermission(sessionUser, ['rapor.draft', 'rapor.approve', 'kenaikan.approve', 'kelulusan.approve']);
  validateRequired(payload, ['semester_id', 'rombel_id', 'mode', 'items']);

  const semester = getSheetObjects(SHEETS.SEMESTER, true).find(s => s.id === payload.semester_id) || {};
  const tahunAjaranId = semester.tahun_ajaran_id;
  if (!tahunAjaranId) throw new Error('Tahun ajaran tidak ditemukan.');

  const isKelulusan = payload.mode === 'KELULUSAN';
  const sheetName = isKelulusan ? SHEETS.KELULUSAN : SHEETS.KENAIKAN;
  const headers = DATABASE_SCHEMA[sheetName].headers;

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getMainSpreadsheet();
    const sheet = ss.getSheetByName(sheetName);
    const existingAll = getSheetObjects(sheetName, false);
    const newRows = [];

    payload.items.forEach(item => {
      const existing = existingAll.find(r =>
        r.tahun_ajaran_id === tahunAjaranId &&
        r.siswa_id === item.siswa_id
      );

      // Jika sudah disetujui Kepala Madrasah, jangan ditimpa oleh draf wali kelas
      if (existing && existing.approved_by && !['SUPER_ADMIN', 'KEPALA_MADRASAH'].includes(sessionUser.role_code)) {
        return;
      }

      if (isKelulusan) {
        const rowVals = [
          existing ? existing.id : Utilities.getUuid(),
          tahunAjaranId,
          item.siswa_id,
          payload.rombel_id,
          Number(item.nilai_rata_akhir || 0),
          item.rekomendasi_sistem || 'LULUS',
          existing && existing.approved_by ? existing.keputusan_final : (item.usulan_keputusan || 'MENUNGGU_PERSETUJUAN'),
          sanitizeString(item.nomor_ijazah_mdta || ''),
          item.tanggal_kelulusan || todayDate(),
          existing ? existing.approved_by : '',
          existing ? existing.approved_at : ''
        ];
        if (existing) {
          sheet.getRange(existing._rowIndex, 1, 1, headers.length).setValues([rowVals]);
        } else {
          newRows.push(rowVals);
        }
      } else {
        const rowVals = [
          existing ? existing.id : Utilities.getUuid(),
          tahunAjaranId,
          item.siswa_id,
          payload.rombel_id,
          item.rekomendasi_sistem || 'NAIK',
          existing && existing.approved_by ? existing.keputusan_final : (item.usulan_keputusan || 'MENUNGGU_PERSETUJUAN'),
          sanitizeString(item.tingkat_tujuan || ''),
          sanitizeString(item.catatan_keputusan || ''),
          existing ? existing.approved_by : '',
          existing ? existing.approved_at : ''
        ];
        if (existing) {
          sheet.getRange(existing._rowIndex, 1, 1, headers.length).setValues([rowVals]);
        } else {
          newRows.push(rowVals);
        }
      }
    });

    if (newRows.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
    }

    invalidateSheetCache(sheetName);
    logAudit(sessionUser, 'SAVE_DECISION_DRAFTS', 'ACADEMIC', payload.rombel_id, {
      mode: payload.mode,
      count: payload.items.length
    });

    return {
      success: true,
      message: 'Usulan keputusan akademik berhasil disimpan. Menunggu persetujuan Kepala Madrasah.'
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Pengesahan Resmi Keputusan Kenaikan Kelas atau Kelulusan oleh Kepala Madrasah
 */
function approveAcademicDecisionsBatch(sessionUser, payload) {
  requirePermission(sessionUser, ['kenaikan.approve', 'kelulusan.approve']);
  validateRequired(payload, ['semester_id', 'rombel_id', 'mode', 'decisions']);

  const semester = getSheetObjects(SHEETS.SEMESTER, true).find(s => s.id === payload.semester_id) || {};
  const tahunAjaranId = semester.tahun_ajaran_id;
  const isKelulusan = payload.mode === 'KELULUSAN';
  const sheetName = isKelulusan ? SHEETS.KELULUSAN : SHEETS.KENAIKAN;
  const nowStr = nowDateTime();

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const existingAll = getSheetObjects(sheetName, false);
    let approvedCount = 0;

    payload.decisions.forEach(dec => {
      const target = existingAll.find(r =>
        r.tahun_ajaran_id === tahunAjaranId &&
        r.siswa_id === dec.siswa_id
      );

      if (!target) return;

      const validDecisions = isKelulusan ? ['LULUS', 'TIDAK_LULUS'] : ['NAIK', 'TINGGAL'];
      if (!validDecisions.includes(dec.keputusan_final)) {
        throw new Error(`Keputusan akhir tidak valid: ${dec.keputusan_final}`);
      }

      const updates = {
        keputusan_final: dec.keputusan_final,
        approved_by: sessionUser.id,
        approved_at: nowStr
      };

      if (isKelulusan) {
        if (dec.nomor_ijazah_mdta !== undefined) updates.nomor_ijazah_mdta = sanitizeString(dec.nomor_ijazah_mdta);
      } else {
        if (dec.tingkat_tujuan !== undefined) updates.tingkat_tujuan = sanitizeString(dec.tingkat_tujuan);
        if (dec.catatan_keputusan !== undefined) updates.catatan_keputusan = sanitizeString(dec.catatan_keputusan);
      }

      updateRowObject(sheetName, target.id, updates);

      // Jika dinyatakan LULUS, perbarui status_siswa menjadi LULUS
      if (isKelulusan && dec.keputusan_final === 'LULUS') {
        updateRowObject(SHEETS.SISWA, dec.siswa_id, {
          status_siswa: 'LULUS',
          updated_at: nowStr
        });
      }

      approvedCount++;
    });

    logAudit(sessionUser, 'APPROVE_ACADEMIC_DECISION', 'ACADEMIC', payload.rombel_id, {
      mode: payload.mode,
      approved_count: approvedCount
    });

    return {
      success: true,
      message: `${approvedCount} keputusan ${isKelulusan ? 'kelulusan' : 'kenaikan kelas'} telah resmi disahkan dan otomatis tampil di Rapor.`
    };
  } finally {
    lock.releaseLock();
  }
}