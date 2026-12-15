/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: GeminiService.gs
 * Deskripsi: Integrasi Google Gemini API sebagai Asisten Akademik & Administrasi
 *            dengan Perlindungan Privasi (PII Masking) & Rate Limiting
 * ============================================================================
 */

const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash';

/**
 * Mengambil konfigurasi API Key & Model Gemini dari Script Properties
 */
function getGeminiConfig_() {
  const props = PropertiesService.getScriptProperties();
  const apiKey = props.getProperty('GEMINI_API_KEY');
  if (!apiKey || String(apiKey).trim() === '') {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi oleh Administrator pada Script Properties.');
  }
  const model = getConfigValue('GEMINI_MODEL', GEMINI_DEFAULT_MODEL);
  return { apiKey: String(apiKey).trim(), model: String(model).trim() };
}

/**
 * Pembatasan penggunaan (Rate Limit) harian per user agar kuota API terjaga
 */
function enforceGeminiRateLimit_(sessionUser) {
  const cache = CacheService.getScriptCache();
  const todayKey = 'AI_QUOTA_' + sessionUser.id + '_' + todayDate();
  const currentCount = parseInt(cache.get(todayKey) || '0', 10);
  const maxDailyLimit = 40; // Maksimal 40 permintaan AI per user per hari

  if (currentCount >= maxDailyLimit) {
    throw new Error('Batas penggunaan harian Asisten AI (40 permintaan/hari) telah tercapai. Coba lagi besok.');
  }
  cache.put(todayKey, String(currentCount + 1), 21600);
}

/**
 * Pemanggil inti REST API Google Gemini dengan sanitasi & error handling
 * @param {string} systemInstruction
 * @param {string} userPrompt
 * @returns {string} Teks jawaban dari Gemini
 */
function callGeminiRestApi_(systemInstruction, userPrompt) {
  const cfg = getGeminiConfig_();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;

  const requestBody = {
    systemInstruction: {
      parts: [{ text: systemInstruction }]
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }]
      }
    ],
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 1024
    }
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(requestBody),
    muteHttpExceptions: true
  };

  const response = UrlFetchApp.fetch(url, options);
  const statusCode = response.getResponseCode();
  const responseText = response.getContentText();

  if (statusCode !== 200) {
    Logger.log('Gemini API Error (' + statusCode + '): ' + responseText);
    throw new Error(`Layanan Gemini AI sedang sibuk atau kunci API tidak valid (HTTP ${statusCode}).`);
  }

  const parsed = JSON.parse(responseText);
  const candidateText = parsed?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!candidateText) {
    throw new Error('Gemini AI tidak mengembalikan teks respons.');
  }

  return candidateText.trim();
}

/**
 * 1. Asisten Tanya Jawab Umum Operator, Guru, & Kepala Madrasah
 */
function askGeminiMadrasahAssistant(sessionUser, payload) {
  requirePermission(sessionUser, ['ai.all', 'ai.admin', 'ai.kelas', 'ai.jurnal']);
  validateRequired(payload, ['question']);
  enforceGeminiRateLimit_(sessionUser);

  const systemPrompt =
    'Anda adalah Asisten Akademik & Administrasi resmi untuk Madrasah Diniyah Takmiliyah Awaliyah (MDTA). ' +
    'Gunakan bahasa Indonesia yang santun, ringkas, terstruktur, dan sesuai kurikulum Diniyah Takmiliyah Kementerian Agama RI ' +
    '(mata pelajaran Al-Qur\'an, Hadits, Aqidah, Akhlak, Fiqih, Tarikh/SKI, Bahasa Arab, serta skala penilaian rapor 1-10). ' +
    'Jangan pernah mengarang data siswa atau membuat keputusan kelulusan mutlak.';

  const safeQuestion = sanitizeString(payload.question).substring(0, 1000);
  const answer = callGeminiRestApi_(systemPrompt, safeQuestion);

  logAudit(sessionUser, 'AI_ASK_ASSISTANT', 'AI', '', safeQuestion.substring(0, 120));
  return { answer: answer };
}

