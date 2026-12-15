/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: Config.gs
 * Deskripsi: Konfigurasi Global, Definisi Skema 30 Sheet, & Auto-Setup Database
 * ============================================================================
 */

const APP_CONFIG = {
  APP_NAME: 'SIAKAD MDTA',
  APP_VERSION: '1.0.0',
  CACHE_TTL_SHORT: 300,     // 5 menit
  CACHE_TTL_LONG: 21600,    // 6 jam
  SESSION_HOURS: 12,        // Masa berlaku token login
  DATE_FORMAT: 'yyyy-MM-dd',
  DATETIME_FORMAT: 'yyyy-MM-dd HH:mm:ss',
  TIMEZONE: 'Asia/Jakarta'
};

/**
 * Daftar Konstanta Nama Sheet (30 Tabel Relasional)
 */
const SHEETS = {
  CONFIG: 'CONFIG',
  MADRASAH: 'MADRASAH',
  ROLES: 'ROLES',
  USERS: 'USERS',
  SISWA: 'SISWA',
  ORANG_TUA: 'ORANG_TUA',
  GURU: 'GURU',
  TAHUN_AJARAN: 'TAHUN_AJARAN',
  SEMESTER: 'SEMESTER',
  KELAS: 'KELAS',
  ROMBEL: 'ROMBEL',
  ANGGOTA_KELAS: 'ANGGOTA_KELAS',
  MAPEL: 'MAPEL',
  JADWAL: 'JADWAL',
  ABSENSI: 'ABSENSI',
  JURNAL: 'JURNAL',
  KOMPONEN_NILAI: 'KOMPONEN_NILAI',
  NILAI: 'NILAI',
  KEPRIBADIAN: 'KEPRIBADIAN',
  CATATAN_SISWA: 'CATATAN_SISWA',
  RAPOR: 'RAPOR',
  RAPOR_DETAIL: 'RAPOR_DETAIL',
  KENAIKAN: 'KENAIKAN',
  KELULUSAN: 'KELULUSAN',
  TAGIHAN: 'TAGIHAN',
  PEMBAYARAN: 'PEMBAYARAN',
  INVENTARIS: 'INVENTARIS',
  PENGUMUMAN: 'PENGUMUMAN',
  AUDIT_LOG: 'AUDIT_LOG',
  BACKUP_LOG: 'BACKUP_LOG'
};

/**
 * Definisi Struktur Header & Aturan Validasi untuk 30 Sheet
 */
