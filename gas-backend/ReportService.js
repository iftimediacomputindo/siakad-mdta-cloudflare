/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: ReportService.gs
 * Deskripsi: Kompilasi Rapor 6 Halaman, Pengesahan/Penguncian Rapor,
 *            Snapshot Nilai, & Riwayat Perubahan Rapor
 * ============================================================================
 */

/**
 * Mengambil daftar status rapor seluruh santri dalam satu rombel & semester
 * @param {Object} sessionUser
 * @param {Object} params { semester_id, rombel_id }
 */
function getRaporListByClass(sessionUser, params) {
  requirePermission(sessionUser, ['rapor.draft', 'rapor.print', 'rapor.approve', 'rapor.download.self']);
  validateRequired(params, ['semester_id', 'rombel_id']);

  const anggota = getSheetObjects(SHEETS.ANGGOTA_KELAS, false)
    .filter(a => a.rombel_id === params.rombel_id && a.status_anggota === 'AKTIF');
  const siswaMap = new Map(getSheetObjects(SHEETS.SISWA, false).map(s => [s.id, s]));
  const raporList = getSheetObjects(SHEETS.RAPOR, false).filter(r =>
    r.semester_id === params.semester_id && r.rombel_id === params.rombel_id
  );
  const raporBySiswa = new Map(raporList.map(r => [r.siswa_id, r]));

  // Hitung leger real-time sebagai pratinjau angka sebelum rapor disahkan
  const ledger = getClassGradeLedgerAndRanking(sessionUser, params);
  const ledgerBySiswa = new Map(ledger.students.map(st => [st.siswa_id, st]));

  let rows = anggota
    .map(a => {
      const s = siswaMap.get(a.siswa_id);
      if (!s || s.status_siswa !== 'AKTIF') return null;
      const rep = raporBySiswa.get(s.id);
      const ldg = ledgerBySiswa.get(s.id) || {};

      return {
        siswa_id: s.id,
        nis: s.nis,
        nama_lengkap: s.nama_lengkap,
        rapor_id: rep ? rep.id : '',
        status_rapor: rep ? rep.status_rapor : 'BELUM_DIPROSES',
        jumlah_nilai: rep ? Number(rep.jumlah_nilai) : (ldg.jumlah_nilai || 0),
        rata_rata_siswa: rep ? Number(rep.rata_rata_siswa) : (ldg.rata_rata_siswa || 0),
        ranking_kelas: rep ? Number(rep.ranking_kelas) : (ldg.ranking || 0),
        total_siswa_kelas: rep ? Number(rep.total_siswa_kelas) : ledger.total_siswa,
        catatan_ortu: rep ? rep.catatan_ortu : '',
        tanggal_rapor: rep ? rep.tanggal_rapor : todayDate(),
        disahkan_at: rep ? rep.disahkan_at : '',
        pdf_file_id: rep ? rep.pdf_file_id : ''
      };
    })
    .filter(Boolean)
    .sort((a, b) => String(a.nama_lengkap).localeCompare(String(b.nama_lengkap)));

  // Jika role WALI_SANTRI, saring hanya untuk anaknya sendiri
  if (sessionUser.role_code === 'WALI_SANTRI') {
    rows = rows.filter(r => r.siswa_id === sessionUser.ref_id);
  }

  return rows;
}

/**
 * Mengompilasi / memperbarui draf Rapor untuk seluruh santri dalam satu kelas (Batch)
 * @param {Object} sessionUser
 * @param {Object} payload { semester_id, rombel_id, tanggal_rapor }
 */
