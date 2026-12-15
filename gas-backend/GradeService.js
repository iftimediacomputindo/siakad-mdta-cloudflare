/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: GradeService.gs
 * Deskripsi: Pengolahan Nilai Skala 1-10, Konversi Huruf, Rata-Rata Kelas,
 *            Peringkat/Ranking, Penilaian Kepribadian, & Catatan Siswa
 * ============================================================================
 */

/**
 * Mengambil lembar input nilai satu rombel dan satu mata pelajaran pada semester terpilih
 * @param {Object} sessionUser
 * @param {Object} params { semester_id, rombel_id, mapel_id }
 */
function getGradeSheetByClassMapel(sessionUser, params) {
  requirePermission(sessionUser, ['nilai.write.kelas', 'nilai.write.mapel', 'nilai.read']);
  validateRequired(params, ['semester_id', 'rombel_id', 'mapel_id']);

  const semester = getSheetObjects(SHEETS.SEMESTER, true).find(s => s.id === params.semester_id) || {};
  const isSemesterLocked = String(semester.is_nilai_locked) === 'true' || semester.is_nilai_locked === true;

  const anggota = getSheetObjects(SHEETS.ANGGOTA_KELAS, false)
    .filter(a => a.rombel_id === params.rombel_id && a.status_anggota === 'AKTIF');
  const siswaMap = new Map(getSheetObjects(SHEETS.SISWA, false).map(s => [s.id, s]));

  const nilaiRecords = getSheetObjects(SHEETS.NILAI, false).filter(n =>
    n.semester_id === params.semester_id &&
    n.rombel_id === params.rombel_id &&
    n.mapel_id === params.mapel_id
  );
  const nilaiBySiswa = new Map(nilaiRecords.map(n => [n.siswa_id, n]));

  const komponenList = getSheetObjects(SHEETS.KOMPONEN_NILAI, true)
    .filter(k => String(k.is_aktif) === 'true' || k.is_aktif === true);

  const rows = anggota
    .map(a => {
      const s = siswaMap.get(a.siswa_id);
      if (!s || s.status_siswa !== 'AKTIF') return null;
      const n = nilaiBySiswa.get(s.id);
      return {
        siswa_id: s.id,
        nis: s.nis,
        nama_lengkap: s.nama_lengkap,
        nilai_id: n ? n.id : '',
        nilai_tugas: n && n.nilai_tugas !== '' ? Number(n.nilai_tugas) : '',
        nilai_uts: n && n.nilai_uts !== '' ? Number(n.nilai_uts) : '',
        nilai_uas: n && n.nilai_uas !== '' ? Number(n.nilai_uas) : '',
        nilai_praktik: n && n.nilai_praktik !== '' ? Number(n.nilai_praktik) : '',
        nilai_akhir_angka: n && n.nilai_akhir_angka !== '' ? Number(n.nilai_akhir_angka) : '',
        nilai_akhir_huruf: n ? n.nilai_akhir_huruf : '-',
        is_locked: n ? (String(n.is_locked) === 'true' || n.is_locked === true) : false
      };
    })
    .filter(Boolean)
    .sort((a, b) => String(a.nama_lengkap).localeCompare(String(b.nama_lengkap)));

  return {
    is_semester_locked: isSemesterLocked,
    komponen: komponenList,
    rows: rows
  };
}

/**
 * Menghitung nilai akhir skala 1-10 berdasarkan bobot komponen aktif
 */
