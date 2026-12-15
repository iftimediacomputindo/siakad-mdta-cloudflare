/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: UserService.gs
 * Deskripsi: CRUD Akun Pengguna, Reset Password Admin, & Aktivasi Akun
 * ============================================================================
 */

/**
 * Mengambil daftar seluruh pengguna (tanpa mengekspos password_hash, salt, dan session_token)
 * @param {Object} sessionUser
 * @param {Object} params { role, status, search }
 * @returns {Array<Object>}
 */
function getAllUsers(sessionUser, params = {}) {
  requirePermission(sessionUser, ['user.read', 'dashboard.admin']);

  let users = getSheetObjects(SHEETS.USERS, false);

  if (params.role) {
    users = users.filter(u => u.role_code === params.role);
  }
  if (params.status) {
    users = users.filter(u => u.status_akun === params.status);
  }
  if (params.search) {
    const q = String(params.search).toLowerCase();
    users = users.filter(u =>
      String(u.username).toLowerCase().includes(q) ||
      String(u.nama_lengkap).toLowerCase().includes(q) ||
      String(u.email).toLowerCase().includes(q)
    );
  }

  // Sanitasi field sensitif sebelum dikirim ke frontend
  return users.map(u => ({
    id: u.id,
    username: u.username,
    nama_lengkap: u.nama_lengkap,
    email: u.email,
    no_hp: u.no_hp,
    role_code: u.role_code,
    ref_id: u.ref_id,
    status_akun: u.status_akun,
    last_login: u.last_login,
    created_at: u.created_at
  }));
}

/**
 * Membuat akun pengguna baru (Khusus Super Admin / Operator dengan pembatasan)
 * @param {Object} sessionUser
 * @param {Object} payload
 * @returns {Object}
 */
function createUserAccount(sessionUser, payload) {
  requirePermission(sessionUser, ['user.write']);
  validateRequired(payload, ['username', 'nama_lengkap', 'role_code']);

  const username = String(payload.username).trim().toLowerCase();
  validateUsername(username);
  if (payload.email) validateEmail(payload.email);

  // Operator tidak boleh membuat akun SUPER_ADMIN atau KEPALA_MADRASAH
  if (sessionUser.role_code === 'OPERATOR' &&
      ['SUPER_ADMIN', 'KEPALA_MADRASAH'].includes(payload.role_code)) {
    throw new Error('Operator tidak diizinkan membuat akun dengan role Super Admin atau Kepala Madrasah.');
  }

  const users = getSheetObjects(SHEETS.USERS, false);
  if (users.some(u => String(u.username).toLowerCase() === username)) {
    throw new Error(`Username '${username}' sudah digunakan oleh pengguna lain.`);
  }

  // Gunakan password yang diinput atau generate password acak unik
  const initialPassword = payload.password && String(payload.password).trim() !== ''
    ? String(payload.password)
    : 'Mdta#' + Math.floor(100000 + Math.random() * 900000);

  validatePasswordStrength(initialPassword);

  const salt = generateSalt();
  const passwordHash = hashPassword(initialPassword, salt);

  const newUser = {
    id: Utilities.getUuid(),
    username: username,
    password_hash: passwordHash,
    salt: salt,
    nama_lengkap: sanitizeString(payload.nama_lengkap),
    email: sanitizeString(payload.email || ''),
    no_hp: sanitizeString(payload.no_hp || ''),
    role_code: payload.role_code,
    ref_id: sanitizeString(payload.ref_id || ''),
    status_akun: 'AKTIF',
    last_login: '',
    session_token: '',
    token_expiry: '',
    created_at: nowDateTime()
  };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    insertRowObject(SHEETS.USERS, newUser);
  } finally {
    lock.releaseLock();
  }

  logAudit(sessionUser, 'CREATE_USER', 'USER', newUser.id, {
    username: newUser.username,
    role: newUser.role_code
  });

  return {
    success: true,
    user: {
      id: newUser.id,
      username: newUser.username,
      nama_lengkap: newUser.nama_lengkap,
      role_code: newUser.role_code,
      status_akun: newUser.status_akun
    },
    generatedPassword: initialPassword
  };
}

