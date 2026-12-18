import path from 'node:path';
import crypto from 'node:crypto';
import { QUALITY, optimizeGlb } from './glb-optimize.js';
import { createGlbStore } from './glb-cache-store.js';

// GET /api/glb?url=<product GLB>   -> the same model, optimized for Three.js (smaller textures, Draco geometry)
//                                    and cached (server/glb-cache-store.js: local disk and/or the GCS_GLB_BUCKET
//                                    bucket), so each version of each model is optimized once.
// GET /api/glb/health              -> 204 when the proxy is running (the browser checks this before using it)
// GET /api/glb/status?url=<same>   -> { phase: 'idle' | 'downloading' | 'optimizing' | 'ready', received, total }
//                                    so the browser can show progress while the server prepares a model
// Add &q=medium or &q=fastest for a lighter copy (glb-optimize.js QUALITY; default high), each cached separately.
// Add &raw=1 to get the original file. Set GLB_OPTIMIZE=0 to turn optimizing off.
//
// Re-uploads: the cache key includes a fingerprint of the original file (its GCS generation, else ETag, else
// Last-Modified), read with a HEAD request. When the 3D team uploads a new file at the same URL, the fingerprint
// changes, so the new file is optimized and the old optimized copies are deleted. The fingerprint is re-checked
// at most every SOURCE_CHECK_MS per model.

const MAX_FILE = 80 * 1024 * 1024;   // refuse bigger model files
const CACHE_VERSION = 'v4';          // bump when optimizeGlb changes, so old cached files are not reused
const DEFAULT_HOSTS = ['storage.googleapis.com', 'gopro.indospacegroup.com'];
const SOURCE_CHECK_MS = 30_000;      // how long a model's fingerprint is trusted before asking the host again
// The model hosts send Cache-Control: max-age=3600, so an edge cache could hand out the previous upload for an
// hour. no-cache makes them answer with the file as it is now.
const FRESH = { 'Cache-Control': 'no-cache' };

const fail = (status, message) => Object.assign(new Error(message), { status });
const shortHash = (s, n = 10) => crypto.createHash('sha1').update(s).digest('hex').slice(0, n);

// What identifies this upload of the file: changes whenever the file is replaced.
function fingerprintOf(headers) {
  const id = headers.get('x-goog-generation') || headers.get('etag') || headers.get('last-modified');
  return id ? shortHash(id, 8) : null;
}

