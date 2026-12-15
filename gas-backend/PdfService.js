/**
 * ============================================================================
 * SIAKAD MADRASAH DINIYAH TAKMILIYAH AWALIYAH (MDTA)
 * File: PdfService.gs
 * Deskripsi: Konversi Rapor 6 Halaman menjadi File PDF Google Drive & Base64 Download
 * ============================================================================
 */

/**
 * Membangun dokumen PDF 6 halaman dari HTML hasil render client atau server
 * dan menyimpannya ke folder arsip Google Drive (ARSIP_RAPOR_PDF).
 * @param {Object} sessionUser
 * @param {Object} payload { rapor_id, htmlContent, fileName }
 */
function archiveAndDownloadRaporPdf(sessionUser, payload) {
  requirePermission(sessionUser, ['rapor.print', 'rapor.approve', 'rapor.download.self']);
  validateRequired(payload, ['htmlContent', 'fileName']);

  const fullHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <style>
        @page { size: A4 portrait; margin: 12mm; }
        body { font-family: 'Times New Roman', serif; margin: 0; padding: 0; color: #000; }
        .rapor-page { page-break-after: always; position: relative; box-sizing: border-box; width: 100%; }
        .rapor-page:last-child { page-break-after: auto; }
        .rapor-cover-page { background-color: #FACC15; padding: 10mm; min-height: 265mm; display: flex; flex-direction: column; }
        .cover-outer-border { border: 4px solid #064E3B; padding: 4px; flex: 1; display: flex; }
        .cover-inner-border { border: 2px solid #064E3B; padding: 12mm; flex: 1; display: flex; flex-direction: column; justify-content: space-between; }
        table { width: 100%; border-collapse: collapse; }
        .border-black { border: 1px solid #000; }
        .text-center { text-align: center; }
        .text-left { text-align: left; }
        .font-bold { font-weight: bold; }
        .font-extrabold { font-weight: 800; }
        .uppercase { text-transform: uppercase; }
        .underline { text-decoration: underline; }
        .grid-cols-2 { display: table; width: 100%; }
        .grid-cols-2 > table { display: inline-table; width: 48%; vertical-align: top; margin-right: 1%; }
        .flex { display: flex; }
        .justify-between { justify-content: space-between; }
        .justify-end { justify-content: flex-end; }
        .items-center { align-items: center; }
        .items-end { align-items: flex-end; }
      </style>
    </head>
    <body>
      ${payload.htmlContent}
    </body>
    </html>
  `;

  const htmlBlob = Utilities.newBlob(fullHtml, MimeType.HTML, payload.fileName + '.html');
  const pdfBlob = htmlBlob.getAs(MimeType.PDF).setName(sanitizeString(payload.fileName) + '.pdf');

  // Simpan arsip ke Google Drive jika rapor_id disertakan
  let driveFileId = '';
  if (payload.rapor_id) {
    const folder = getOrCreateDriveSubFolder(DRIVE_FOLDERS.ARSIP_RAPOR);
    const savedFile = folder.createFile(pdfBlob);
    driveFileId = savedFile.getId();

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      updateRowObject(SHEETS.RAPOR, payload.rapor_id, { pdf_file_id: driveFileId });
    } finally {
      lock.releaseLock();
    }
  }

  const base64Pdf = Utilities.base64Encode(pdfBlob.getBytes());
  logAudit(sessionUser, 'EXPORT_RAPOR_PDF', 'RAPOR', payload.rapor_id || 'BATCH', payload.fileName);

  return {
    success: true,
    fileName: sanitizeString(payload.fileName) + '.pdf',
    driveFileId: driveFileId,
    base64Pdf: base64Pdf
  };
}