/**
 * 2. Analisis Tren Nilai Kelas & Identifikasi Santri Perlu Perhatian (Dengan PII Masking)
 */
function analyzeClassGradesWithAi(sessionUser, payload) {
  requirePermission(sessionUser, ['ai.all', 'ai.admin', 'ai.kelas']);
  validateRequired(payload, ['semester_id', 'rombel_id']);
  enforceGeminiRateLimit_(sessionUser);

  const ledger = getClassGradeLedgerAndRanking(sessionUser, payload);
  if (!ledger.students || ledger.students.length === 0) {
    throw new Error('Belum ada data santri pada kelas ini untuk dianalisis.');
  }

  // Anonimisasi nama & NIS sebelum dikirim ke Gemini API
  const aliasToRealName = new Map();
  const anonymizedStudents = ledger.students.map((st, idx) => {
    const alias = `Santri_${String(idx + 1).padStart(2, '0')}`;
    aliasToRealName.set(alias, `${st.nama_lengkap} (NIS: ${st.nis})`);
    return {
      kode: alias,
      jumlah_nilai: st.jumlah_nilai,
      rata_rata: st.rata_rata_siswa,
      poin_nilai_kurang: st.jumlah_nilai_kurang,
      peringkat: st.ranking
    };
  });

  const mapelSummary = ledger.mapels.map(m => ({
    mapel: m.nama_mapel,
    rata_kelas: ledger.class_avg_by_mapel[m.id] || 0
  }));

  const prompt =
    `Analisis data capaian nilai MDTA (skala 1-10, KKM 6) berikut:\n` +
    `Rata-rata per mata pelajaran: ${JSON.stringify(mapelSummary)}\n` +
    `Data santri (dianonimkan): ${JSON.stringify(anonymizedStudents)}\n\n` +
    `Berikan analisis singkat dalam 3 poin:\n` +
    `1. Mata pelajaran yang paling dikuasai dan yang perlu penguatan.\n` +
    `2. Daftar kode santri yang memerlukan perhatian/bimbingan tambahan (jika memiliki poin nilai kurang > 0).\n` +
    `3. Saran tindak lanjut pembelajaran untuk Ustadz/Wali Kelas.`;

  const systemPrompt =
    'Anda adalah konsultan evaluasi pendidikan MDTA. Gunakan kode identitas persis seperti yang diberikan (Santri_01, dst.) tanpa mengubah format kodenya.';

  let aiText = callGeminiRestApi_(systemPrompt, prompt);

  // Pulihkan kembali kode anonim menjadi nama santri asli di sisi server
  aliasToRealName.forEach((realName, alias) => {
    const regex = new RegExp(alias, 'g');
    aiText = aiText.replace(regex, realName);
  });

  logAudit(sessionUser, 'AI_ANALYZE_GRADES', 'AI', payload.rombel_id, { semester_id: payload.semester_id });
  return { analysis: aiText };
}

/**
 * 3. Membantu Membuat Draf Catatan Motivasi/Perkembangan Rapor (Human-in-the-loop)
 */
