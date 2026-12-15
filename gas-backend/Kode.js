/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: Code.gs
 * Deskripsi: Entry Point Web App (doGet/doPost), HTML Partial Loader, & API Router
 * ============================================================================
 */

/**
 * Menyajikan halaman utama SPA (Single Page Application)
 * @param {Object} e Event parameter URL
 * @returns {HtmlOutput}
 */
function doGet(e) {
  const page = e && e.parameter && e.parameter.page ? e.parameter.page : 'Index';

  // Endpoint khusus cetak rapor langsung jika diakses via parameter ?printRapor=...
  if (page === 'printRapor') {
    const template = HtmlService.createTemplateFromFile('Reports');
    template.raporId = e.parameter.id || '';
    return template.evaluate()
      .setTitle('Cetak Rapor MDTA')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  const template = HtmlService.createTemplateFromFile('Index');
  return template.evaluate()
    .setTitle('SIAKAD MDTA — Sistem Informasi Akademik Madrasah Diniyah')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Menyertakan file HTML parsial ke dalam template utama (Styles, Scripts, Views)
 * @param {string} filename Nama file HTML tanpa ekstensi
 * @returns {string} Konten HTML
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Mendukung pemanggilan REST API dari PWA eksternal (GitHub Pages / Cloudflare)
 * @param {Object} e POST event
 * @returns {TextOutput} JSON response
 */
function doPost(e) {
  try {
    const body = e && e.postData && e.postData.contents
      ? JSON.parse(e.postData.contents)
      : {};

    // Semua request API eksternal wajib melewati gateway Cloudflare Pages Function.
    // Secret disimpan pada Script Properties GAS dan Cloudflare Pages Secret.
    const expectedSecret = PropertiesService.getScriptProperties().getProperty('NETLIFY_API_SECRET');
    const receivedSecret = body && body._netlifyProxySecret
      ? String(body._netlifyProxySecret)
      : '';

    if (!expectedSecret) {
      throw new Error('Konfigurasi keamanan belum lengkap: NETLIFY_API_SECRET belum diatur pada Script Properties.');
    }
    if (!receivedSecret || receivedSecret !== expectedSecret) {
      throw new Error('Akses API ditolak. Permintaan harus melalui gateway aplikasi.');
    }

    // Jangan teruskan secret proxy ke router aplikasi.
    delete body._netlifyProxySecret;

    const response = apiDispatch(body);
    return ContentService
      .createTextOutput(JSON.stringify(response))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({
        ok: false,
        error: err.message || 'Terjadi kesalahan server.'
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Router API Pusat yang dipanggil baik oleh google.script.run maupun doPost()
 * @param {Object} request { action, token, payload }
 * @returns {Object} { ok: boolean, data?: any, error?: string }
 */
function apiDispatch(request) {
  try {
    if (!request || !request.action) {
      throw new Error('Action API tidak ditentukan.');
    }

    const action = String(request.action);
    const payload = request.payload || {};
    const token = request.token || '';

    // 1. Endpoint Publik (Tanpa Token Sesi)
    if (action === 'auth.login') {
      return { ok: true, data: loginUser(payload) };
    }
    if (action === 'system.ping') {
      return { ok: true, data: { status: 'ONLINE', app: APP_CONFIG.APP_NAME, version: APP_CONFIG.APP_VERSION } };
    }

    // 2. Autentikasi Token Sesi untuk Semua Endpoint Terproteksi
    const sessionUser = authenticateToken(token);

    switch (action) {
      // --- AUTH & PROFIL ---
      case 'auth.me':
        return { ok: true, data: sessionUser };
      case 'auth.logout':
        return { ok: true, data: logoutUser(sessionUser) };
      case 'auth.changePassword':
        return { ok: true, data: changeOwnPassword(sessionUser, payload) };

      // --- MANAJEMEN PENGGUNA & AUDIT ---
      case 'users.list':
        return { ok: true, data: getAllUsers(sessionUser, payload) };
      case 'users.create':
        return { ok: true, data: createUserAccount(sessionUser, payload) };
      case 'users.update':
        return { ok: true, data: updateUserAccount(sessionUser, payload) };
      case 'users.resetPassword':
        return { ok: true, data: adminResetUserPassword(sessionUser, payload) };
      case 'audit.list':
        return { ok: true, data: getAuditLogs(sessionUser, payload) };

      // --- DASHBOARD ---
      case 'dashboard.summary':
        return { ok: true, data: getDashboardSummary(sessionUser, payload) };

      // --- REFERENSI GURU / ASATIDZ ---
      case 'teachers.list':
        return { ok: true, data: getSheetObjects(SHEETS.GURU, true) };
      case 'teachers.save':
        return { ok: true, data: saveTeacherRecord(sessionUser, payload) };

      // --- MODUL SANTRI & ORANG TUA ---
      case 'students.list':
        return { ok: true, data: getStudentsList(sessionUser, payload) };
      case 'students.save':
        return { ok: true, data: saveStudentRecord(sessionUser, payload) };
      case 'students.import':
        return { ok: true, data: importStudentsBatch(sessionUser, payload) };
      case 'students.biodata':
        return { ok: true, data: getStudentFullBiodata(sessionUser, payload) };

      // --- MODUL KELAS, PERIODE & MATA PELAJARAN ---
      case 'classes.structure.get':
        return { ok: true, data: getAcademicStructureData(sessionUser) };
      case 'classes.ta.create':
        return { ok: true, data: createTahunAjaranWithSemesters(sessionUser, payload) };
      case 'classes.semester.update':
        return { ok: true, data: updateSemesterStatus(sessionUser, payload) };
      case 'classes.rombel.save':
        return { ok: true, data: saveRombelRecord(sessionUser, payload) };
      case 'classes.rombel.assign':
        return { ok: true, data: assignStudentsToRombel(sessionUser, payload) };
      case 'classes.mapel.save':
        return { ok: true, data: saveMapelRecord(sessionUser, payload) };

      // --- MODUL PEMBELAJARAN & JADWAL ---
      case 'academic.mapel.list':
        return { ok: true, data: getSheetObjects(SHEETS.MAPEL, true) };
      case 'academic.jadwal.list':
        return { ok: true, data: getJadwalPelajaran(sessionUser, payload) };
      case 'academic.jadwal.save':
        return { ok: true, data: saveJadwalPelajaran(sessionUser, payload) };
      case 'academic.jadwal.delete':
        return { ok: true, data: deleteJadwalPelajaran(sessionUser, payload) };
      case 'academic.jurnal.list':
        return { ok: true, data: getJurnalMengajar(sessionUser, payload) };
      case 'academic.jurnal.save':
        return { ok: true, data: saveJurnalMengajar(sessionUser, payload) };
      case 'academic.kalender.list':
        return { ok: true, data: getKalenderKegiatan(sessionUser) };
      case 'academic.kalender.save':
        return { ok: true, data: saveKalenderKegiatan(sessionUser, payload) };

      // --- MODUL PRESENSI SANTRI ---
      case 'attendance.daily.get':
        return { ok: true, data: getAbsensiByClassDate(sessionUser, payload) };
      case 'attendance.daily.save':
        return { ok: true, data: saveBulkAbsensi(sessionUser, payload) };
      case 'attendance.rekap.get':
        return { ok: true, data: getRekapAbsensiSemester(sessionUser, payload) };
      case 'attendance.rekap.validate':
        return { ok: true, data: validateAbsensiSemester(sessionUser, payload) };

      // --- MODUL PENILAIAN SKALA 1-10 ---
      case 'grades.sheet.get':
        return { ok: true, data: getGradeSheetByClassMapel(sessionUser, payload) };
      case 'grades.sheet.save':
        return { ok: true, data: saveBulkGrades(sessionUser, payload) };
      case 'grades.ledger.get':
        return { ok: true, data: getClassGradeLedgerAndRanking(sessionUser, payload) };

      // --- PENGATURAN MADRASAH & BACKUP DATABASE ---
      case 'settings.madrasah.get':
        return { ok: true, data: getMadrasahProfile(sessionUser) };
      case 'settings.branding.get':
        return { ok: true, data: getMadrasahBranding(sessionUser) };
      case 'settings.madrasah.update':
        return { ok: true, data: updateMadrasahProfile(sessionUser, payload) };
      case 'settings.backup.run':
        return { ok: true, data: createDatabaseBackup(sessionUser, 'MANUAL') };
      case 'settings.backup.list':
        return { ok: true, data: getBackupLogsList(sessionUser) };
      case 'grades.kepribadian.get':
        return { ok: true, data: getKepribadianByClass(sessionUser, payload) };
      case 'grades.kepribadian.save':
        return { ok: true, data: saveBulkKepribadian(sessionUser, payload) };
      case 'grades.catatan.list':
        return { ok: true, data: getCatatanPerkembanganList(sessionUser, payload) };
      case 'grades.catatan.save':
        return { ok: true, data: saveCatatanPerkembangan(sessionUser, payload) };

      // --- MODUL BUKU RAPORT 6 HALAMAN & GOOGLE DRIVE (FASE 8) ---
      case 'drive.uploadImage':
        return { ok: true, data: uploadBase64ImageToDrive(sessionUser, payload) };
      case 'reports.list':
        return { ok: true, data: getRaporListByClass(sessionUser, payload) };
      case 'reports.compileBatch':
        return { ok: true, data: generateRaporBatchForClass(sessionUser, payload) };
      case 'reports.updateCatatanOrtu':
        return { ok: true, data: updateRaporCatatanOrtu(sessionUser, payload) };
      case 'reports.approve':
        return { ok: true, data: approveAndLockRapor(sessionUser, payload) };
      case 'reports.fullBook':
        return { ok: true, data: getFullRaporBookData(sessionUser, payload) };
      case 'reports.exportPdf':
        return { ok: true, data: archiveAndDownloadRaporPdf(sessionUser, payload) };

      // --- MODUL KEPUTUSAN KENAIKAN KELAS & KELULUSAN (FASE 9) ---
      case 'promotion.criteria.get':
        return { ok: true, data: getPromotionCriteriaConfig(sessionUser) };
      case 'promotion.criteria.save':
        return { ok: true, data: updatePromotionCriteriaConfig(sessionUser, payload) };
      case 'promotion.evaluate':
        return { ok: true, data: getAcademicDecisionEvaluation(sessionUser, payload) };
      case 'promotion.drafts.save':
        return { ok: true, data: saveAcademicDecisionDrafts(sessionUser, payload) };
      case 'promotion.approve':
        return { ok: true, data: approveAcademicDecisionsBatch(sessionUser, payload) };

      // --- MODUL KEUANGAN & INVENTARIS (FASE 10) ---
      case 'finance.tagihan.list':
        return { ok: true, data: getTagihanList(sessionUser, payload) };
      case 'finance.tagihan.create':
        return { ok: true, data: createTagihanBatchOrSingle(sessionUser, payload) };
      case 'finance.payment.create':
        return { ok: true, data: recordPembayaranTagihan(sessionUser, payload) };
      case 'finance.payment.list':
        return { ok: true, data: getPembayaranHistory(sessionUser, payload) };
      case 'finance.inventaris.list':
        return { ok: true, data: getInventarisList(sessionUser) };
      case 'finance.inventaris.save':
        return { ok: true, data: saveInventarisItem(sessionUser, payload) };

      // --- MODUL ASISTEN CERDAS GEMINI AI (FASE 11) ---
      case 'ai.askAssistant':
        return { ok: true, data: askGeminiMadrasahAssistant(sessionUser, payload) };
      case 'ai.analyzeGrades':
        return { ok: true, data: analyzeClassGradesWithAi(sessionUser, payload) };
      case 'ai.draftStudentNote':
        return { ok: true, data: generateStudentNoteDraftWithAi(sessionUser, payload) };
      case 'ai.executiveSummary':
        return { ok: true, data: generateExecutiveSummaryWithAi(sessionUser, payload) };

      default:
        throw new Error(`Endpoint API '${action}' tidak dikenali.`);
    }
  } catch (error) {
    return {
      ok: false,
      error: error.message || 'Terjadi kesalahan pada server.'
    };
  }
}