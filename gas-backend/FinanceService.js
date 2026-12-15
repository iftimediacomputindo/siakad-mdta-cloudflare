/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: FinanceService.gs
 * Deskripsi: Manajemen Tagihan Syahriah/Infaq, Pembayaran & Cicilan,
 *            Kuitansi Unik, Laporan Tunggakan, & Inventaris Sarpras
 * ============================================================================
 */

/**
 * Mengambil daftar tagihan dengan filter tahun ajaran, rombel, status, pencarian, atau role WALI_SANTRI
 */
function getTagihanList(sessionUser, filters = {}) {
  requirePermission(sessionUser, ['keuangan.write', 'keuangan.read', 'keuangan.report', 'keuangan.read.self']);

  let tagihans = getSheetObjects(SHEETS.TAGIHAN, false);

  // Jika role WALI_SANTRI, wajib batasi hanya pada siswa_id miliknya
  if (sessionUser.role_code === 'WALI_SANTRI') {
    if (!sessionUser.ref_id) return [];
    tagihans = tagihans.filter(t => t.siswa_id === sessionUser.ref_id);
  } else {
    if (filters.tahun_ajaran_id) {
      tagihans = tagihans.filter(t => t.tahun_ajaran_id === filters.tahun_ajaran_id);
    }
    if (filters.status_tagihan) {
      tagihans = tagihans.filter(t => t.status_tagihan === filters.status_tagihan);
    }
  }

  const siswaList = getSheetObjects(SHEETS.SISWA, false);
  const siswaMap = new Map(siswaList.map(s => [s.id, s]));
  const rombelMap = new Map(getSheetObjects(SHEETS.ROMBEL, true).map(r => [r.id, r.nama_rombel]));

  let enriched = tagihans.reverse().map(t => {
    const s = siswaMap.get(t.siswa_id) || {};
    return {
      ...t,
      nis: s.nis || '-',
      nama_siswa: s.nama_lengkap || '-',
      rombel_id: s.kelas_aktif_id || '',
      nama_rombel: rombelMap.get(s.kelas_aktif_id) || '-'
    };
  });

  if (sessionUser.role_code !== 'WALI_SANTRI') {
    if (filters.rombel_id) {
      enriched = enriched.filter(item => item.rombel_id === filters.rombel_id);
    }
    if (filters.search) {
      const q = String(filters.search).toLowerCase();
      enriched = enriched.filter(item =>
        String(item.nama_siswa).toLowerCase().includes(q) ||
        String(item.nis).toLowerCase().includes(q) ||
        String(item.kode_tagihan).toLowerCase().includes(q) ||
        String(item.jenis_pembayaran).toLowerCase().includes(q)
      );
    }
  }

  return enriched;
}

/**
 * Membuat tagihan baru secara individual atau massal satu rombongan belajar
 * @param {Object} sessionUser
 * @param {Object} payload { tahun_ajaran_id, target_mode: 'ROMBEL'|'SISWA', rombel_id, siswa_id, jenis_pembayaran, nominal_tagihan, jatuh_tempo }
 */
