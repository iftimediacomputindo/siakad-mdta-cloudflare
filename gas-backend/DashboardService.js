/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: DashboardService.gs
 * Deskripsi: Agregasi Statistik & Analitik Dashboard Adaptif per Role
 * ============================================================================
 */

/**
 * Mengambil seluruh data ringkasan dashboard sesuai filter dan role pengguna
 * @param {Object} sessionUser
 * @param {Object} filters { tahun_ajaran_id, semester_id, rombel_id }
 * @returns {Object}
 */
function getDashboardSummary(sessionUser, filters = {}) {
  const tahunList = getSheetObjects(SHEETS.TAHUN_AJARAN, true);
  const semesterList = getSheetObjects(SHEETS.SEMESTER, true);
  const rombelList = getSheetObjects(SHEETS.ROMBEL, true);
  const kelasList = getSheetObjects(SHEETS.KELAS, true);
  const madrasah = getSheetObjects(SHEETS.MADRASAH, true)[0] || {};

  // Tentukan Tahun Ajaran & Semester aktif jika filter tidak dikirim
  const activeTA = tahunList.find(t => t.id === filters.tahun_ajaran_id) ||
                   tahunList.find(t => String(t.is_aktif) === 'true' || t.is_aktif === true) ||
                   tahunList[0] || null;

  const activeSem = semesterList.find(s => s.id === filters.semester_id) ||
                    semesterList.find(s => String(s.is_aktif) === 'true' || s.is_aktif === true) ||
                    semesterList[0] || null;

  const filterTAId = activeTA ? activeTA.id : '';
  const filterSemId = activeSem ? activeSem.id : '';
  const filterRombelId = filters.rombel_id || '';

  // Filter rombel berdasarkan tahun ajaran aktif
  const rombelsInTA = rombelList.filter(r => !filterTAId || r.tahun_ajaran_id === filterTAId);

  // Jika role adalah WALI_SANTRI, kembalikan dashboard khusus santri terkait
  if (sessionUser.role_code === 'WALI_SANTRI') {
    return buildWaliSantriDashboard_(sessionUser, activeTA, activeSem, madrasah, rombelsInTA);
  }

  // Ambil master data
  const siswaAll = getSheetObjects(SHEETS.SISWA, false);
  const guruAll = getSheetObjects(SHEETS.GURU, true);
  const anggotaAll = getSheetObjects(SHEETS.ANGGOTA_KELAS, false);
  const absensiAll = getSheetObjects(SHEETS.ABSENSI, false);
  const nilaiAll = getSheetObjects(SHEETS.NILAI, false);
  const raporAll = getSheetObjects(SHEETS.RAPOR, false);
  const tagihanAll = getSheetObjects(SHEETS.TAGIHAN, false);
  const pembayaranAll = getSheetObjects(SHEETS.PEMBAYARAN, false);
  const pengumumanAll = getSheetObjects(SHEETS.PENGUMUMAN, true);
  const auditAll = getSheetObjects(SHEETS.AUDIT_LOG, false);

  // Filter siswa aktif (jika filterRombelId dipilih, batasi pada anggota rombel tsb)
  let activeSiswa = siswaAll.filter(s => s.status_siswa === 'AKTIF');
  if (filterRombelId) {
    const memberIds = new Set(
      anggotaAll
        .filter(a => a.rombel_id === filterRombelId && a.status_anggota === 'AKTIF')
        .map(a => a.siswa_id)
    );
    activeSiswa = activeSiswa.filter(s => memberIds.has(s.id));
  }

  const totalSiswa = activeSiswa.length;
  const totalLaki = activeSiswa.filter(s => s.jenis_kelamin === 'L').length;
  const totalPerempuan = activeSiswa.filter(s => s.jenis_kelamin === 'P').length;
  const totalGuru = guruAll.filter(g => g.status_guru === 'AKTIF').length;
  const totalKelas = rombelsInTA.length;

  // Distribusi siswa per rombel
  const siswaPerKelas = rombelsInTA.map(r => {
    const kls = kelasList.find(k => k.id === r.kelas_id) || {};
    const count = anggotaAll.filter(a => a.rombel_id === r.id && a.status_anggota === 'AKTIF').length;
    return {
      rombel_id: r.id,
      nama_rombel: r.nama_rombel,
      tingkat: kls.nama_tingkat || '',
      jumlah_siswa: count,
      kapasitas: Number(r.kapasitas || 30)
    };
  });

  // Statistik Kehadiran Semester Aktif
  let filteredAbsensi = absensiAll.filter(a => (!filterSemId || a.semester_id === filterSemId) && a.tipe_absensi === 'HARIAN');
  if (filterRombelId) {
    filteredAbsensi = filteredAbsensi.filter(a => a.rombel_id === filterRombelId);
  }
  const absCount = { H: 0, S: 0, I: 0, A: 0 };
  filteredAbsensi.forEach(a => {
    if (absCount[a.status] !== undefined) absCount[a.status]++;
  });
  const totalAbsRecords = absCount.H + absCount.S + absCount.I + absCount.A;
  const persentaseHadir = totalAbsRecords > 0 ? Math.round((absCount.H / totalAbsRecords) * 100) : 100;

  // Rekap Nilai Semester Aktif
  let filteredNilai = nilaiAll.filter(n => !filterSemId || n.semester_id === filterSemId);
  if (filterRombelId) {
    filteredNilai = filteredNilai.filter(n => n.rombel_id === filterRombelId);
  }
  const validScores = filteredNilai.map(n => Number(n.nilai_akhir_angka)).filter(v => !isNaN(v) && v > 0);
  const rataRataNilai = validScores.length > 0
    ? (validScores.reduce((acc, v) => acc + v, 0) / validScores.length).toFixed(2)
    : '0.00';

  // Status Pengisian & Pengesahan Rapor
  let filteredRapor = raporAll.filter(r => !filterSemId || r.semester_id === filterSemId);
  if (filterRombelId) {
    filteredRapor = filteredRapor.filter(r => r.rombel_id === filterRombelId);
  }
  const statusRapor = {
    draft: filteredRapor.filter(r => r.status_rapor === 'DRAFT').length,
    terverifikasi: filteredRapor.filter(r => r.status_rapor === 'TERVERIFIKASI').length,
    disahkan: filteredRapor.filter(r => r.status_rapor === 'DISAHKAN').length,
    belum_digenerate: Math.max(0, totalSiswa - filteredRapor.length)
  };

  // Statistik Keuangan (Hanya dikirim jika role memiliki akses keuangan atau pimpinan)
  let keuanganStats = null;
  const canViewFinance = sessionUser.permissions.includes('*') ||
                         sessionUser.permissions.includes('keuangan.read') ||
                         sessionUser.permissions.includes('keuangan.write');
  if (canViewFinance) {
    const tagihanTA = tagihanAll.filter(t => !filterTAId || t.tahun_ajaran_id === filterTAId);
    const totalTagihan = tagihanTA.reduce((sum, t) => sum + Number(t.nominal_tagihan || 0), 0);
    const totalTerbayar = tagihanTA.reduce((sum, t) => sum + Number(t.total_terbayar || 0), 0);
    const totalTunggakan = tagihanTA.reduce((sum, t) => sum + Number(t.sisa_tagihan || 0), 0);
    const transaksiBulanIni = pembayaranAll.filter(p => p.status_transaksi === 'VALID').length;

    keuanganStats = {
      total_tagihan: totalTagihan,
      total_terbayar: totalTerbayar,
      total_tunggakan: totalTunggakan,
      jumlah_transaksi: transaksiBulanIni
    };
  }

  // Pengumuman relevan untuk role pengguna
  const pengumuman = pengumumanAll
    .filter(p => p.target_role === 'ALL' || String(p.target_role).includes(sessionUser.role_code))
    .slice(-5)
    .reverse();

  // Aktivitas terbaru (dari AUDIT_LOG)
  const recentActivities = auditAll
    .slice(-8)
    .reverse()
    .map(a => ({
      timestamp: a.timestamp,
      username: a.username,
      role_code: a.role_code,
      action: a.action,
      module: a.module
    }));

  return {
    role: sessionUser.role_code,
    madrasah: madrasah,
    filters: {
      tahun_ajaran_list: tahunList,
      semester_list: semesterList,
      rombel_list: rombelsInTA,
      selected_ta: filterTAId,
      selected_semester: filterSemId,
      selected_rombel: filterRombelId
    },
    kpi: {
      total_siswa: totalSiswa,
      total_laki: totalLaki,
      total_perempuan: totalPerempuan,
      total_guru: totalGuru,
      total_kelas: totalKelas,
      persentase_hadir: persentaseHadir,
      rata_rata_nilai: rataRataNilai
    },
    charts: {
      siswa_per_kelas: siswaPerKelas,
      absensi_breakdown: absCount,
      status_rapor: statusRapor
    },
    keuangan: keuanganStats,
    pengumuman: pengumuman,
    activities: recentActivities
  };
}