function generateStudentNoteDraftWithAi(sessionUser, payload) {
  requirePermission(sessionUser, ['ai.all', 'ai.kelas']);
  validateRequired(payload, ['semester_id', 'rombel_id', 'siswa_id']);
  enforceGeminiRateLimit_(sessionUser);

  const ledger = getClassGradeLedgerAndRanking(sessionUser, payload);
  const st = ledger.students.find(s => s.siswa_id === payload.siswa_id);
  const rekapAbs = getRekapAbsensiSemester(sessionUser, payload);
  const abs = rekapAbs.find(a => a.siswa_id === payload.siswa_id) || { sakit: 0, izin: 0, alpha: 0, persentase_hadir: 100 };
  const kepList = getKepribadianByClass(sessionUser, payload);
  const kep = kepList.find(k => k.siswa_id === payload.siswa_id) || { kelakuan: 'B', kerajinan: 'B', kebersihan: 'B' };

  // Kirim hanya metrik akademik tanpa nama/NIS ke Gemini API
  const prompt =
    `Buatkan 1 paragraf singkat (maksimal 2-3 kalimat) draf catatan wali kelas untuk Buku Raport Madrasah Diniyah Takmiliyah Awaliyah.\n` +
    `Data capaian santri:\n` +
    `- Rata-rata nilai: ${st ? st.rata_rata_siswa : '-'} (skala 1-10)\n` +
    `- Peringkat kelas: ${st ? st.ranking : '-'} dari ${ledger.total_siswa} santri\n` +
    `- Poin nilai kurang (<6): ${st ? st.jumlah_nilai_kurang : 0}\n` +
    `- Kehadiran: ${abs.persentase_hadir}% (Sakit: ${abs.sakit}, Izin: ${abs.izin}, Tanpa Keterangan: ${abs.alpha})\n` +
    `- Kepribadian (B=Baik, C=Cukup, K=Kurang): Kelakuan=${kep.kelakuan}, Kerajinan=${kep.kerajinan}, Kebersihan=${kep.kebersihan}\n` +
    `Gunakan bahasa Indonesia yang santun, memotivasi secara Islami, dan siap ditinjau wali kelas tanpa menyebut nama spesifik.`;

  const draft = callGeminiRestApi_(
    'Anda adalah Wali Kelas MDTA yang bijaksana. Tulis draf catatan rapor langsung tanpa pembuka/penutup percakapan.',
    prompt
  );

  logAudit(sessionUser, 'AI_DRAFT_STUDENT_NOTE', 'AI', payload.siswa_id, 'Draf catatan rapor dibuat');
  return { draft: draft };
}

/**
 * 4. Ringkasan Eksekutif Laporan Kepala Madrasah
 */
function generateExecutiveSummaryWithAi(sessionUser, payload) {
  requirePermission(sessionUser, ['ai.all', 'ai.admin']);
  enforceGeminiRateLimit_(sessionUser);

  const dash = getDashboardSummary(sessionUser, payload || {});
  const prompt =
    `Susun ringkasan eksekutif singkat (maksimal 4 poin) untuk Kepala Madrasah Diniyah Takmiliyah Awaliyah berdasarkan statistik operasional berikut:\n` +
    `- Santri Aktif: ${dash.kpi?.total_siswa || 0} (Laki-laki: ${dash.kpi?.total_laki || 0}, Perempuan: ${dash.kpi?.total_perempuan || 0})\n` +
    `- Jumlah Guru: ${dash.kpi?.total_guru || 0}, Rombel: ${dash.kpi?.total_kelas || 0}\n` +
    `- Persentase Kehadiran: ${dash.kpi?.persentase_hadir || 100}%\n` +
    `- Rata-rata Nilai Akademik: ${dash.kpi?.rata_rata_nilai || 0} (skala 1-10)\n` +
    `- Progres Pengesahan Rapor: Disahkan=${dash.charts?.status_rapor?.disahkan || 0}, Draft=${dash.charts?.status_rapor?.draft || 0}, Belum Diproses=${dash.charts?.status_rapor?.belum_digenerate || 0}\n` +
    `Berikan evaluasi kondisi madrasah dan rekomendasi prioritas tindakan pimpinan.`;

  const summary = callGeminiRestApi_(
    'Anda adalah Staf Ahli Perencanaan Akademik Kementerian Agama untuk MDTA.',
    prompt
  );

  logAudit(sessionUser, 'AI_EXECUTIVE_SUMMARY', 'AI', '', 'Ringkasan laporan kepala madrasah');
  return { summary: summary };
}