const DATABASE_SCHEMA = {
  [SHEETS.CONFIG]: {
    headers: ['key', 'value', 'category', 'description', 'updated_at', 'updated_by'],
    validations: { 3: ['SYSTEM', 'ACADEMIC', 'RAPOR', 'FINANCE', 'AI'] }
  },
  [SHEETS.MADRASAH]: {
    headers: [
      'id', 'nama_madrasah', 'nsdt', 'nama_yayasan', 'alamat', 'desa_kelurahan',
      'kecamatan', 'kabupaten_kota', 'provinsi', 'kode_pos', 'telepon', 'email',
      'logo_file_id', 'logo_kemenag_id', 'kepala_madrasah', 'nip_kepala',
      'ttd_kepala_id', 'kota_titimangsa', 'updated_at'
    ]
  },
  [SHEETS.ROLES]: {
    headers: ['role_code', 'role_name', 'permissions', 'description']
  },
  [SHEETS.USERS]: {
    headers: [
      'id', 'username', 'password_hash', 'salt', 'nama_lengkap', 'email',
      'no_hp', 'role_code', 'ref_id', 'status_akun', 'last_login',
      'session_token', 'token_expiry', 'created_at'
    ],
    validations: { 10: ['AKTIF', 'NONAKTIF', 'TERKUNCI'] }
  },
  [SHEETS.SISWA]: {
    headers: [
      'id', 'nis', 'nisn', 'nama_lengkap', 'jenis_kelamin', 'tempat_lahir',
      'tanggal_lahir', 'alamat', 'foto_file_id', 'tahun_masuk', 'tanggal_diterima',
      'riwayat_pendidikan', 'status_siswa', 'kelas_aktif_id', 'created_at', 'updated_at'
    ],
    validations: {
      5: ['L', 'P'],
      13: ['AKTIF', 'LULUS', 'PINDAH', 'KELUAR']
    }
  },
  [SHEETS.ORANG_TUA]: {
    headers: [
      'id', 'siswa_id', 'nama_ayah', 'pekerjaan_ayah', 'nama_ibu', 'pekerjaan_ibu',
      'alamat_ortu', 'telepon_ortu', 'nama_wali', 'pekerjaan_wali',
      'alamat_wali', 'telepon_wali', 'updated_at'
    ]
  },
  [SHEETS.GURU]: {
    headers: [
      'id', 'nip_internal', 'nama_lengkap', 'jenis_kelamin', 'tempat_lahir',
      'tanggal_lahir', 'pendidikan_terakhir', 'no_hp', 'email', 'alamat',
      'jabatan', 'ttd_file_id', 'status_guru', 'created_at'
    ],
    validations: {
      4: ['L', 'P'],
      13: ['AKTIF', 'NONAKTIF']
    }
  },
  [SHEETS.TAHUN_AJARAN]: {
    headers: ['id', 'nama_tahun', 'tanggal_mulai', 'tanggal_selesai', 'is_aktif']
  },
  [SHEETS.SEMESTER]: {
    headers: [
      'id', 'tahun_ajaran_id', 'kode_semester', 'nama_semester',
      'tanggal_mulai', 'tanggal_selesai', 'is_aktif', 'is_nilai_locked'
    ],
    validations: { 3: ['1', '2'] }
  },
  [SHEETS.KELAS]: {
    headers: ['id', 'tingkat', 'nama_tingkat', 'is_tingkat_akhir']
  },
  [SHEETS.ROMBEL]: {
    headers: [
      'id', 'tahun_ajaran_id', 'kelas_id', 'nama_rombel',
      'wali_kelas_id', 'kapasitas', 'status_rombel'
    ],
    validations: { 7: ['AKTIF', 'ARSIP'] }
  },
  [SHEETS.ANGGOTA_KELAS]: {
    headers: [
      'id', 'rombel_id', 'siswa_id', 'tahun_ajaran_id',
      'tanggal_masuk', 'tanggal_keluar', 'status_anggota'
    ],
    validations: { 7: ['AKTIF', 'PINDAH_ROMBEL', 'NAIK_KELAS', 'LULUS', 'KELUAR'] }
  },
  [SHEETS.MAPEL]: {
    headers: ['id', 'kode_mapel', 'nama_mapel', 'urutan_rapor', 'kkm', 'is_aktif']
  },
  [SHEETS.JADWAL]: {
    headers: [
      'id', 'semester_id', 'rombel_id', 'mapel_id', 'guru_id',
      'hari', 'jam_ke', 'waktu_mulai', 'waktu_selesai'
    ],
    validations: { 6: ['SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU', 'AHAD'] }
  },
  [SHEETS.ABSENSI]: {
    headers: [
      'id', 'semester_id', 'rombel_id', 'siswa_id', 'tanggal', 'tipe_absensi',
      'jadwal_id', 'status', 'keterangan', 'is_validated', 'recorded_by', 'updated_at'
    ],
    validations: {
      6: ['HARIAN', 'MAPEL'],
      8: ['H', 'S', 'I', 'A']
    }
  },
  [SHEETS.JURNAL]: {
    headers: [
      'id', 'jadwal_id', 'semester_id', 'rombel_id', 'mapel_id', 'guru_id',
      'tanggal', 'materi_pokok', 'uraian_kegiatan', 'jumlah_hadir',
      'jumlah_tidak_hadir', 'catatan_kelas', 'created_at'
    ]
  },
  [SHEETS.KOMPONEN_NILAI]: {
    headers: ['id', 'kode_komponen', 'nama_komponen', 'bobot_persen', 'is_aktif']
  },
  [SHEETS.NILAI]: {
    headers: [
      'id', 'semester_id', 'rombel_id', 'siswa_id', 'mapel_id',
      'nilai_tugas', 'nilai_uts', 'nilai_uas', 'nilai_praktik',
      'nilai_akhir_angka', 'nilai_akhir_huruf', 'is_locked', 'updated_by', 'updated_at'
    ]
  },
  [SHEETS.KEPRIBADIAN]: {
    headers: [
      'id', 'semester_id', 'rombel_id', 'siswa_id',
      'kelakuan', 'kerajinan', 'kebersihan', 'updated_by', 'updated_at'
    ],
    validations: {
      5: ['B', 'C', 'K'],
      6: ['B', 'C', 'K'],
      7: ['B', 'C', 'K']
    }
  },
  [SHEETS.CATATAN_SISWA]: {
    headers: [
      'id', 'siswa_id', 'semester_id', 'rombel_id', 'tanggal',
      'kelas_semester_label', 'isi_catatan', 'wali_kelas_id', 'created_at'
    ]
  },
  [SHEETS.RAPOR]: {
    headers: [
      'id', 'semester_id', 'rombel_id', 'siswa_id', 'jumlah_nilai',
      'rata_rata_siswa', 'ranking_kelas', 'total_siswa_kelas', 'jumlah_nilai_kurang',
      'total_sakit', 'total_izin', 'total_alpha', 'catatan_ortu', 'tanggal_rapor',
      'status_rapor', 'disahkan_oleh', 'disahkan_at', 'pdf_file_id', 'riwayat_perubahan'
    ],
    validations: { 15: ['DRAFT', 'TERVERIFIKASI', 'DISAHKAN'] }
  },
  [SHEETS.RAPOR_DETAIL]: {
    headers: [
      'id', 'rapor_id', 'mapel_id', 'urutan',
      'nama_mapel_snapshot', 'nilai_angka', 'nilai_huruf', 'rata_rata_kelas'
    ]
  },
  [SHEETS.KENAIKAN]: {
    headers: [
      'id', 'tahun_ajaran_id', 'siswa_id', 'rombel_asal_id', 'rekomendasi_sistem',
      'keputusan_final', 'tingkat_tujuan', 'catatan_keputusan', 'approved_by', 'approved_at'
    ],
    validations: {
      5: ['NAIK', 'TINGGAL', 'PERTIMBANGAN'],
      6: ['NAIK', 'TINGGAL', 'MENUNGGU_PERSETUJUAN']
    }
  },
  [SHEETS.KELULUSAN]: {
    headers: [
      'id', 'tahun_ajaran_id', 'siswa_id', 'rombel_id', 'nilai_rata_akhir',
      'rekomendasi_sistem', 'keputusan_final', 'nomor_ijazah_mdta',
      'tanggal_kelulusan', 'approved_by', 'approved_at'
    ],
    validations: {
      6: ['LULUS', 'TIDAK_LULUS', 'PERTIMBANGAN'],
      7: ['LULUS', 'TIDAK_LULUS', 'MENUNGGU_PERSETUJUAN']
    }
  },
  [SHEETS.TAGIHAN]: {
    headers: [
      'id', 'kode_tagihan', 'tahun_ajaran_id', 'siswa_id', 'jenis_pembayaran',
      'nominal_tagihan', 'total_terbayar', 'sisa_tagihan', 'jatuh_tempo',
      'status_tagihan', 'created_at'
    ],
    validations: { 10: ['BELUM_LUNAS', 'CICILAN', 'LUNAS', 'DIBEBASKAN'] }
  },
  [SHEETS.PEMBAYARAN]: {
    headers: [
      'id', 'no_kuitansi', 'tagihan_id', 'siswa_id', 'tanggal_bayar',
      'jumlah_bayar', 'metode_bayar', 'keterangan', 'bendahara_id', 'status_transaksi'
    ],
    validations: {
      7: ['TUNAI', 'TRANSFER_BANK', 'QRIS'],
      10: ['VALID', 'DIBATALKAN']
    }
  },
  [SHEETS.INVENTARIS]: {
    headers: [
      'id', 'kode_barang', 'nama_barang', 'kategori', 'jumlah',
      'kondisi', 'lokasi', 'tanggal_perolehan', 'keterangan'
    ],
    validations: { 6: ['BAIK', 'RUSAK_RINGAN', 'RUSAK_BERAT'] }
  },
  [SHEETS.PENGUMUMAN]: {
    headers: [
      'id', 'judul', 'isi', 'kategori', 'tanggal_kegiatan',
      'target_role', 'is_pinned', 'created_by', 'created_at'
    ],
    validations: { 4: ['UMUM', 'AKADEMIK', 'KEUANGAN', 'KEGIATAN'] }
  },
  [SHEETS.AUDIT_LOG]: {
    headers: [
      'id', 'timestamp', 'user_id', 'username', 'role_code',
      'action', 'module', 'record_id', 'details'
    ]
  },
  [SHEETS.BACKUP_LOG]: {
    headers: [
      'id', 'timestamp', 'file_name', 'drive_file_id', 'file_size_kb',
      'trigger_type', 'triggered_by', 'status'
    ],
    validations: {
      6: ['MANUAL', 'AUTO_SCHEDULE'],
      8: ['SUCCESS', 'FAILED']
    }
  }
};