function calculateWeightedGrade10_(item, bobotMap) {
  const fields = [
    { key: 'nilai_tugas', code: 'TUGAS' },
    { key: 'nilai_uts', code: 'UTS' },
    { key: 'nilai_uas', code: 'UAS' },
    { key: 'nilai_praktik', code: 'PRAKTIK' }
  ];

  let totalWeighted = 0;
  let totalWeightUsed = 0;

  fields.forEach(f => {
    const raw = item[f.key];
    if (raw !== '' && raw !== null && raw !== undefined && !isNaN(Number(raw))) {
      const val = Number(raw);
      validateGradeScore(val, f.code);
      const weight = bobotMap[f.code] || 25;
      totalWeighted += val * weight;
      totalWeightUsed += weight;
    }
  });

  if (totalWeightUsed === 0) return { angka: '', huruf: '-' };

  const rawAvg = totalWeighted / totalWeightUsed;
  // Rapor MDTA menggunakan bilangan bulat skala 1 - 10
  const finalInt = Math.min(10, Math.max(1, Math.round(rawAvg)));
  return {
    angka: finalInt,
    huruf: angkaKeHurufRapor(finalInt)
  };
}

/**
 * Menyimpan atau memperbarui nilai massal satu mata pelajaran dalam satu rombel
 */
