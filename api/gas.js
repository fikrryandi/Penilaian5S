const DEFAULT_GAS_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbwzAVxWtYZIIseOtEfVsuJ-9316qUehLYPstnp1pD2uwHGVZY6POwbnnbxtPYTuECYBMQ/exec';

export const maxDuration = 60;

function resolveGasUrl() {
  const envUrl = String(process.env.GAS_WEB_APP_URL || '').trim();
  if (/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec(\?.*)?$/i.test(envUrl)) {
    return envUrl;
  }
  return DEFAULT_GAS_WEB_APP_URL;
}

export async function GET() {
  const gasUrl = resolveGasUrl();
  try {
    const resp = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
        Accept: 'application/json'
      },
      body: JSON.stringify({ action: 'getPublicConfig', args: [] })
    });

    if (!resp.ok) {
      console.error('[api/gas GET] Upstream HTTP error:', resp.status);
      return Response.json(
        { ok: false, error: `HTTP ${resp.status} dari server Google Apps Script.` },
        { status: 502, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const text = await resp.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (parseErr) {
      console.error('[api/gas GET] Non-JSON upstream response:', text.slice(0, 240));
      return Response.json(
        { ok: false, error: 'Respons Apps Script bukan JSON valid.' },
        { status: 502, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return Response.json(parsed, {
      status: 200,
      headers: {
        'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120'
      }
    });
  } catch (err) {
    console.error('[api/gas GET] Proxy error:', err);
    return Response.json(
      { ok: false, error: 'Gagal menghubungi server Google Apps Script.' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function POST(request) {
  const gasUrl = resolveGasUrl();
  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch (err) {
    console.error('[api/gas POST] Failed to read request body:', err);
    return Response.json(
      { ok: false, error: 'Gagal membaca body permintaan.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let parsedReq;
  try {
    parsedReq = JSON.parse(rawBody || '{}');
  } catch (err) {
    console.error('[api/gas POST] Invalid JSON body:', err);
    return Response.json(
      { ok: false, error: 'Format body JSON tidak valid.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!parsedReq || typeof parsedReq.action !== 'string' || !parsedReq.action.trim()) {
    return Response.json(
      { ok: false, error: 'Parameter action wajib diisi.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const startedAt = Date.now();
  try {
    const resp = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        action: parsedReq.action.trim(),
        args: Array.isArray(parsedReq.args) ? parsedReq.args : []
      })
    });

    const text = await resp.text();
    if (!resp.ok) {
      console.error('[api/gas POST] Upstream error', {
        action: parsedReq.action,
        status: resp.status,
        durationMs: Date.now() - startedAt
      });
      return Response.json(
        { ok: false, error: `HTTP ${resp.status} dari server Google Apps Script.` },
        { status: 502, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    let parsedResp;
    try {
      parsedResp = JSON.parse(text);
    } catch (parseErr) {
      console.error('[api/gas POST] Non-JSON upstream response', {
        action: parsedReq.action,
        durationMs: Date.now() - startedAt,
        snippet: text.slice(0, 240)
      });
      return Response.json(
        {
          ok: false,
          error: 'Respons server bukan JSON valid. Pastikan Apps Script di-deploy dengan akses "Anyone" dan URL berakhiran /exec.'
        },
        { status: 502, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const isPublicCfg = parsedReq.action.trim() === 'getPublicConfig';
    return Response.json(parsedResp, {
      status: 200,
      headers: {
        'Cache-Control': isPublicCfg
          ? 'public, s-maxage=30, stale-while-revalidate=120'
          : 'no-store, no-cache, must-revalidate',
        'X-Upstream-Duration-Ms': String(Date.now() - startedAt)
      }
    });
  } catch (err) {
    console.error('[api/gas POST] Proxy request failed', {
      action: parsedReq.action,
      durationMs: Date.now() - startedAt,
      message: err && err.message ? err.message : String(err)
    });
    return Response.json(
      { ok: false, error: 'Gagal menghubungi server Apps Script. Periksa koneksi internet atau deployment GAS.' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
