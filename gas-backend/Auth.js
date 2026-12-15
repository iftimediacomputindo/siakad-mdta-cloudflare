/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: Auth.gs
 * Deskripsi: Keamanan Login, Hashing SHA-256 + Salt, Session Token, & RBAC
 * ============================================================================
 */

/**
 * Menghasilkan hash SHA-256 dari kombinasi salt dan password plaintext
 * @param {string} password
 * @param {string} salt
 * @returns {string} Hexadecimal hash
 */
function hashPassword(password, salt) {
  const rawBytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(salt) + String(password),
    Utilities.Charset.UTF_8
  );
  return rawBytes.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
}

/**
 * Membuat random salt 16 karakter
 * @returns {string}
 */
function generateSalt() {
  return Utilities.getUuid().replace(/-/g, '').substring(0, 16);
}

/**
 * Membuat token sesi acak yang aman
 * @returns {string}
 */
function generateSessionToken() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
}

/**
 * Proses Login Pengguna
 * @param {Object} payload { username, password }
 * @returns {Object} Data sesi dan profil pengguna
 */
function loginUser(payload) {
  validateRequired(payload, ['username', 'password']);

  const username = String(payload.username).trim().toLowerCase();
  const password = String(payload.password);

  // Rate limiting sederhana berbasis CacheService untuk mencegah brute force
  const cache = CacheService.getScriptCache();
  const attemptKey = 'LOGIN_ATTEMPT_' + username;
  const attempts = parseInt(cache.get(attemptKey) || '0', 10);
  if (attempts >= 5) {
    logAudit(null, 'LOGIN_BLOCKED', 'AUTH', username, 'Terlalu banyak percobaan login gagal');
    throw new Error('Akun sementara dibatasi karena 5 kali gagal login. Coba lagi dalam 10 menit.');
  }

  const users = getSheetObjects(SHEETS.USERS, false);
  const user = users.find(u => String(u.username).toLowerCase() === username);

  if (!user) {
    cache.put(attemptKey, String(attempts + 1), 600);
    logAudit(null, 'LOGIN_FAILED', 'AUTH', username, 'Username tidak ditemukan');
    throw new Error('Username atau password salah.');
  }

  if (user.status_akun !== 'AKTIF') {
    logAudit(user, 'LOGIN_REJECTED', 'AUTH', user.id, `Status akun: ${user.status_akun}`);
    throw new Error(`Akun Anda berstatus ${user.status_akun}. Hubungi Operator atau Kepala Madrasah.`);
  }

  const computedHash = hashPassword(password, user.salt);
  if (computedHash !== user.password_hash) {
    cache.put(attemptKey, String(attempts + 1), 600);
    logAudit(user, 'LOGIN_FAILED', 'AUTH', user.id, 'Password salah');
    throw new Error('Username atau password salah.');
  }

  // Reset counter percobaan gagal
  cache.remove(attemptKey);

  // Buat token sesi baru & masa berlaku
  const rawToken = generateSessionToken();
  const tokenHash = hashPassword(rawToken, 'SESSION_PEPPER');
  const expiryDate = new Date(Date.now() + APP_CONFIG.SESSION_HOURS * 3600 * 1000);
  const expiryStr = Utilities.formatDate(expiryDate, APP_CONFIG.TIMEZONE, APP_CONFIG.DATETIME_FORMAT);
  const nowStr = nowDateTime();

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    updateRowObject(SHEETS.USERS, user.id, {
      last_login: nowStr,
      session_token: tokenHash,
      token_expiry: expiryStr
    });
  } finally {
    lock.releaseLock();
  }

  const permissions = getRolePermissions(user.role_code);
  const madrasah = getSheetObjects(SHEETS.MADRASAH, true)[0] || {};

  const safeUser = {
    id: user.id,
    username: user.username,
    nama_lengkap: user.nama_lengkap,
    email: user.email,
    no_hp: user.no_hp,
    role_code: user.role_code,
    ref_id: user.ref_id,
    permissions: permissions
  };

  logAudit(safeUser, 'LOGIN_SUCCESS', 'AUTH', user.id, 'Login berhasil');

  return {
    token: rawToken,
    expiresAt: expiryStr,
    user: safeUser,
    madrasah: {
      nama_madrasah: madrasah.nama_madrasah || 'MDTA',
      nsdt: madrasah.nsdt || '',
      logo_file_id: madrasah.logo_file_id || ''
    }
  };
}

/**
 * Mengambil daftar izin (permissions) dari sheet ROLES berdasarkan role_code
 * @param {string} roleCode
 * @returns {Array<string>}
 */
