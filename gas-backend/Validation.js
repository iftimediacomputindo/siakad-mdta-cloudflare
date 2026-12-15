/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: Validation.gs
 * Deskripsi: Validasi Skema Payload Input & Integritas Data Backend
 * ============================================================================
 */

/**
 * Memvalidasi kelengkapan field wajib pada payload
 * @param {Object} payload Data dari client
 * @param {Array<string>} requiredFields Daftar nama field wajib
 */
function validateRequired(payload, requiredFields) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Payload data tidak valid atau kosong.');
  }
  const missing = [];
  requiredFields.forEach(field => {
    const val = payload[field];
    if (val === undefined || val === null || String(val).trim() === '') {
      missing.push(field);
    }
  });
  if (missing.length > 0) {
    throw new Error('Data wajib belum dilengkapi: ' + missing.join(', '));
  }
}

/**
 * Memvalidasi format username (huruf kecil, angka, titik, underscore, min 4 karakter)
 * @param {string} username
 */
function validateUsername(username) {
  const regex = /^[a-z0-9._]{4,30}$/;
  if (!regex.test(String(username))) {
    throw new Error('Username harus 4-30 karakter (huruf kecil, angka, titik, atau underscore tanpa spasi).');
  }
}

/**
 * Memvalidasi kekuatan password baru
 * @param {string} password
 */
function validatePasswordStrength(password) {
  const pwd = String(password || '');
  if (pwd.length < 6) {
    throw new Error('Password minimal harus terdiri dari 6 karakter.');
  }
}

/**
 * Memvalidasi format email jika diisi
 * @param {string} email
 */
function validateEmail(email) {
  if (!email) return true;
  const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!regex.test(String(email).trim())) {
    throw new Error('Format alamat email tidak valid.');
  }
  return true;
}

/**
 * Memvalidasi nilai akademik skala 1 - 10 sesuai pedoman MDTA
 * @param {number} score
 * @param {string} label
 */
function validateGradeScore(score, label = 'Nilai') {
  if (score === '' || score === null || score === undefined) return;
  const num = Number(score);
  if (isNaN(num) || num < 1 || num > 10) {
    throw new Error(`${label} harus berupa angka antara 1 sampai 10.`);
  }
}

/**
 * Memvalidasi nilai kepribadian (B, C, atau K)
 * @param {string} code
 * @param {string} aspectName
 */
function validatePersonalityCode(code, aspectName) {
  const allowed = ['B', 'C', 'K'];
  if (!allowed.includes(String(code).toUpperCase())) {
    throw new Error(`Nilai kepribadian ${aspectName} harus B (Baik), C (Cukup), atau K (Kurang).`);
  }
}

/**
 * Memvalidasi tanggal format YYYY-MM-DD
 * @param {string} dateStr
 * @param {string} fieldName
 */
function validateDateISO(dateStr, fieldName = 'Tanggal') {
  if (!dateStr) return;
  const regex = /^\d{4}-\d{2}-\d{2}$/;
  if (!regex.test(String(dateStr).substring(0, 10))) {
    throw new Error(`Format ${fieldName} tidak valid (harus YYYY-MM-DD).`);
  }
}