function createTagihanBatchOrSingle(sessionUser, payload) {
  requirePermission(sessionUser, ['keuangan.write']);
  validateRequired(payload, ['tahun_ajaran_id', 'target_mode', 'jenis_pembayaran', 'nominal_tagihan']);

  const nominal = Number(payload.nominal_tagihan);
  if (isNaN(nominal) || nominal <= 0) {
    throw new Error('Nominal tagihan harus lebih besar dari Rp 0.');
  }

  let targetSiswaIds = [];
  if (payload.target_mode === 'ROMBEL') {
    validateRequired(payload, ['rombel_id']);
    const anggota = getSheetObjects(SHEETS.ANGGOTA_KELAS, false)
      .filter(a => a.rombel_id === payload.rombel_id && a.status_anggota === 'AKTIF');
    const aktifSet = new Set(
      getSheetObjects(SHEETS.SISWA, false)
        .filter(s => s.status_siswa === 'AKTIF')
        .map(s => s.id)
    );
    targetSiswaIds = anggota.map(a => a.siswa_id).filter(id => aktifSet.has(id));
  } else {
    validateRequired(payload, ['siswa_id']);
    targetSiswaIds = [payload.siswa_id];
  }

  if (targetSiswaIds.length === 0) {
    throw new Error('Tidak ada santri aktif yang ditemukan untuk dibuatkan tagihan.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getMainSpreadsheet();
    const sheet = ss.getSheetByName(SHEETS.TAGIHAN);
    const headers = DATABASE_SCHEMA[SHEETS.TAGIHAN].headers;
    const nowStr = nowDateTime();
    const ymPrefix = Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyyMM');
    const baseSeq = sheet.getLastRow();

    const newRows = targetSiswaIds.map((sId, idx) => {
      const seqNum = String(baseSeq + idx).padStart(4, '0');
      const kodeTagihan = `INV-${ymPrefix}-${seqNum}`;
      return [
        Utilities.getUuid(),
        kodeTagihan,
        payload.tahun_ajaran_id,
        sId,
        sanitizeString(payload.jenis_pembayaran),
        nominal,
        0,
        nominal,
        payload.jatuh_tempo || todayDate(),
        'BELUM_LUNAS',
        nowStr
      ];
    });

    sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, headers.length).setValues(newRows);
    invalidateSheetCache(SHEETS.TAGIHAN);

    logAudit(sessionUser, 'CREATE_TAGIHAN', 'KEUANGAN', payload.jenis_pembayaran, {
      mode: payload.target_mode,
      jumlah_santri: newRows.length,
      nominal_per_santri: nominal
    });

    return {
      success: true,
      message: `${newRows.length} tagihan "${payload.jenis_pembayaran}" berhasil diterbitkan.`
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mencatat transaksi pembayaran / cicilan tagihan & menghasilkan Nomor Kuitansi Unik
 */
function recordPembayaranTagihan(sessionUser, payload) {
  requirePermission(sessionUser, ['keuangan.write']);
  validateRequired(payload, ['tagihan_id', 'jumlah_bayar', 'metode_bayar']);

  const jumlahBayar = Number(payload.jumlah_bayar);
  if (isNaN(jumlahBayar) || jumlahBayar <= 0) {
    throw new Error('Nominal pembayaran harus lebih besar dari Rp 0.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const tagihans = getSheetObjects(SHEETS.TAGIHAN, false);
    const tagihan = tagihans.find(t => t.id === payload.tagihan_id);
    if (!tagihan) throw new Error('Data tagihan tidak ditemukan.');

    const sisaSaatIni = Number(tagihan.sisa_tagihan || 0);
    if (sisaSaatIni <= 0 || tagihan.status_tagihan === 'LUNAS') {
      throw new Error('Tagihan ini sudah berstatus LUNAS.');
    }
    if (jumlahBayar > sisaSaatIni) {
      throw new Error(`Nominal bayar (${jumlahBayar}) melebihi sisa tagihan (${sisaSaatIni}).`);
    }

    const ss = getMainSpreadsheet();
    const paySheet = ss.getSheetByName(SHEETS.PEMBAYARAN);
    const ymdPrefix = Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, 'yyyyMMdd');
    const seqStr = String(paySheet.getLastRow()).padStart(4, '0');
    const noKuitansi = `KWT-${ymdPrefix}-${seqStr}`;
    const nowStr = nowDateTime();

    const newPayment = {
      id: Utilities.getUuid(),
      no_kuitansi: noKuitansi,
      tagihan_id: tagihan.id,
      siswa_id: tagihan.siswa_id,
      tanggal_bayar: nowStr,
      jumlah_bayar: jumlahBayar,
      metode_bayar: String(payload.metode_bayar).toUpperCase(),
      keterangan: sanitizeString(payload.keterangan || ''),
      bendahara_id: sessionUser.id,
      status_transaksi: 'VALID'
    };

    insertRowObject(SHEETS.PEMBAYARAN, newPayment);

    const totalTerbayarBaru = Number(tagihan.total_terbayar || 0) + jumlahBayar;
    const sisaBaru = Math.max(0, Number(tagihan.nominal_tagihan) - totalTerbayarBaru);
    const statusBaru = sisaBaru === 0 ? 'LUNAS' : 'CICILAN';

    updateRowObject(SHEETS.TAGIHAN, tagihan.id, {
      total_terbayar: totalTerbayarBaru,
      sisa_tagihan: sisaBaru,
      status_tagihan: statusBaru
    });

    logAudit(sessionUser, 'CREATE_PEMBAYARAN', 'KEUANGAN', newPayment.id, {
      no_kuitansi: noKuitansi,
      kode_tagihan: tagihan.kode_tagihan,
      jumlah_bayar: jumlahBayar,
      status_tagihan: statusBaru
    });

    return {
      success: true,
      message: `Pembayaran berhasil dicatat. No. Kuitansi: ${noKuitansi}`,
      payment: newPayment
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mengambil riwayat transaksi pembayaran lengkap beserta detail kuitansi
 */
function getPembayaranHistory(sessionUser, filters = {}) {
  requirePermission(sessionUser, ['keuangan.write', 'keuangan.read', 'keuangan.report', 'keuangan.read.self']);

  let payments = getSheetObjects(SHEETS.PEMBAYARAN, false);
  if (sessionUser.role_code === 'WALI_SANTRI') {
    if (!sessionUser.ref_id) return [];
    payments = payments.filter(p => p.siswa_id === sessionUser.ref_id);
  }

  const siswaMap = new Map(getSheetObjects(SHEETS.SISWA, false).map(s => [s.id, s]));
  const tagihanMap = new Map(getSheetObjects(SHEETS.TAGIHAN, false).map(t => [t.id, t]));
  const userMap = new Map(getSheetObjects(SHEETS.USERS, false).map(u => [u.id, u.nama_lengkap]));
  const madrasah = getSheetObjects(SHEETS.MADRASAH, true)[0] || {};

  let list = payments.reverse().map(p => {
    const s = siswaMap.get(p.siswa_id) || {};
    const t = tagihanMap.get(p.tagihan_id) || {};
    return {
      ...p,
      nis: s.nis || '-',
      nama_siswa: s.nama_lengkap || '-',
      kode_tagihan: t.kode_tagihan || '-',
      jenis_pembayaran: t.jenis_pembayaran || '-',
      sisa_tagihan_terkini: Number(t.sisa_tagihan || 0),
      nama_bendahara: userMap.get(p.bendahara_id) || 'Bendahara',
      madrasah: madrasah
    };
  });

  if (filters.metode_bayar) {
    list = list.filter(p => p.metode_bayar === filters.metode_bayar);
  }

  return list;
}

/**
 * Mengambil & Menyimpan Data Inventaris Sarana Prasarana Madrasah
 */
function getInventarisList(sessionUser) {
  requirePermission(sessionUser, ['keuangan.write', 'keuangan.read', 'dashboard.admin', 'dashboard.all']);
  return getSheetObjects(SHEETS.INVENTARIS, false).reverse();
}

function saveInventarisItem(sessionUser, payload) {
  requirePermission(sessionUser, ['keuangan.write', 'siswa.write']);
  validateRequired(payload, ['nama_barang', 'kategori', 'jumlah', 'kondisi']);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = getMainSpreadsheet();
    const sheet = ss.getSheetByName(SHEETS.INVENTARIS);
    const kode = payload.kode_barang
      ? sanitizeString(payload.kode_barang)
      : `INV-SAR-${String(sheet.getLastRow()).padStart(4, '0')}`;

    const item = {
      id: Utilities.getUuid(),
      kode_barang: kode,
      nama_barang: sanitizeString(payload.nama_barang),
      kategori: sanitizeString(payload.kategori),
      jumlah: Math.max(1, parseInt(payload.jumlah, 10)),
      kondisi: String(payload.kondisi).toUpperCase(),
      lokasi: sanitizeString(payload.lokasi || 'Ruang Kelas'),
      tanggal_perolehan: payload.tanggal_perolehan || todayDate(),
      keterangan: sanitizeString(payload.keterangan || '')
    };

    insertRowObject(SHEETS.INVENTARIS, item);
    logAudit(sessionUser, 'CREATE_INVENTARIS', 'INVENTARIS', item.id, item.nama_barang);
    return { success: true, message: 'Aset inventaris madrasah berhasil dicatat.' };
  } finally {
    lock.releaseLock();
  }
}