function getRolePermissions(roleCode) {
  const roles = getSheetObjects(SHEETS.ROLES, true);
  const roleObj = roles.find(r => r.role_code === roleCode);
  if (!roleObj) return [];
  try {
    return JSON.parse(roleObj.permissions);
  } catch (e) {
    return [];
  }
}

/**
 * Memverifikasi token sesi dari setiap request API dan mengembalikan objek user aktif
 * @param {string} token
 * @returns {Object} User aktif beserta daftar permissions
 */
function authenticateToken(token) {
  if (!token || typeof token !== 'string') {
    throw new Error('UNAUTHORIZED: Sesi tidak ditemukan. Silakan login kembali.');
  }

  const tokenHash = hashPassword(token, 'SESSION_PEPPER');
  const users = getSheetObjects(SHEETS.USERS, false);
  const user = users.find(u => u.session_token === tokenHash);

  if (!user) {
    throw new Error('UNAUTHORIZED: Token sesi tidak valid atau sudah logout.');
  }

  if (user.status_akun !== 'AKTIF') {
    throw new Error('UNAUTHORIZED: Akun telah dinonaktifkan.');
  }

  // Cek kedaluwarsa token
  if (user.token_expiry) {
    const expiryTime = new Date(String(user.token_expiry).replace(' ', 'T') + '+07:00').getTime();
    if (!isNaN(expiryTime) && Date.now() > expiryTime) {
      throw new Error('UNAUTHORIZED: Sesi telah berakhir. Silakan login kembali.');
    }
  }

  return {
    id: user.id,
    username: user.username,
    nama_lengkap: user.nama_lengkap,
    role_code: user.role_code,
    ref_id: user.ref_id,
    permissions: getRolePermissions(user.role_code)
  };
}

/**
 * Middleware RBAC: Memastikan user memiliki minimal salah satu permission yang disyaratkan
 * @param {Object} sessionUser
 * @param {Array<string>} requiredPermissions
 */
function requirePermission(sessionUser, requiredPermissions) {
  if (!sessionUser || !Array.isArray(sessionUser.permissions)) {
    throw new Error('FORBIDDEN: Akses ditolak.');
  }
  // Super Admin dengan wildcard '*' memiliki seluruh hak akses
  if (sessionUser.permissions.includes('*')) {
    return true;
  }

  const hasAccess = requiredPermissions.some(perm => sessionUser.permissions.includes(perm));
  if (!hasAccess) {
    logAudit(sessionUser, 'ACCESS_DENIED', 'SECURITY', '', `Mencoba akses izin: ${requiredPermissions.join(',')}`);
    throw new Error('FORBIDDEN: Anda tidak memiliki hak akses untuk melakukan tindakan ini.');
  }
  return true;
}

/**
 * Logout pengguna (menghapus token sesi di database)
 * @param {Object} sessionUser
 */
function logoutUser(sessionUser) {
  if (!sessionUser || !sessionUser.id) return { success: true };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    updateRowObject(SHEETS.USERS, sessionUser.id, {
      session_token: '',
      token_expiry: ''
    });
  } finally {
    lock.releaseLock();
  }

  logAudit(sessionUser, 'LOGOUT', 'AUTH', sessionUser.id, 'Logout berhasil');
  return { success: true, message: 'Berhasil keluar dari sistem.' };
}

/**
 * Ganti password mandiri oleh pengguna yang sedang login
 * @param {Object} sessionUser
 * @param {Object} payload { oldPassword, newPassword }
 */
function changeOwnPassword(sessionUser, payload) {
  validateRequired(payload, ['oldPassword', 'newPassword']);
  validatePasswordStrength(payload.newPassword);

  const users = getSheetObjects(SHEETS.USERS, false);
  const user = users.find(u => u.id === sessionUser.id);
  if (!user) throw new Error('Pengguna tidak ditemukan.');

  const oldHash = hashPassword(payload.oldPassword, user.salt);
  if (oldHash !== user.password_hash) {
    throw new Error('Password lama tidak sesuai.');
  }

  const newSalt = generateSalt();
  const newHash = hashPassword(payload.newPassword, newSalt);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    updateRowObject(SHEETS.USERS, user.id, {
      password_hash: newHash,
      salt: newSalt
    });
  } finally {
    lock.releaseLock();
  }

  logAudit(sessionUser, 'CHANGE_PASSWORD', 'AUTH', user.id, 'Pengguna mengganti password sendiri');
  return { success: true, message: 'Password berhasil diperbarui.' };
}