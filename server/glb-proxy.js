import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { optimizeGlb } from './glb-optimize.js';

// GET /api/glb?url=<product GLB>   -> the same model, optimized for Three.js (smaller textures, Draco geometry)
//                                    and cached on disk in data/glb-cache, so each model is optimized once.
// GET /api/glb/health              -> 204 when the proxy is running (the browser checks this before using it)
// GET /api/glb/status?url=<same>   -> { phase: 'idle' | 'downloading' | 'optimizing' | 'ready', received, total }
//                                    so the browser can show progress while the server prepares a model
// Add &raw=1 to get the original file. Set GLB_OPTIMIZE=0 to turn optimizing off.

const MAX_FILE = 80 * 1024 * 1024;   // refuse bigger model files
const CACHE_VERSION = 'v2';          // bump when optimizeGlb changes, so old cached files are not reused
const DEFAULT_HOSTS = ['storage.googleapis.com', 'gopro.indospacegroup.com'];

const fail = (status, message) => Object.assign(new Error(message), { status });

export function glbProxyMiddleware(root, env = {}) {
  const cacheDir = path.join(root, 'data', 'glb-cache');
  const optimize = !/^(0|false|no|off)$/i.test(env.GLB_OPTIMIZE || '');
  const allowed = new Set([...DEFAULT_HOSTS, ...(env.GLB_ALLOWED_HOSTS || '').split(',')].map(s => s.trim().toLowerCase()).filter(Boolean));
  const inflight = new Map();   // cache file -> Promise, so a model requested twice at once is fetched once
  const progress = new Map();   // cache file -> { phase, received, total } while a model is being prepared

  const cacheFileFor = (target) => {
    const slug = path.basename(target.pathname, path.extname(target.pathname)).replace(/[^\w.-]+/g, '_').slice(0, 60) || 'model';
    const hash = crypto.createHash('sha1').update(target.href).digest('hex').slice(0, 10);
    return path.join(cacheDir, `${slug}-${hash}-${CACHE_VERSION}.glb`);
  };

  // Downloads the original file. state (optional) is updated as bytes arrive, for /api/glb/status.
  async function download(target, state = null) {
    const upstream = await fetch(target, { signal: AbortSignal.timeout(60000) });
    if (!upstream.ok) throw fail(upstream.status, `Model request failed (${upstream.status})`);
    const total = Number(upstream.headers.get('content-length')) || 0;
    if (total > MAX_FILE) throw fail(413, 'Model file too large');
    if (state) state.total = total;
    const chunks = [];
    let received = 0;
    for await (const chunk of upstream.body) {
      received += chunk.length;
      if (received > MAX_FILE) throw fail(413, 'Model file too large');
      chunks.push(chunk);
      if (state) state.received = received;
    }
    return Buffer.concat(chunks.map((c) => Buffer.from(c)));
  }

  // The URL stays the same when optimizeGlb changes, so browsers must revalidate: the ETag is the cache file name
  // (which includes CACHE_VERSION), and an unchanged model costs only a 304.
  function sendGlb(res, buf, extra = {}, etag = null) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('Content-Length', buf.length);
    res.setHeader('Cache-Control', etag ? 'no-cache' : 'no-store');
    if (etag) res.setHeader('ETag', etag);
    for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
    res.end(buf);
  }

  return async (req, res, next) => {
    const url = new URL(req.url, 'http://local');
    if (url.pathname !== '/api/glb' && url.pathname !== '/api/glb/health' && url.pathname !== '/api/glb/status') return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
    if (url.pathname === '/api/glb/health') { res.statusCode = 204; return res.end(); }

    try {
      let target;
      try { target = new URL(url.searchParams.get('url') ?? ''); } catch { throw fail(400, 'url must be an absolute http(s) URL'); }
      if (!/^https?:$/.test(target.protocol)) throw fail(400, 'url must be an absolute http(s) URL');
      if (!allowed.has(target.host.toLowerCase())) throw fail(403, `Host ${target.host} is not allowed. Add it to GLB_ALLOWED_HOSTS.`);

      if (url.pathname === '/api/glb/status') {
        const file = cacheFileFor(target);
        const state = progress.get(file) || (optimize && fs.existsSync(file) ? { phase: 'ready' } : { phase: 'idle' });
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        return res.end(JSON.stringify({ received: 0, total: 0, ...state }));
      }

      if (!optimize || url.searchParams.get('raw') === '1') return sendGlb(res, await download(target), { 'X-GLB-Cache': 'BYPASS' });

      const cacheFile = cacheFileFor(target);
      const etag = `"${path.basename(cacheFile, '.glb')}"`;
      if (fs.existsSync(cacheFile)) {
        if (req.headers['if-none-match'] === etag) { res.statusCode = 304; res.setHeader('ETag', etag); res.setHeader('Cache-Control', 'no-cache'); return res.end(); }
        return sendGlb(res, fs.readFileSync(cacheFile), { 'X-GLB-Cache': 'HIT' }, etag);
      }

      let job = inflight.get(cacheFile);
      if (!job) {
        const state = { phase: 'downloading', received: 0, total: 0 };
        progress.set(cacheFile, state);
        job = (async () => {
          const raw = await download(target, state);
          state.phase = 'optimizing';
          try {
            const opt = await optimizeGlb(raw);
            const out = opt.length < raw.length ? opt : raw;   // never serve a bigger file than the original
            fs.mkdirSync(cacheDir, { recursive: true });
            fs.writeFileSync(cacheFile, out);
            return { buf: out, rawLen: raw.length, status: 'MISS' };
          } catch (err) {
            console.warn(`[glb-proxy] could not optimize ${target.href}: ${err.message}`);
            return { buf: raw, rawLen: raw.length, status: 'FAILED' };   // serve the original, try again next time
          }
        })().finally(() => { inflight.delete(cacheFile); progress.delete(cacheFile); });
        inflight.set(cacheFile, job);
      }
      const { buf, rawLen, status } = await job;
      // A failed optimize serves the original once; don't let browsers keep it.
      return sendGlb(res, buf, { 'X-GLB-Cache': status, 'X-GLB-Original-Bytes': rawLen, 'X-GLB-Optimized-Bytes': buf.length }, status === 'FAILED' ? null : etag);
    } catch (err) {
      res.statusCode = err.status || 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: err.message || 'Model proxy failed' }));
    }
  };
}