function generateRaporBatchForClass(sessionUser, payload) {
  requirePermission(sessionUser, ['rapor.draft', 'rapor.approve']);
  validateRequired(payload, ['semester_id', 'rombel_id']);

  const tanggalRapor = payload.tanggal_rapor || todayDate();
  const ledger = getClassGradeLedgerAndRanking(sessionUser, payload);
  const rekapAbs = getRekapAbsensiSemester(sessionUser, payload);
  const absBySiswa = new Map(rekapAbs.map(a => [a.siswa_id, a]));

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const ss = getMainSpreadsheet();
    const raporSheet = ss.getSheetByName(SHEETS.RAPOR);
    const detailSheet = ss.getSheetByName(SHEETS.RAPOR_DETAIL);
    const raporHeaders = DATABASE_SCHEMA[SHEETS.RAPOR].headers;
    const detailHeaders = DATABASE_SCHEMA[SHEETS.RAPOR_DETAIL].headers;

    const existingRaporAll = getSheetObjects(SHEETS.RAPOR, false);
    const existingDetailAll = getSheetObjects(SHEETS.RAPOR_DETAIL, false);

    // Siapkan 10 baris mata pelajaran tetap sesuai pedoman MDTA
    const fixed10Mapels = [];
    for (let i = 1; i <= 10; i++) {
      const found = ledger.mapels.find(m => Number(m.urutan_rapor) === i);
      fixed10Mapels.push(found || { id: '', urutan_rapor: i, nama_mapel: '' });
    }

    let processedCount = 0;
    const newRaporRows = [];
    const newDetailRows = [];

    ledger.students.forEach(st => {
      const abs = absBySiswa.get(st.siswa_id) || { sakit: 0, izin: 0, alpha: 0 };
      const existing = existingRaporAll.find(r =>
        r.semester_id === payload.semester_id &&
        r.rombel_id === payload.rombel_id &&
        r.siswa_id === st.siswa_id
      );

      // Jangan timpa rapor yang sudah DISAHKAN tanpa prosedur revisi resmi
      if (existing && existing.status_rapor === 'DISAHKAN') {
        return;
      }

      const raporId = existing ? existing.id : Utilities.getUuid();
      const raporRow = [
        raporId,
        payload.semester_id,
        payload.rombel_id,
        st.siswa_id,
        st.jumlah_nilai,
        st.rata_rata_siswa,
        st.ranking,
        ledger.total_siswa,
        st.jumlah_nilai_kurang,
        abs.sakit,
        abs.izin,
        abs.alpha,
        existing ? existing.catatan_ortu : '',
        tanggalRapor,
        existing ? existing.status_rapor : 'DRAFT',
        existing ? existing.disahkan_oleh : '',
        existing ? existing.disahkan_at : '',
        existing ? existing.pdf_file_id : '',
        existing ? existing.riwayat_perubahan : '[]'
      ];

      if (existing) {
        raporSheet.getRange(existing._rowIndex, 1, 1, raporHeaders.length).setValues([raporRow]);
        // Hapus detail lama rapor ini sebelum menulis snapshot baru
        const oldDetails = existingDetailAll
          .filter(d => d.rapor_id === raporId)
          .sort((a, b) => b._rowIndex - a._rowIndex);
        oldDetails.forEach(od => detailSheet.deleteRow(od._rowIndex));
      } else {
        newRaporRows.push(raporRow);
      }

      fixed10Mapels.forEach(m => {
        const sc = m.id ? (st.mapel_scores[m.id] || {}) : {};
        newDetailRows.push([
          Utilities.getUuid(),
          raporId,
          m.id,
          m.urutan_rapor,
          m.nama_mapel,
          sc.angka !== null && sc.angka !== undefined ? sc.angka : '',
          sc.huruf || '',
          sc.rata_kelas || ''
        ]);
      });

      processedCount++;
    });

    if (newRaporRows.length > 0) {
      raporSheet.getRange(raporSheet.getLastRow() + 1, 1, newRaporRows.length, raporHeaders.length).setValues(newRaporRows);
    }
    if (newDetailRows.length > 0) {
      detailSheet.getRange(detailSheet.getLastRow() + 1, 1, newDetailRows.length, detailHeaders.length).setValues(newDetailRows);
    }

    invalidateSheetCache(SHEETS.RAPOR);
    invalidateSheetCache(SHEETS.RAPOR_DETAIL);

    logAudit(sessionUser, 'GENERATE_RAPOR_BATCH', 'RAPOR', payload.rombel_id, {
      semester_id: payload.semester_id,
      processed: processedCount
    });

    return {
      success: true,
      message: `${processedCount} draf Buku Raport berhasil dikompilasi dari database nilai & absensi.`
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Memperbarui catatan orang tua/wali pada Halaman 5/6 Rapor (dengan pencatatan riwayat jika sudah disahkan)
 */
function updateRaporCatatanOrtu(sessionUser, payload) {
  requirePermission(sessionUser, ['rapor.draft', 'rapor.approve']);
  validateRequired(payload, ['rapor_id']);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const rapors = getSheetObjects(SHEETS.RAPOR, false);
    const target = rapors.find(r => r.id === payload.rapor_id);
    if (!target) throw new Error('Dokumen rapor tidak ditemukan.');

    const updates = {
      catatan_ortu: sanitizeString(payload.catatan_ortu || '')
    };
    if (payload.tanggal_rapor) {
      updates.tanggal_rapor = payload.tanggal_rapor;
    }

    // Jika rapor sudah DISAHKAN, wajib mencatat riwayat perubahan
    if (target.status_rapor === 'DISAHKAN') {
      let history = [];
      try { history = JSON.parse(target.riwayat_perubahan || '[]'); } catch (e) {}
      history.push({
        timestamp: nowDateTime(),
        by: sessionUser.nama_lengkap,
        field: 'catatan_ortu',
        old_value: target.catatan_ortu,
        new_value: updates.catatan_ortu
      });
      updates.riwayat_perubahan = JSON.stringify(history);
    }

    updateRowObject(SHEETS.RAPOR, target.id, updates);
    logAudit(sessionUser, 'UPDATE_CATATAN_RAPOR', 'RAPOR', target.id, updates);
    return { success: true, message: 'Catatan orang tua/wali pada rapor berhasil disimpan.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mengesahkan & Mengunci Rapor (Oleh Kepala Madrasah / Super Admin)
 */
function approveAndLockRapor(sessionUser, payload) {
  requirePermission(sessionUser, ['rapor.approve']);
  validateRequired(payload, ['rapor_id']);

  const lock = LockService.getScriptLock();
  lock.waitLock(12000);
  try {
    const rapors = getSheetObjects(SHEETS.RAPOR, false);
    const target = rapors.find(r => r.id === payload.rapor_id);
    if (!target) throw new Error('Dokumen rapor tidak ditemukan.');

    const nowStr = nowDateTime();
    let history = [];
    try { history = JSON.parse(target.riwayat_perubahan || '[]'); } catch (e) {}
    history.push({
      timestamp: nowStr,
      by: sessionUser.nama_lengkap,
      action: 'DISAHKAN_DAN_DIKUNCI'
    });

    updateRowObject(SHEETS.RAPOR, target.id, {
      status_rapor: 'DISAHKAN',
      disahkan_oleh: sessionUser.id,
      disahkan_at: nowStr,
      riwayat_perubahan: JSON.stringify(history)
    });

    logAudit(sessionUser, 'APPROVE_RAPOR', 'RAPOR', target.id, { siswa_id: target.siswa_id });
    return { success: true, message: 'Buku Raport telah resmi disahkan dan dikunci.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mengambil seluruh data lengkap 6 halaman Buku Raport untuk 1 santri atau 1 kelas penuh
 * @param {Object} sessionUser
 * @param {Object} params { semester_id, rombel_id, siswa_id (opsional untuk 1 siswa) }
 * @returns {Array<Object>} Array objek lengkap per santri untuk dirender ke 6 halaman HTML
 */
function getFullRaporBookData(sessionUser, params) {
  requirePermission(sessionUser, ['rapor.draft', 'rapor.print', 'rapor.approve', 'rapor.download.self']);
  validateRequired(params, ['semester_id', 'rombel_id']);

  // Validasi akses khusus WALI_SANTRI
  if (sessionUser.role_code === 'WALI_SANTRI') {
    if (!sessionUser.ref_id || (params.siswa_id && params.siswa_id !== sessionUser.ref_id)) {
      throw new Error('FORBIDDEN: Anda hanya diizinkan mengakses rapor putra/putri Anda sendiri.');
    }
    params.siswa_id = sessionUser.ref_id;

    // Cek kebijakan tunggakan keuangan
    const allowUnpaid = String(getConfigValue('ALLOW_WALI_DOWNLOAD_UNPAID', 'FALSE')).toUpperCase() === 'TRUE';
    if (!allowUnpaid) {
      const tunggakan = getSheetObjects(SHEETS.TAGIHAN, false)
        .filter(t => t.siswa_id === sessionUser.ref_id && Number(t.sisa_tagihan || 0) > 0);
      if (tunggakan.length > 0) {
        throw new Error('Unduhan rapor mandiri sementara ditangguhkan karena masih terdapat administrasi tagihan yang belum lunas. Hubungi Bendahara Madrasah.');
      }
    }
  }

  const madrasah = getSheetObjects(SHEETS.MADRASAH, true)[0] || {};
  const semester = getSheetObjects(SHEETS.SEMESTER, true).find(s => s.id === params.semester_id) || {};
  const tahunAjaran = getSheetObjects(SHEETS.TAHUN_AJARAN, true).find(t => t.id === semester.tahun_ajaran_id) || {};
  const rombel = getSheetObjects(SHEETS.ROMBEL, true).find(r => r.id === params.rombel_id) || {};
  const kelas = getSheetObjects(SHEETS.KELAS, true).find(k => k.id === rombel.kelas_id) || {};
  const waliKelas = getSheetObjects(SHEETS.GURU, true).find(g => g.id === rombel.wali_kelas_id) || {};

  // Konversi logo & TTD Kepala Madrasah menjadi Base64 Data URI agar tidak pecah saat print
  const mediaAssets = {
    logo_madrasah_uri: getDriveImageAsDataUri(madrasah.logo_file_id),
    logo_kemenag_uri: getDriveImageAsDataUri(madrasah.logo_kemenag_id),
    ttd_kepala_uri: getDriveImageAsDataUri(madrasah.ttd_kepala_id),
    ttd_wali_uri: getDriveImageAsDataUri(waliKelas.ttd_file_id)
  };

  let targetRapors = getSheetObjects(SHEETS.RAPOR, false).filter(r =>
    r.semester_id === params.semester_id && r.rombel_id === params.rombel_id
  );
  if (params.siswa_id) {
    targetRapors = targetRapors.filter(r => r.siswa_id === params.siswa_id);
  }

  if (targetRapors.length === 0) {
    throw new Error('Data rapor belum dikompilasi. Klik tombol "Kompilasi / Perbarui Draf Rapor" terlebih dahulu.');
  }

  if (sessionUser.role_code === 'WALI_SANTRI' && targetRapors[0].status_rapor !== 'DISAHKAN') {
    throw new Error('Buku Raport belum disahkan oleh Kepala Madrasah.');
  }

  const siswaMap = new Map(getSheetObjects(SHEETS.SISWA, false).map(s => [s.id, s]));
  const ortuMap = new Map(getSheetObjects(SHEETS.ORANG_TUA, false).map(o => [o.siswa_id, o]));
  const detailAll = getSheetObjects(SHEETS.RAPOR_DETAIL, false);
  const catatanAll = getSheetObjects(SHEETS.CATATAN_SISWA, false);
  const kepAll = getSheetObjects(SHEETS.KEPRIBADIAN, false).filter(k => k.semester_id === params.semester_id);
  const kenaikanAll = getSheetObjects(SHEETS.KENAIKAN, false).filter(k => k.tahun_ajaran_id === tahunAjaran.id);
  const kelulusanAll = getSheetObjects(SHEETS.KELULUSAN, false).filter(k => k.tahun_ajaran_id === tahunAjaran.id);
  const guruMap = new Map(getSheetObjects(SHEETS.GURU, true).map(g => [g.id, g.nama_lengkap]));

  const isTingkatAkhir = String(kelas.is_tingkat_akhir) === 'true' || kelas.is_tingkat_akhir === true;
  const isSemesterGenap = String(semester.kode_semester) === '2';

  return targetRapors
    .map(rep => {
      const siswa = siswaMap.get(rep.siswa_id) || {};
      const ortu = ortuMap.get(rep.siswa_id) || {};
      const details = detailAll
        .filter(d => d.rapor_id === rep.id)
        .sort((a, b) => Number(a.urutan) - Number(b.urutan));

      const kep = kepAll.find(k => k.siswa_id === rep.siswa_id) || { kelakuan: 'B', kerajinan: 'B', kebersihan: 'B' };
      const catatanList = catatanAll
        .filter(c => c.siswa_id === rep.siswa_id)
        .map(c => ({
          tanggal: formatTanggalIndonesia(c.tanggal),
          kelas_semester: c.kelas_semester_label,
          isi: c.isi_catatan,
          wali_kelas: guruMap.get(c.wali_kelas_id) || waliKelas.nama_lengkap || '-'
        }));

      const kenaikan = kenaikanAll.find(k => k.siswa_id === rep.siswa_id) || null;
      const kelulusan = kelulusanAll.find(k => k.siswa_id === rep.siswa_id) || null;

      return {
        rapor: {
          ...rep,
          tanggal_rapor_indo: formatTanggalIndonesia(rep.tanggal_rapor)
        },
        madrasah: madrasah,
        media: mediaAssets,
        periode: {
          tahun_ajaran: tahunAjaran.nama_tahun || '-',
          kode_semester: semester.kode_semester || '1',
          nama_semester: semester.nama_semester || 'Semester I (Ganjil)',
          is_semester_genap: isSemesterGenap,
          nama_kelas: kelas.nama_tingkat || '-',
          nama_rombel: rombel.nama_rombel || '-',
          is_tingkat_akhir: isTingkatAkhir,
          nama_wali_kelas: waliKelas.nama_lengkap || '-'
        },
        siswa: {
          ...siswa,
          tanggal_lahir_indo: formatTanggalIndonesia(siswa.tanggal_lahir),
          tanggal_diterima_indo: formatTanggalIndonesia(siswa.tanggal_diterima || siswa.created_at),
          foto_uri: getDriveImageAsDataUri(siswa.foto_file_id)
        },
        ortu: ortu,
        nilai_details: details,
        kepribadian: kep,
        catatan_perkembangan: catatanList,
        kenaikan: kenaikan,
        kelulusan: kelulusan
      };
    })
    .sort((a, b) => String(a.siswa.nama_lengkap).localeCompare(String(b.siswa.nama_lengkap)));
}