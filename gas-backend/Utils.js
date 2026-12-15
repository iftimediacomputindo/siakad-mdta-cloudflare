/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: Utils.gs
 * Deskripsi: Utilitas Umum, Batch I/O Google Sheets, Cache, & Format Indonesia
 * ============================================================================
 */

/**
 * Mengambil seluruh baris dari suatu sheet dan mengonversinya menjadi array of objects.
 * Menggunakan pembacaan batch satu kali agar cepat.
 * @param {string} sheetName Nama sheet dari konstanta SHEETS
 * @param {boolean} useCache Gunakan CacheService jika tersedia
 * @returns {Array<Object>}
 */
function getSheetObjects(sheetName, useCache = false) {
  const cacheKey = 'SHEET_DATA_' + sheetName;
  if (useCache) {
    const cache = CacheService.getScriptCache();
    const cached = cache.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch (e) {
        // Abaikan error parse dan baca ulang dari sheet
      }
    }
  }

  const ss = getMainSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error(`Sheet '${sheetName}' tidak ditemukan. Jalankan setupDatabase() terlebih dahulu.`);
  }

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) {
    return [];
  }

  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(h => String(h).trim());
  const result = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    // Lewati baris yang benar-benar kosong
    if (row.every(cell => cell === '' || cell === null)) continue;

    const obj = { _rowIndex: i + 1 };
    for (let j = 0; j < headers.length; j++) {
      let val = row[j];
      if (val instanceof Date) {
        val = Utilities.formatDate(val, APP_CONFIG.TIMEZONE, APP_CONFIG.DATETIME_FORMAT);
        // Jika jam 00:00:00, kembalikan format tanggal YYYY-MM-DD
        if (val.endsWith(' 00:00:00')) {
          val = val.substring(0, 10);
        }
      }
      obj[headers[j]] = val;
    }
    result.push(obj);
  }

  if (useCache) {
    try {
      const jsonStr = JSON.stringify(result);
      // Batas maksimum item CacheService GAS adalah 100KB
      if (jsonStr.length < 95000) {
        CacheService.getScriptCache().put(cacheKey, jsonStr, APP_CONFIG.CACHE_TTL_SHORT);
      }
    } catch (e) {
      // Abaikan jika ukuran melebihi batas cache
    }
  }

  return result;
}

/**
 * Menghapus cache untuk sheet tertentu setelah terjadi perubahan data
 * @param {string} sheetName
 */
function invalidateSheetCache(sheetName) {
  try {
    CacheService.getScriptCache().remove('SHEET_DATA_' + sheetName);
  } catch (e) {}
}

/**
 * Menambahkan satu baris baru ke sheet berdasarkan objek key-value
 * @param {string} sheetName
 * @param {Object} dataObj
 * @returns {Object} Objek yang telah disimpan
 */
function insertRowObject(sheetName, dataObj) {
  const ss = getMainSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error(`Sheet '${sheetName}' tidak ditemukan.`);

  const schema = DATABASE_SCHEMA[sheetName];
  if (!schema) throw new Error(`Skema untuk '${sheetName}' tidak terdefinisi.`);

  const headers = schema.headers;
  const newRow = headers.map(col => {
    return dataObj[col] !== undefined && dataObj[col] !== null ? dataObj[col] : '';
  });

  sheet.appendRow(newRow);
  invalidateSheetCache(sheetName);
  return dataObj;
}

/**
 * Memperbarui baris pada sheet berdasarkan pencocokan kolom kunci (default: 'id')
 * @param {string} sheetName
 * @param {string} keyValue Nilai primary key
 * @param {Object} updateFields Objek berisi field yang akan diperbarui
 * @param {string} keyColumn Nama kolom kunci (default 'id')
 * @returns {Object} Data terbaru setelah update
 */