function saveBulkGrades(sessionUser, payload) {
  requirePermission(sessionUser, ['nilai.write.kelas', 'nilai.write.mapel']);
  validateRequired(payload, ['semester_id', 'rombel_id', 'mapel_id', 'items']);

  const semester = getSheetObjects(SHEETS.SEMESTER, true).find(s => s.id === payload.semester_id) || {};
  if (String(semester.is_nilai_locked) === 'true' || semester.is_nilai_locked === true) {
    throw new Error('Penginputan nilai pada semester ini telah dikunci oleh Administrator/Kepala Madrasah.');
  }

  const komponenList = getSheetObjects(SHEETS.KOMPONEN_NILAI, true);
  const bobotMap = {};
  komponenList.forEach(k => {
    bobotMap[k.kode_komponen] = Number(k.bobot_persen || 25);
  });

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getMainSpreadsheet();
    const sheet = ss.getSheetByName(SHEETS.NILAI);
    const headers = DATABASE_SCHEMA[SHEETS.NILAI].headers;
    const allNilai = getSheetObjects(SHEETS.NILAI, false);

    const existingMap = new Map();
    allNilai.forEach(n => {
      if (
        n.semester_id === payload.semester_id &&
        n.rombel_id === payload.rombel_id &&
        n.mapel_id === payload.mapel_id
      ) {
        existingMap.set(n.siswa_id, n);
      }
    });

    const nowStr = nowDateTime();
    const shouldLock = Boolean(payload.lock_after_save);
    const newRows = [];

    payload.items.forEach(item => {
      const existing = existingMap.get(item.siswa_id);
      if (existing && (String(existing.is_locked) === 'true' || existing.is_locked === true) && sessionUser.role_code !== 'SUPER_ADMIN') {
        throw new Error('Sebagian nilai sudah dikunci dan tidak dapat diubah tanpa pembukaan kunci oleh Admin.');
      }

      const calc = calculateWeightedGrade10_(item, bobotMap);
      const isLockedFinal = existing ? (shouldLock || Boolean(existing.is_locked)) : shouldLock;

      const rowVals = [
        existing ? existing.id : Utilities.getUuid(),
        payload.semester_id,
        payload.rombel_id,
        item.siswa_id,
        payload.mapel_id,
        item.nilai_tugas !== '' && item.nilai_tugas !== null ? Number(item.nilai_tugas) : '',
        item.nilai_uts !== '' && item.nilai_uts !== null ? Number(item.nilai_uts) : '',
        item.nilai_uas !== '' && item.nilai_uas !== null ? Number(item.nilai_uas) : '',
        item.nilai_praktik !== '' && item.nilai_praktik !== null ? Number(item.nilai_praktik) : '',
        calc.angka,
        calc.huruf,
        isLockedFinal,
        sessionUser.id,
        nowStr
      ];

      if (existing) {
        sheet.getRange(existing._rowIndex, 1, 1, headers.length).setValues([rowVals]);
      } else {
        newRows.push(rowVals);
      }
    });

    if (newRows.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
    }

    invalidateSheetCache(SHEETS.NILAI);
    logAudit(sessionUser, 'BULK_SAVE_NILAI', 'NILAI', payload.mapel_id, {
      semester_id: payload.semester_id,
      rombel_id: payload.rombel_id,
      jumlah_siswa: payload.items.length,
      locked: shouldLock
    });

    return {
      success: true,
      message: `Nilai ${payload.items.length} santri berhasil disimpan${shouldLock ? ' dan dikunci' : ''}.`
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menghitung Leger Nilai, Rata-Rata Kelas per Mapel, Nilai Kurang, & Ranking Peringkat
 * Tidak mencampur nilai Semester I dan Semester II.
 * @param {Object} sessionUser
 * @param {Object} params { semester_id, rombel_id }
 */
function getClassGradeLedgerAndRanking(sessionUser, params) {
  requirePermission(sessionUser, ['nilai.write.kelas', 'nilai.write.mapel', 'nilai.read', 'rapor.draft']);
  validateRequired(params, ['semester_id', 'rombel_id']);

  const mapels = getSheetObjects(SHEETS.MAPEL, true)
    .filter(m => String(m.is_aktif) === 'true' || m.is_aktif === true)
    .sort((a, b) => Number(a.urutan_rapor || 99) - Number(b.urutan_rapor || 99));

  const anggota = getSheetObjects(SHEETS.ANGGOTA_KELAS, false)
    .filter(a => a.rombel_id === params.rombel_id && a.status_anggota === 'AKTIF');
  const siswaMap = new Map(getSheetObjects(SHEETS.SISWA, false).map(s => [s.id, s]));

  // Ambil nilai hanya pada semester_id & rombel_id yang diminta (tidak mencampur semester)
  const nilaiSemester = getSheetObjects(SHEETS.NILAI, false).filter(n =>
    n.semester_id === params.semester_id &&
    n.rombel_id === params.rombel_id
  );

  // Hitung rata-rata kelas per mata pelajaran
  const classAvgByMapel = {};
  mapels.forEach(m => {
    const scores = nilaiSemester
      .filter(n => n.mapel_id === m.id && n.nilai_akhir_angka !== '' && !isNaN(Number(n.nilai_akhir_angka)))
      .map(n => Number(n.nilai_akhir_angka));
    classAvgByMapel[m.id] = scores.length > 0
      ? Number((scores.reduce((acc, v) => acc + v, 0) / scores.length).toFixed(1))
      : 0;
  });

  // Pedoman poin nilai kurang sesuai Halaman 3 Rapor (5=1, 4=2, 3=3, 2=4, 1=5)
  const deficitMap = getConfigValue('DEFICIT_POINT_MAP', { '5': 1, '4': 2, '3': 3, '2': 4, '1': 5 });

  // Susun rekap per santri
  const studentRows = anggota
    .map(a => {
      const s = siswaMap.get(a.siswa_id);
      if (!s || s.status_siswa !== 'AKTIF') return null;

      let jumlahNilai = 0;
      let countMapelTerisi = 0;
      let jumlahNilaiKurang = 0;
      const mapelScores = {};

      mapels.forEach(m => {
        const rec = nilaiSemester.find(n => n.siswa_id === s.id && n.mapel_id === m.id);
        const val = rec && rec.nilai_akhir_angka !== '' ? Number(rec.nilai_akhir_angka) : null;
        mapelScores[m.id] = {
          angka: val,
          huruf: rec ? rec.nilai_akhir_huruf : '-',
          rata_kelas: classAvgByMapel[m.id] || 0
        };

        if (val !== null && !isNaN(val)) {
          jumlahNilai += val;
          countMapelTerisi++;
          if (val < 6) {
            jumlahNilaiKurang += Number(deficitMap[String(Math.round(val))] || 1);
          }
        }
      });

      const rataRataSiswa = countMapelTerisi > 0 ? Number((jumlahNilai / countMapelTerisi).toFixed(2)) : 0;

      return {
        siswa_id: s.id,
        nis: s.nis,
        nama_lengkap: s.nama_lengkap,
        mapel_scores: mapelScores,
        jumlah_nilai: jumlahNilai,
        rata_rata_siswa: rataRataSiswa,
        jumlah_nilai_kurang: jumlahNilaiKurang,
        ranking: 0
      };
    })
    .filter(Boolean);

  // Hitung Peringkat (Dense/Standard Competition Ranking untuk nilai sama)
  const sortedForRank = [...studentRows].sort((a, b) => {
    if (b.jumlah_nilai !== a.jumlah_nilai) return b.jumlah_nilai - a.jumlah_nilai;
    return a.jumlah_nilai_kurang - b.jumlah_nilai_kurang;
  });

  sortedForRank.forEach((row, idx) => {
    if (idx > 0 && sortedForRank[idx - 1].jumlah_nilai === row.jumlah_nilai) {
      row.ranking = sortedForRank[idx - 1].ranking;
    } else {
      row.ranking = idx + 1;
    }
  });

  // Kembalikan terurut abjad nama untuk leger, namun membawa properti ranking yang akurat
  studentRows.sort((a, b) => String(a.nama_lengkap).localeCompare(String(b.nama_lengkap)));

  return {
    total_siswa: studentRows.length,
    mapels: mapels,
    class_avg_by_mapel: classAvgByMapel,
    students: studentRows
  };
}

/**
 * Mengambil & Menyimpan Penilaian Kepribadian (Kelakuan, Kerajinan, Kebersihan)
 */
function getKepribadianByClass(sessionUser, params) {
  requirePermission(sessionUser, ['kepribadian.write.kelas', 'nilai.read', 'rapor.draft']);
  validateRequired(params, ['semester_id', 'rombel_id']);

  const anggota = getSheetObjects(SHEETS.ANGGOTA_KELAS, false)
    .filter(a => a.rombel_id === params.rombel_id && a.status_anggota === 'AKTIF');
  const siswaMap = new Map(getSheetObjects(SHEETS.SISWA, false).map(s => [s.id, s]));
  const kepRecords = getSheetObjects(SHEETS.KEPRIBADIAN, false).filter(k =>
    k.semester_id === params.semester_id && k.rombel_id === params.rombel_id
  );
  const kepBySiswa = new Map(kepRecords.map(k => [k.siswa_id, k]));

  return anggota
    .map(a => {
      const s = siswaMap.get(a.siswa_id);
      if (!s || s.status_siswa !== 'AKTIF') return null;
      const k = kepBySiswa.get(s.id);
      return {
        siswa_id: s.id,
        nis: s.nis,
        nama_lengkap: s.nama_lengkap,
        kelakuan: k ? k.kelakuan : 'B',
        kerajinan: k ? k.kerajinan : 'B',
        kebersihan: k ? k.kebersihan : 'B'
      };
    })
    .filter(Boolean)
    .sort((a, b) => String(a.nama_lengkap).localeCompare(String(b.nama_lengkap)));
}

function saveBulkKepribadian(sessionUser, payload) {
  requirePermission(sessionUser, ['kepribadian.write.kelas', 'nilai.write.kelas']);
  validateRequired(payload, ['semester_id', 'rombel_id', 'items']);

  const lock = LockService.getScriptLock();
  lock.waitLock(12000);

  try {
    const ss = getMainSpreadsheet();
    const sheet = ss.getSheetByName(SHEETS.KEPRIBADIAN);
    const headers = DATABASE_SCHEMA[SHEETS.KEPRIBADIAN].headers;
    const allKep = getSheetObjects(SHEETS.KEPRIBADIAN, false);
    const nowStr = nowDateTime();

    const existingMap = new Map();
    allKep.forEach(k => {
      if (k.semester_id === payload.semester_id && k.rombel_id === payload.rombel_id) {
        existingMap.set(k.siswa_id, k);
      }
    });

    const newRows = [];
    payload.items.forEach(item => {
      validatePersonalityCode(item.kelakuan, 'Kelakuan');
      validatePersonalityCode(item.kerajinan, 'Kerajinan');
      validatePersonalityCode(item.kebersihan, 'Kebersihan');

      const existing = existingMap.get(item.siswa_id);
      const rowVals = [
        existing ? existing.id : Utilities.getUuid(),
        payload.semester_id,
        payload.rombel_id,
        item.siswa_id,
        String(item.kelakuan).toUpperCase(),
        String(item.kerajinan).toUpperCase(),
        String(item.kebersihan).toUpperCase(),
        sessionUser.id,
        nowStr
      ];

      if (existing) {
        sheet.getRange(existing._rowIndex, 1, 1, headers.length).setValues([rowVals]);
      } else {
        newRows.push(rowVals);
      }
    });

    if (newRows.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
    }

    invalidateSheetCache(SHEETS.KEPRIBADIAN);
    logAudit(sessionUser, 'BULK_SAVE_KEPRIBADIAN', 'NILAI', payload.rombel_id, { jumlah_siswa: payload.items.length });
    return { success: true, message: 'Penilaian kepribadian berhasil disimpan.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mengambil & Menyimpan Catatan Perkembangan Siswa (Halaman 2 Buku Raport)
 */
function getCatatanPerkembanganList(sessionUser, params) {
  requirePermission(sessionUser, ['catatan.write.kelas', 'nilai.read', 'rapor.draft']);
  let list = getSheetObjects(SHEETS.CATATAN_SISWA, false);

  if (params.rombel_id) list = list.filter(c => c.rombel_id === params.rombel_id);
  if (params.semester_id) list = list.filter(c => c.semester_id === params.semester_id);
  if (params.siswa_id) list = list.filter(c => c.siswa_id === params.siswa_id);

  const siswaMap = new Map(getSheetObjects(SHEETS.SISWA, false).map(s => [s.id, s]));
  const guruMap = new Map(getSheetObjects(SHEETS.GURU, true).map(g => [g.id, g.nama_lengkap]));

  return list.reverse().map(c => {
    const s = siswaMap.get(c.siswa_id) || {};
    return {
      ...c,
      nis: s.nis || '-',
      nama_siswa: s.nama_lengkap || '-',
      nama_wali_kelas: guruMap.get(c.wali_kelas_id) || 'Wali Kelas'
    };
  });
}

function saveCatatanPerkembangan(sessionUser, payload) {
  requirePermission(sessionUser, ['catatan.write.kelas', 'nilai.write.kelas']);
  validateRequired(payload, ['siswa_id', 'semester_id', 'rombel_id', 'tanggal', 'isi_catatan']);
  validateDateISO(payload.tanggal, 'Tanggal Catatan');

  const rombel = getSheetObjects(SHEETS.ROMBEL, true).find(r => r.id === payload.rombel_id) || {};
  const semester = getSheetObjects(SHEETS.SEMESTER, true).find(s => s.id === payload.semester_id) || {};
  const labelDefault = `Rombel ${rombel.nama_rombel || '-'} / ${semester.nama_semester || '-'}`;

  const item = {
    id: Utilities.getUuid(),
    siswa_id: payload.siswa_id,
    semester_id: payload.semester_id,
    rombel_id: payload.rombel_id,
    tanggal: payload.tanggal,
    kelas_semester_label: sanitizeString(payload.kelas_semester_label || labelDefault),
    isi_catatan: sanitizeString(payload.isi_catatan),
    wali_kelas_id: rombel.wali_kelas_id || sessionUser.ref_id || '',
    created_at: nowDateTime()
  };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    insertRowObject(SHEETS.CATATAN_SISWA, item);
  } finally {
    lock.releaseLock();
  }

  logAudit(sessionUser, 'CREATE_CATATAN_SISWA', 'NILAI', item.id, { siswa_id: item.siswa_id });
  return { success: true, message: 'Catatan perkembangan santri berhasil disimpan untuk Halaman 2 Rapor.' };
}