/**
 * Mengambil koneksi ke Spreadsheet Utama.
 * Mendukung bound script maupun standalone script via ScriptProperties 'SPREADSHEET_ID'.
 */
function getMainSpreadsheet() {
  const props = PropertiesService.getScriptProperties();
  const ssId = props.getProperty('SPREADSHEET_ID');
  if (ssId) {
    return SpreadsheetApp.openById(ssId);
  }
  const activeSs = SpreadsheetApp.getActiveSpreadsheet();
  if (activeSs) {
    props.setProperty('SPREADSHEET_ID', activeSs.getId());
    return activeSs;
  }
  throw new Error('SPREADSHEET_ID belum dikonfigurasi pada Script Properties.');
}

/**
 * Fungsi Inisialisasi Database Idempoten.
 * Membuat seluruh 30 sheet, header, formatting, validasi data, dan seed data awal
 * TANPA menghapus data yang sudah ada.
 */
function setupDatabase() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const ss = getMainSpreadsheet();
    const nowStr = Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, APP_CONFIG.DATETIME_FORMAT);
    let createdCount = 0;

    // 1. Iterasi seluruh definisi skema dan buat sheet jika belum ada
    Object.keys(DATABASE_SCHEMA).forEach(sheetName => {
      const schema = DATABASE_SCHEMA[sheetName];
      let sheet = ss.getSheetByName(sheetName);

      if (!sheet) {
        sheet = ss.insertSheet(sheetName);
        createdCount++;
      }

      // Cek apakah baris header (row 1) sudah terisi
      const lastCol = schema.headers.length;
      const currentHeaderRange = sheet.getRange(1, 1, 1, lastCol);
      const currentHeaders = currentHeaderRange.getValues()[0];

      if (currentHeaders[0] === '') {
        currentHeaderRange.setValues([schema.headers]);
        currentHeaderRange
          .setBackground('#064E3B') // Hijau Tua Identitas MDTA
          .setFontColor('#FFFFFF')
          .setFontWeight('bold')
          .setHorizontalAlignment('center');
        sheet.setFrozenRows(1);
      }

      // Terapkan aturan Data Validation pada baris 2 s.d. 1000 jika didefinisikan
      if (schema.validations) {
        Object.keys(schema.validations).forEach(colIndexStr => {
          const colIndex = parseInt(colIndexStr, 10);
          const allowedValues = schema.validations[colIndexStr];
          const rule = SpreadsheetApp.newDataValidation()
            .requireValueInList(allowedValues, true)
            .setAllowInvalid(false)
            .build();
          sheet.getRange(2, colIndex, 999, 1).setDataValidation(rule);
        });
      }
    });

    // Hapus 'Sheet1' bawaan jika masih ada dan sheet lain sudah terbentuk
    const defaultSheet = ss.getSheetByName('Sheet1');
    if (defaultSheet && ss.getSheets().length > 1) {
      ss.deleteSheet(defaultSheet);
    }

    // 2. Seed Data Awal (Hanya jika tabel masih kosong)
    seedInitialRoles_(ss);
    seedInitialConfig_(ss, nowStr);
    seedInitialMadrasah_(ss, nowStr);
    seedInitialMapel_(ss);
    seedInitialKelas_(ss);
    seedInitialKomponenNilai_(ss);
    const adminInfo = seedInitialSuperAdmin_(ss, nowStr);

    return {
      success: true,
      message: `Setup database selesai. ${createdCount} sheet baru dibuat.`,
      initialAdmin: adminInfo
    };
  } catch (error) {
    throw new Error('Gagal menjalankan setupDatabase: ' + error.message);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Seed 7 Role Standar MDTA
 */
function seedInitialRoles_(ss) {
  const sheet = ss.getSheetByName(SHEETS.ROLES);
  if (sheet.getLastRow() > 1) return;

  const roles = [
    ['SUPER_ADMIN', 'Super Administrator', '["*"]', 'Akses penuh seluruh sistem, konfigurasi, backup, dan audit'],
    ['KEPALA_MADRASAH', 'Kepala Madrasah', '["dashboard.all","siswa.read","guru.read","nilai.read","rapor.approve","kenaikan.approve","kelulusan.approve","keuangan.read","ai.all","audit.read"]', 'Monitoring madrasah, pengesahan rapor, kenaikan kelas, dan kelulusan'],
    ['OPERATOR', 'Operator Madrasah', '["dashboard.admin","siswa.write","guru.write","kelas.write","jadwal.write","rapor.print","ai.admin"]', 'Pengelolaan master data siswa, guru, rombel, jadwal, dan cetak'],
    ['WALI_KELAS', 'Wali Kelas', '["dashboard.kelas","siswa.read.kelas","absensi.write.kelas","nilai.write.kelas","kepribadian.write.kelas","catatan.write.kelas","rapor.draft","ai.kelas"]', 'Pengelolaan presensi, nilai, kepribadian, catatan perkembangan, dan draf rapor kelas binaan'],
    ['GURU', 'Guru Mata Pelajaran', '["dashboard.guru","jadwal.read","jurnal.write","absensi.write.mapel","nilai.write.mapel","ai.jurnal"]', 'Pengisian jurnal mengajar, absensi mata pelajaran, dan input nilai mapel ampuan'],
    ['BENDAHARA', 'Bendahara Madrasah', '["dashboard.keuangan","siswa.read","keuangan.write","keuangan.report"]', 'Pengelolaan tagihan syahriah/infaq, pembayaran, kuitansi, dan laporan keuangan'],
    ['WALI_SANTRI', 'Wali Santri / Orang Tua', '["dashboard.santri","siswa.read.self","absensi.read.self","rapor.download.self","keuangan.read.self"]', 'Melihat perkembangan belajar, kehadiran, tagihan, dan mengunduh rapor anak']
  ];

  sheet.getRange(2, 1, roles.length, 4).setValues(roles);
}

/**
 * Seed Konfigurasi Sistem & Pedoman Penilaian Rapor Halaman 3
 */
function seedInitialConfig_(ss, nowStr) {
  const sheet = ss.getSheetByName(SHEETS.CONFIG);
  if (sheet.getLastRow() > 1) return;

  const configs = [
    [
      'GRADE_TEXT_MAP',
      JSON.stringify({
        '10': 'Teruji',
        '9': 'Baik Sekali',
        '8': 'Baik',
        '7': 'Lebih dari cukup',
        '6': 'Cukup',
        '5': 'Hampir Cukup',
        '4': 'Kurang',
        '3': 'Kurang Sekali',
        '2': 'Buruk',
        '1': 'Buruk Sekali'
      }),
      'RAPOR',
      'Pedoman arti angka nilai 1-10 sesuai Halaman 3 Rapor MDTA',
      nowStr,
      'SYSTEM'
    ],
    [
      'DEFICIT_POINT_MAP',
      JSON.stringify({
        '5': 1,
        '4': 2,
        '3': 3,
        '2': 4,
        '1': 5
      }),
      'RAPOR',
      'Konversi angka nilai kurang (< 6) sesuai Halaman 3 Rapor MDTA',
      nowStr,
      'SYSTEM'
    ],
    [
      'PROMOTION_CRITERIA',
      JSON.stringify({
        max_nilai_kurang: 3,
        min_kehadiran_persen: 75,
        min_kepribadian: 'C'
      }),
      'ACADEMIC',
      'Kriteria rekomendasi otomatis kenaikan kelas & kelulusan',
      nowStr,
      'SYSTEM'
    ],
    [
      'RANKING_MODE',
      'ROMBEL',
      'ACADEMIC',
      'Mode perhitungan peringkat: ROMBEL atau PARALEL',
      nowStr,
      'SYSTEM'
    ],
    [
      'ALLOW_WALI_DOWNLOAD_UNPAID',
      'FALSE',
      'FINANCE',
      'Izinkan wali santri mengunduh PDF rapor jika masih memiliki tunggakan',
      nowStr,
      'SYSTEM'
    ],
    [
      'GEMINI_MODEL',
      'gemini-2.5-flash',
      'AI',
      'Model Google Gemini yang digunakan untuk asisten akademik',
      nowStr,
      'SYSTEM'
    ]
  ];

  sheet.getRange(2, 1, configs.length, 6).setValues(configs);
}

/**
 * Seed Profil Default Madrasah
 */
function seedInitialMadrasah_(ss, nowStr) {
  const sheet = ss.getSheetByName(SHEETS.MADRASAH);
  if (sheet.getLastRow() > 1) return;

  const row = [[
    Utilities.getUuid(),
    'MDTA AL-HIKMAH',
    '311233270001',
    'Yayasan Pendidikan Islam Al-Hikmah',
    'Jl. Raya Pendidikan No. 1',
    'Kelurahan Contoh',
    'Kecamatan Contoh',
    'Kabupaten Contoh',
    'Jawa Tengah',
    '52300',
    '081234567890',
    'info@mdta-alhikmah.sch.id',
    '',
    '',
    'Ustadz H. Ahmad Fauzi, S.Pd.I',
    '-',
    '',
    'Pemalang',
    nowStr
  ]];

  sheet.getRange(2, 1, 1, row[0].length).setValues(row);
}

/**
 * Seed 7 Mata Pelajaran Inti MDTA + 3 Slot Muatan Lokal (Total 10 Baris Rapor)
 */
function seedInitialMapel_(ss) {
  const sheet = ss.getSheetByName(SHEETS.MAPEL);
  if (sheet.getLastRow() > 1) return;

  const mapels = [
    [Utilities.getUuid(), 'QUR', "Al-Qur'an", 1, 6.0, true],
    [Utilities.getUuid(), 'HAD', 'Hadits', 2, 6.0, true],
    [Utilities.getUuid(), 'AQI', 'Aqidah', 3, 6.0, true],
    [Utilities.getUuid(), 'AKH', 'Akhlak', 4, 6.0, true],
    [Utilities.getUuid(), 'FIQ', 'Fiqih', 5, 6.0, true],
    [Utilities.getUuid(), 'SKI', 'Tarikh / SKI', 6, 6.0, true],
    [Utilities.getUuid(), 'ARB', 'Bahasa Arab', 7, 6.0, true],
    [Utilities.getUuid(), 'PRK', 'Praktik Ibadah', 8, 6.0, true],
    [Utilities.getUuid(), 'KHT', 'Khat / Imla', 9, 6.0, false],
    [Utilities.getUuid(), 'MUL', 'Muatan Lokal', 10, 6.0, false]
  ];

  sheet.getRange(2, 1, mapels.length, 6).setValues(mapels);
}

/**
 * Seed 4 Tingkat Kelas Standar MDTA (Kelas I s.d. IV)
 */
function seedInitialKelas_(ss) {
  const sheet = ss.getSheetByName(SHEETS.KELAS);
  if (sheet.getLastRow() > 1) return;

  const kelasList = [
    [Utilities.getUuid(), 1, 'Kelas I (Satu)', false],
    [Utilities.getUuid(), 2, 'Kelas II (Dua)', false],
    [Utilities.getUuid(), 3, 'Kelas III (Tiga)', false],
    [Utilities.getUuid(), 4, 'Kelas IV (Empat)', true]
  ];

  sheet.getRange(2, 1, kelasList.length, 4).setValues(kelasList);
}

/**
 * Seed Komponen Penilaian Standar
 */
function seedInitialKomponenNilai_(ss) {
  const sheet = ss.getSheetByName(SHEETS.KOMPONEN_NILAI);
  if (sheet.getLastRow() > 1) return;

  const komponen = [
    [Utilities.getUuid(), 'TUGAS', 'Tugas & Hafalan Harian', 25, true],
    [Utilities.getUuid(), 'UTS', 'Ujian Tengah Semester', 25, true],
    [Utilities.getUuid(), 'UAS', 'Ujian Akhir Semester', 35, true],
    [Utilities.getUuid(), 'PRAKTIK', 'Ujian Praktik / Lisan', 15, true]
  ];

  sheet.getRange(2, 1, komponen.length, 5).setValues(komponen);
}

/**
 * Seed Akun Super Admin Awal dengan Password Acak Kuat (Tidak Hardcoded Statis)
 */
function seedInitialSuperAdmin_(ss, nowStr) {
  const sheet = ss.getSheetByName(SHEETS.USERS);
  if (sheet.getLastRow() > 1) {
    return { status: 'Akun pengguna sudah ada, tidak membuat ulang Super Admin.' };
  }

  const salt = Utilities.getUuid().replace(/-/g, '').substring(0, 16);
  const tempPassword = 'Mdta@' + Math.floor(100000 + Math.random() * 900000);
  const rawBytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + tempPassword);
  const passwordHash = rawBytes.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');

  const adminRow = [[
    Utilities.getUuid(),
    'superadmin',
    passwordHash,
    salt,
    'Administrator Utama MDTA',
    'admin@mdta.sch.id',
    '080000000000',
    'SUPER_ADMIN',
    '',
    'AKTIF',
    '',
    '',
    '',
    nowStr
  ]];

  sheet.getRange(2, 1, 1, adminRow[0].length).setValues(adminRow);

  // Simpan juga ke Logger & ScriptProperties sementara untuk ditampilkan saat instalasi pertama
  PropertiesService.getScriptProperties().setProperty('INITIAL_ADMIN_PASS', tempPassword);
  Logger.log('AKUN SUPER ADMIN DIBUAT -> Username: superadmin | Password Sementara: ' + tempPassword);

  return {
    username: 'superadmin',
    temporaryPassword: tempPassword,
    note: 'Harap segera ganti password setelah login pertama!'
  };
}