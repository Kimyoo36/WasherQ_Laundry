/**
 * WasherQ Laundry - Cloudflare Worker entrypoint.
 *
 * Serves the React + Vite SPA from Workers Static Assets (env.ASSETS) and
 * reverse-proxies /api/* and /media/* to the hosted Django backend
 * (env.BACKEND_ORIGIN) so session and CSRF cookies remain same-origin.
 */

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
]);

function isConfiguredOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  const trimmed = origin.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return false;
  if (trimmed.includes('YOUR-BACKEND-DOMAIN')) return false;
  return true;
}

async function proxyToBackend(request, env, url) {
  const origin = (env.BACKEND_ORIGIN || '').trim().replace(/\/+$/, '');
  if (!isConfiguredOrigin(origin)) {
    return new Response(
      JSON.stringify({
        detail: 'Backend API is not connected yet. Set BACKEND_ORIGIN in Cloudflare Worker variables to your hosted Django URL.',
      }),
      {
        status: 503,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  const targetUrl = `${origin}${url.pathname}${url.search}`;
  const headers = new Headers();
  for (const [k, v] of request.headers.entries()) {
    if (!HOP_BY_HOP.has(k.toLowerCase())) {
      headers.set(k, v);
    }
  }
  headers.set('X-Forwarded-Proto', 'https');
  headers.set('X-Forwarded-Host', url.host);

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  try {
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
    });

    const respHeaders = new Headers(upstream.headers);
    respHeaders.delete('content-encoding');
    respHeaders.delete('content-length');
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: respHeaders,
    });
  } catch (err) {
    console.error(JSON.stringify({
      event: 'backend_proxy_error',
      path: url.pathname,
      error: err instanceof Error ? err.message : String(err),
    }));
    return new Response(
      JSON.stringify({ detail: 'Could not reach the laundry backend service.' }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/')) {
      return proxyToBackend(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },
};
