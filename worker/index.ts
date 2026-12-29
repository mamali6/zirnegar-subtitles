interface Env {
  ASSETS: Fetcher;
}

const UPSTREAM_MODELS_BASE = 'https://dkaraush.github.io/tinyasr/models/';
const SAFE_MODEL_FILE = /^[a-z0-9._-]+\.(tzf|onnx|tpar|bin)(\.gz)?$/i;

const UPSTREAM_TRANSLATE_BASE = 'https://dkaraush.github.io/tinytranslate/models/';
const SAFE_TRANSLATE_FILE = /^[a-z0-9_-]+\.ttpack(\.gz)?$/i;

function applyIsolationHeaders(headers: Headers): Headers {
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  return headers;
}

async function proxyCachedBinary(
  request: Request,
  ctx: ExecutionContext,
  upstreamUrl: string
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const cache = caches.default;
  const cacheKey = new Request(request.url, { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) {
    const h = applyIsolationHeaders(new Headers(cached.headers));
    h.set('X-Model-Cache', 'HIT');
    return new Response(request.method === 'HEAD' ? null : cached.body, {
      status: cached.status,
      headers: h,
    });
  }

  const upstream = await fetch(upstreamUrl, {
    method: request.method,
    redirect: 'follow',
    cf: {
      cacheEverything: true,
      cacheTtl: 604800,
    },
  } as RequestInit);

  if (!upstream.ok) {
    return new Response(`Model fetch failed: ${upstream.status}`, { status: upstream.status });
  }

  const headers = new Headers();
  const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
  const contentLength = upstream.headers.get('content-length');
  const etag = upstream.headers.get('etag');
  headers.set('Content-Type', contentType);
  if (contentLength) headers.set('Content-Length', contentLength);
  if (etag) headers.set('ETag', etag);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('Access-Control-Allow-Origin', '*');
  applyIsolationHeaders(headers);

  const response = new Response(upstream.body, {
    status: upstream.status,
    headers,
  });

  if (request.method === 'GET') {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/models/')) {
      const file = url.pathname.slice('/models/'.length);
      if (!SAFE_MODEL_FILE.test(file)) {
        return new Response('Invalid model filename', { status: 400 });
      }
      return proxyCachedBinary(request, ctx, `${UPSTREAM_MODELS_BASE}${file}`);
    }

    if (url.pathname.startsWith('/translate-models/')) {
      const file = url.pathname.slice('/translate-models/'.length);
      if (!SAFE_TRANSLATE_FILE.test(file)) {
        return new Response('Invalid translate pack filename', { status: 400 });
      }
      return proxyCachedBinary(request, ctx, `${UPSTREAM_TRANSLATE_BASE}${file}`);
    }

    if (url.pathname === '/share-target') {
      return Response.redirect(`${url.origin}/`, 303);
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const headers = applyIsolationHeaders(new Headers(assetResponse.headers));
    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers,
    });
  },
};