/**
 * Dashboard khusus untuk role WALI_SANTRI (hanya menampilkan data anak terkait)
 */
function buildWaliSantriDashboard_(sessionUser, activeTA, activeSem, madrasah, rombelsInTA) {
  const siswaId = sessionUser.ref_id;
  const siswaAll = getSheetObjects(SHEETS.SISWA, false);
  const anak = siswaAll.find(s => s.id === siswaId) || null;

  if (!anak) {
    return {
      role: 'WALI_SANTRI',
      madrasah: madrasah,
      anak: null,
      message: 'Data santri belum ditautkan ke akun Anda. Hubungi Operator Madrasah.'
    };
  }

  const rombel = rombelsInTA.find(r => r.id === anak.kelas_aktif_id) || {};
  const absensi = getSheetObjects(SHEETS.ABSENSI, false)
    .filter(a => a.siswa_id === anak.id && (!activeSem || a.semester_id === activeSem.id) && a.tipe_absensi === 'HARIAN');
  const rapor = getSheetObjects(SHEETS.RAPOR, false)
    .find(r => r.siswa_id === anak.id && (!activeSem || r.semester_id === activeSem.id)) || null;
  const tagihan = getSheetObjects(SHEETS.TAGIHAN, false)
    .filter(t => t.siswa_id === anak.id);
  const catatan = getSheetObjects(SHEETS.CATATAN_SISWA, false)
    .filter(c => c.siswa_id === anak.id)
    .slice(-3)
    .reverse();

  const totalTunggakan = tagihan.reduce((sum, t) => sum + Number(t.sisa_tagihan || 0), 0);

  return {
    role: 'WALI_SANTRI',
    madrasah: madrasah,
    active_ta: activeTA,
    active_semester: activeSem,
    anak: {
      id: anak.id,
      nis: anak.nis,
      nama_lengkap: anak.nama_lengkap,
      jenis_kelamin: anak.jenis_kelamin,
      nama_rombel: rombel.nama_rombel || '-',
      status_siswa: anak.status_siswa
    },
    absensi: {
      hadir: absensi.filter(a => a.status === 'H').length,
      sakit: absensi.filter(a => a.status === 'S').length,
      izin: absensi.filter(a => a.status === 'I').length,
      alpha: absensi.filter(a => a.status === 'A').length
    },
    rapor: rapor ? {
      id: rapor.id,
      status_rapor: rapor.status_rapor,
      rata_rata: rapor.rata_rata_siswa,
      ranking: rapor.ranking_kelas,
      total_siswa: rapor.total_siswa_kelas
    } : null,
    keuangan: {
      total_tunggakan: totalTunggakan,
      daftar_tagihan: tagihan
    },
    catatan_perkembangan: catatan
  };
}