function updateRowObject(sheetName, keyValue, updateFields, keyColumn = 'id') {
  const ss = getMainSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error(`Sheet '${sheetName}' tidak ditemukan.`);

  const schema = DATABASE_SCHEMA[sheetName];
  const headers = schema.headers;
  const keyIdx = headers.indexOf(keyColumn);
  if (keyIdx === -1) throw new Error(`Kolom '${keyColumn}' tidak ditemukan pada '${sheetName}'.`);

  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) throw new Error('Data tidak ditemukan (tabel kosong).');

  const dataRange = sheet.getRange(2, 1, lastRow - 1, headers.length);
  const values = dataRange.getValues();

  for (let i = 0; i < values.length; i++) {
    if (String(values[i][keyIdx]) === String(keyValue)) {
      const updatedObj = {};
      headers.forEach((h, colIdx) => {
        if (Object.prototype.hasOwnProperty.call(updateFields, h)) {
          values[i][colIdx] = updateFields[h];
        }
        updatedObj[h] = values[i][colIdx];
      });

      sheet.getRange(i + 2, 1, 1, headers.length).setValues([values[i]]);
      invalidateSheetCache(sheetName);
      return updatedObj;
    }
  }

  throw new Error(`Record dengan ${keyColumn}='${keyValue}' tidak ditemukan pada '${sheetName}'.`);
}

/**
 * Mengambil nilai konfigurasi dari sheet CONFIG berdasarkan key
 * @param {string} key
 * @param {*} defaultValue
 * @returns {*}
 */
function getConfigValue(key, defaultValue = null) {
  const configs = getSheetObjects(SHEETS.CONFIG, true);
  const found = configs.find(c => c.key === key);
  if (!found) return defaultValue;

  try {
    return JSON.parse(found.value);
  } catch (e) {
    return found.value;
  }
}

/**
 * Menghasilkan timestamp saat ini sesuai timezone madrasah
 * @returns {string}
 */
function nowDateTime() {
  return Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, APP_CONFIG.DATETIME_FORMAT);
}

/**
 * Menghasilkan tanggal hari ini format YYYY-MM-DD
 * @returns {string}
 */
function todayDate() {
  return Utilities.formatDate(new Date(), APP_CONFIG.TIMEZONE, APP_CONFIG.DATE_FORMAT);
}

/**
 * Format tanggal YYYY-MM-DD menjadi format Indonesia (misal: 15 Desember 2026)
 * @param {string} dateStr
 * @returns {string}
 */
function formatTanggalIndonesia(dateStr) {
  if (!dateStr) return '-';
  const bulan = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  const parts = String(dateStr).substring(0, 10).split('-');
  if (parts.length !== 3) return dateStr;
  const thn = parts[0];
  const blnIdx = parseInt(parts[1], 10) - 1;
  const tgl = parseInt(parts[2], 10);
  if (blnIdx < 0 || blnIdx > 11 || isNaN(tgl)) return dateStr;
  return `${tgl} ${bulan[blnIdx]} ${thn}`;
}

/**
 * Konversi angka nilai 1-10 menjadi terbilang huruf rapor MDTA
 * @param {number} angka
 * @returns {string}
 */
function angkaKeHurufRapor(angka) {
  const num = Math.round(Number(angka));
  const kamus = {
    10: 'Sepuluh',
    9: 'Sembilan',
    8: 'Delapan',
    7: 'Tujuh',
    6: 'Enam',
    5: 'Lima',
    4: 'Empat',
    3: 'Tiga',
    2: 'Dua',
    1: 'Satu',
    0: 'Nol'
  };
  return kamus[num] || '-';
}

/**
 * Sanitasi string untuk mencegah formula injection di Google Sheets dan XSS di HTML
 * @param {*} input
 * @returns {string}
 */
function sanitizeString(input) {
  if (input === null || input === undefined) return '';
  let str = String(input).trim();
  // Cegah formula injection di Google Sheets (=, +, -, @ di awal string)
  if (/^[=+\-@]/.test(str)) {
    str = "'" + str;
  }
  // Hilangkan tag script berbahaya
  str = str.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  return str;
}