/**
 * Memperbarui data pengguna atau status akun (AKTIF / NONAKTIF / TERKUNCI)
 * @param {Object} sessionUser
 * @param {Object} payload
 */
function updateUserAccount(sessionUser, payload) {
  requirePermission(sessionUser, ['user.write']);
  validateRequired(payload, ['id']);

  const users = getSheetObjects(SHEETS.USERS, false);
  const target = users.find(u => u.id === payload.id);
  if (!target) throw new Error('Akun pengguna tidak ditemukan.');

  if (sessionUser.role_code === 'OPERATOR' &&
      ['SUPER_ADMIN', 'KEPALA_MADRASAH'].includes(target.role_code)) {
    throw new Error('Operator tidak berwenang mengubah akun Super Admin atau Kepala Madrasah.');
  }

  // Cegah menonaktifkan diri sendiri
  if (target.id === sessionUser.id && payload.status_akun && payload.status_akun !== 'AKTIF') {
    throw new Error('Anda tidak dapat menonaktifkan akun Anda sendiri.');
  }

  const updates = {};
  if (payload.nama_lengkap) updates.nama_lengkap = sanitizeString(payload.nama_lengkap);
  if (payload.email !== undefined) {
    validateEmail(payload.email);
    updates.email = sanitizeString(payload.email);
  }
  if (payload.no_hp !== undefined) updates.no_hp = sanitizeString(payload.no_hp);
  if (payload.role_code) updates.role_code = payload.role_code;
  if (payload.ref_id !== undefined) updates.ref_id = sanitizeString(payload.ref_id);
  if (payload.status_akun) {
    updates.status_akun = payload.status_akun;
    // Jika dinonaktifkan, cabut sesi aktif seketika
    if (payload.status_akun !== 'AKTIF') {
      updates.session_token = '';
      updates.token_expiry = '';
    }
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    updateRowObject(SHEETS.USERS, target.id, updates);
  } finally {
    lock.releaseLock();
  }

  logAudit(sessionUser, 'UPDATE_USER', 'USER', target.id, updates);
  return { success: true, message: 'Data pengguna berhasil diperbarui.' };
}

/**
 * Reset password pengguna oleh Administrator (menghasilkan password acak sementara baru)
 * @param {Object} sessionUser
 * @param {Object} payload { userId }
 */
function adminResetUserPassword(sessionUser, payload) {
  requirePermission(sessionUser, ['user.write']);
  validateRequired(payload, ['userId']);

  const users = getSheetObjects(SHEETS.USERS, false);
  const target = users.find(u => u.id === payload.userId);
  if (!target) throw new Error('Pengguna tidak ditemukan.');

  if (sessionUser.role_code === 'OPERATOR' &&
      ['SUPER_ADMIN', 'KEPALA_MADRASAH'].includes(target.role_code)) {
    throw new Error('Operator tidak berwenang mereset password Super Admin atau Kepala Madrasah.');
  }

  const tempPassword = 'Mdta@' + Math.floor(100000 + Math.random() * 900000);
  const newSalt = generateSalt();
  const newHash = hashPassword(tempPassword, newSalt);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    updateRowObject(SHEETS.USERS, target.id, {
      password_hash: newHash,
      salt: newSalt,
      status_akun: 'AKTIF',
      session_token: '',
      token_expiry: ''
    });
  } finally {
    lock.releaseLock();
  }

  logAudit(sessionUser, 'ADMIN_RESET_PASSWORD', 'USER', target.id, `Reset password untuk ${target.username}`);
  return {
    success: true,
    username: target.username,
    temporaryPassword: tempPassword,
    message: 'Password berhasil direset. Berikan password sementara ini kepada pengguna.'
  };
}