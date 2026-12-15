/**
 * Cloudflare Pages Function: POST /api
 * Proxies same-origin frontend requests to the Google Apps Script Web App.
 * Required bindings: GAS_WEB_APP_URL (variable), NETLIFY_API_SECRET (secret).
 * NETLIFY_API_SECRET is retained as the binding name for compatibility with
 * the already-reviewed GAS backend Script Property.
 */
const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store, max-age=0',
  'x-content-type-options': 'nosniff'
};

function jsonError(message, status) {
  return new Response(JSON.stringify({ ok: false, error: message }), {
    status,
    headers: JSON_HEADERS
  });
}

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') {
    return jsonError('Method tidak diizinkan.', 405);
  }

  const gasUrl = env.GAS_WEB_APP_URL;
  const proxySecret = env.NETLIFY_API_SECRET;
  if (!gasUrl || !proxySecret) {
    return jsonError('Konfigurasi backend Cloudflare belum lengkap.', 500);
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(gasUrl);
  } catch {
    return jsonError('GAS_WEB_APP_URL tidak valid.', 500);
  }
  if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname.endsWith('google.com') && !parsedUrl.hostname.endsWith('googleusercontent.com')) {
    return jsonError('GAS_WEB_APP_URL harus berupa URL HTTPS Google Apps Script.', 500);
  }

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 1_000_000) return jsonError('Ukuran permintaan terlalu besar.', 413);
    body = JSON.parse(raw);
  } catch {
    return jsonError('Format permintaan tidak valid.', 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonError('Format permintaan tidak valid.', 400);
  }

  // Never trust a secret supplied by the browser.
  delete body._netlifyProxySecret;
  body._netlifyProxySecret = proxySecret;

  try {
    const upstream = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      signal: AbortSignal.timeout(38_000)
    });

    const text = await upstream.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return jsonError(`Respons backend bukan JSON (HTTP ${upstream.status}).`, 502);
    }

    // GAS ContentService may return HTTP 200 with {ok:false}; preserve its body.
    return new Response(JSON.stringify(data), {
      status: upstream.ok ? 200 : upstream.status,
      headers: JSON_HEADERS
    });
  } catch (error) {
    const timedOut = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return jsonError(
      timedOut
        ? 'Waktu tunggu backend habis. Periksa hasil sebelum mengulangi penyimpanan.'
        : 'Gagal menghubungi backend Google Apps Script.',
      timedOut ? 504 : 502
    );
  }
}