export function glbProxyMiddleware(root, env = {}) {
  const optimize = !/^(0|false|no|off)$/i.test(env.GLB_OPTIMIZE || '');
  const allowed = new Set([...DEFAULT_HOSTS, ...(env.GLB_ALLOWED_HOSTS || '').split(',')].map(s => s.trim().toLowerCase()).filter(Boolean));
  const store = createGlbStore(root, CACHE_VERSION, env);
  const inflight = new Map();   // cache key -> Promise, so a model requested twice at once is fetched once
  const progress = new Map();   // cache key -> { phase, received, total } while a model is being prepared
  const sources = new Map();    // model url -> { fp, until }: last fingerprint seen
  if (optimize) console.log(`[glb-proxy] optimized models cached in ${store.where}`);

  // Every cached copy of one model URL at one quality starts with this; the fingerprint follows.
  const modelPrefix = (target, quality) => {
    const slug = path.basename(target.pathname, path.extname(target.pathname)).replace(/[^\w.-]+/g, '_').slice(0, 60) || 'model';
    return `${quality}/${slug}-${shortHash(target.href)}-`;
  };
  const keyFor = (target, quality, fp) => `${modelPrefix(target, quality)}${fp}.glb`;

  // After a re-upload: deletes the copies made from earlier uploads, at every quality.
  async function removeStale(target, fp) {
    for (const quality of Object.keys(QUALITY)) {
      await store.removeOthers(modelPrefix(target, quality), keyFor(target, quality, fp));
    }
  }

  // Current fingerprint of the original file, or null when the host can't be asked (then the last known one).
  async function sourceFingerprint(target) {
    const known = sources.get(target.href);
    if (known && known.until > Date.now()) return known.fp;
    try {
      const head = await fetch(target, { method: 'HEAD', headers: FRESH, signal: AbortSignal.timeout(10000) });
      if (head.status === 404) throw fail(404, 'Model request failed (404)');
      const fp = head.ok ? fingerprintOf(head.headers) : null;
      if (fp) {
        sources.set(target.href, { fp, until: Date.now() + SOURCE_CHECK_MS });
        return fp;
      }
    } catch (err) {
      if (err.status === 404) { sources.delete(target.href); throw err; }
    }
    return known?.fp ?? null;
  }

  // Downloads the original file. state (optional) is updated as bytes arrive, for /api/glb/status.
  async function download(target, state = null) {
    const upstream = await fetch(target, { headers: FRESH, signal: AbortSignal.timeout(60000) });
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
    return { buf: Buffer.concat(chunks.map((c) => Buffer.from(c))), fp: fingerprintOf(upstream.headers) };
  }

  // The URL stays the same when the model or optimizeGlb changes, so browsers must revalidate: the ETag holds
  // CACHE_VERSION and the source fingerprint, and an unchanged model costs only a 304.
  const etagFor = (key) => `"${CACHE_VERSION}-${key.replace(/\.glb$/, '').replace(/\//g, '-')}"`;
  function sendGlb(res, buf, extra = {}, etag = null) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('Content-Length', buf.length);
    res.setHeader('Cache-Control', etag ? 'no-cache' : 'no-store');
    if (etag) res.setHeader('ETag', etag);
    for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
    res.end(buf);
  }

  // Downloads, optimizes and stores the model. One job per model and quality at a time.
  function prepare(target, quality, fp) {
    const jobId = fp ? keyFor(target, quality, fp) : modelPrefix(target, quality);
    let job = inflight.get(jobId);
    if (job) return job;
    const state = { phase: 'downloading', received: 0, total: 0 };
    progress.set(jobId, state);
    job = (async () => {
      const raw = await download(target, state);
      const fingerprint = raw.fp || fp || 'nofp';
      const key = keyFor(target, quality, fingerprint);
      if (raw.fp) sources.set(target.href, { fp: raw.fp, until: Date.now() + SOURCE_CHECK_MS });
      state.phase = 'optimizing';
      try {
        const opt = await optimizeGlb(raw.buf, { quality });
        const out = opt.length < raw.buf.length ? opt : raw.buf;   // never serve a bigger file than the original
        await store.put(key, out);
        // Older optimized copies of this model (from before a re-upload) are no longer needed.
        removeStale(target, fingerprint).catch(() => {});
        return { buf: out, key, rawLen: raw.buf.length, status: 'MISS' };
      } catch (err) {
        console.warn(`[glb-proxy] could not optimize ${target.href}: ${err.message}`);
        return { buf: raw.buf, key, rawLen: raw.buf.length, status: 'FAILED' };   // serve the original, try again next time
      }
    })().finally(() => { inflight.delete(jobId); progress.delete(jobId); });
    inflight.set(jobId, job);
    return job;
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
      const quality = url.searchParams.get('q') || 'high';
      if (!QUALITY[quality]) throw fail(400, `q must be one of: ${Object.keys(QUALITY).join(', ')}`);

      if (url.pathname === '/api/glb/status') {
        const fp = optimize ? await sourceFingerprint(target) : null;
        const key = fp && keyFor(target, quality, fp);
        const state = (key && progress.get(key)) || progress.get(modelPrefix(target, quality))
          || (key && await store.has(key) ? { phase: 'ready' } : { phase: 'idle' });
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        return res.end(JSON.stringify({ received: 0, total: 0, ...state }));
      }

      if (!optimize || url.searchParams.get('raw') === '1') return sendGlb(res, (await download(target)).buf, { 'X-GLB-Cache': 'BYPASS' });

      let fp = await sourceFingerprint(target);
      let key = fp && keyFor(target, quality, fp);
      if (!key) {
        // The host could not be asked and no fingerprint is known: serve the newest cached copy if there is one.
        const [cached] = await store.list(modelPrefix(target, quality));
        if (cached) key = cached;
      }
      if (key) {
        const etag = etagFor(key);
        if (req.headers['if-none-match'] === etag) { res.statusCode = 304; res.setHeader('ETag', etag); res.setHeader('Cache-Control', 'no-cache'); return res.end(); }
        const hit = await store.get(key);
        if (hit) return sendGlb(res, hit.buf, { 'X-GLB-Cache': hit.from === 'bucket' ? 'HIT-BUCKET' : 'HIT', 'X-GLB-Quality': quality }, etag);
      }

      const job = await prepare(target, quality, fp);
      // A failed optimize serves the original once; don't let browsers keep it.
      return sendGlb(res, job.buf, { 'X-GLB-Cache': job.status, 'X-GLB-Quality': quality, 'X-GLB-Original-Bytes': job.rawLen, 'X-GLB-Optimized-Bytes': job.buf.length }, job.status === 'FAILED' ? null : etagFor(job.key));
    } catch (err) {
      res.statusCode = err.status || 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: err.message || 'Model proxy failed' }));
    }
  };
}
