// Signed URL and direct proxy endpoints for per-user planner JSON stored in Google Cloud Storage.
// Bucket: planner-tcv (override with GCS_PLANNER_BUCKET in .env), object: <user_id>.json.
// Verifies the caller's Authorization: Token <key> against /api/v-space/myuser and derives user_id from the response.

import { Storage } from '@google-cloud/storage'

const DEFAULT_BUCKET = 'planner-tcv'
const DEFAULT_VERIFY_URL = 'https://gopro.indospacegroup.com/api/v-space/myuser'
const TOKEN_CACHE_MS = 10 * 60 * 1000
const SIGNED_URL_TTL_MS = 15 * 60 * 1000
const MAX_JSON_BYTES = 25 * 1024 * 1024

const tokenUserCache = new Map() // token -> { userId, until }

async function verifyUserId(authHeader, verifyUrl) {
  const token = String(authHeader || '').replace(/^Token\s+/i, '').trim()
  if (!token || token.length > 200) return null

  const cached = tokenUserCache.get(token)
  if (cached && cached.until > Date.now()) return cached.userId

  try {
    const res = await fetch(verifyUrl, {
      headers: { Authorization: `Token ${token}` },
      signal: AbortSignal.timeout(10000),
    })
    const body = res.ok ? await res.json().catch(() => null) : null
    const rawId = body?.data?.id
    if (!rawId) return null

    const userId = String(rawId).replace(/[^a-zA-Z0-9_-]/g, '')
    if (!userId) return null

    if (tokenUserCache.size > 1000) tokenUserCache.clear()
    tokenUserCache.set(token, { userId, until: Date.now() + TOKEN_CACHE_MS })
    return userId
  } catch {
    return null
  }
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store, max-age=0')
  res.end(JSON.stringify(payload))
}

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    req.on('data', (chunk) => {
      total += chunk.length
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

// Message and Google error code only: a whole GaxiosError carries the request body, refresh token included.
const errorSummary = (err) => [err?.message || String(err), err?.response?.data?.error_description].filter(Boolean).join(" — ")

export function plannerStorageMiddleware(env = {}) {
  const bucketName = (env.GCS_PLANNER_BUCKET || DEFAULT_BUCKET).trim()
  const projectId = (env.GCS_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || '').trim() || undefined
  const verifyUrl = (env.AUTH_VERIFY_URL || DEFAULT_VERIFY_URL).trim()
  const storage = new Storage(projectId ? { projectId } : undefined)
  const bucket = storage.bucket(bucketName)
  let lastSignError = null

  return async (req, res, next) => {
    let pathname
    try {
      pathname = new URL(req.url, 'http://local').pathname
    } catch {
      return next()
    }

    if (pathname !== '/api/planner/signed-urls' && pathname !== '/api/planner/file') {
      return next()
    }

    const userId = await verifyUserId(req.headers.authorization, verifyUrl)
    if (!userId) {
      return sendJson(res, 401, { error: 'Unauthorized. Please sign in again.' })
    }

    const fileName = `${userId}.json`
    const file = bucket.file(fileName)

    if (pathname === '/api/planner/signed-urls') {
      if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'Method not allowed' })
      }
      try {
        const expires = Date.now() + SIGNED_URL_TTL_MS
        const [readUrl] = await file.getSignedUrl({
          version: 'v4',
          action: 'read',
          expires,
        })
        const [writeUrl] = await file.getSignedUrl({
          version: 'v4',
          action: 'write',
          expires,
          contentType: 'application/json',
          extensionHeaders: {
            'cache-control': 'no-store, max-age=0',
          },
        })
        return sendJson(res, 200, { userId, fileName, readUrl, writeUrl, proxied: false })
      } catch (err) {
        // Local ADC user credentials cannot sign V4 URLs directly without a service account key;
        // fall back to the authenticated /api/planner/file proxy route on the same server.
        // Logged once per reason, since this runs on every planner load.
        const reason = String(err?.message || err)
        if (reason !== lastSignError) {
          lastSignError = reason
          console.warn('[planner-storage] Signed URLs unavailable, using /api/planner/file instead (normal with a personal gcloud login):', reason)
        }
        return sendJson(res, 200, {
          userId,
          fileName,
          readUrl: '/api/planner/file',
          writeUrl: '/api/planner/file',
          proxied: true,
        })
      }
    }

    // Direct authenticated proxy route (/api/planner/file)
    if (req.method === 'GET') {
      try {
        const [exists] = await file.exists()
        if (!exists) {
          return sendJson(res, 404, { error: `${fileName} not found in bucket ${bucketName}` })
        }
        const [contents] = await file.download()
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-store, max-age=0')
        return res.end(contents)
      } catch (err) {
        if (err?.code === 404) {
          return sendJson(res, 404, { error: `${fileName} not found in bucket ${bucketName}` })
        }
        console.error('[planner-storage] download failed:', errorSummary(err))
        return sendJson(res, 502, {
          error: 'Failed to load planner from Google Cloud Storage.',
          detail: err?.message || String(err),
        })
      }
    }

    if (req.method === 'PUT') {
      try {
        const raw = await readRawBody(req, MAX_JSON_BYTES)
        JSON.parse(raw.toString('utf8')) // validate JSON before writing
        await file.save(raw, {
          contentType: 'application/json',
          resumable: false,
          metadata: {
            cacheControl: 'no-store, max-age=0',
          },
        })
        return sendJson(res, 200, { ok: true, userId, fileName })
      } catch (err) {
        if (err?.statusCode === 413) {
          return sendJson(res, 413, { error: 'Planner file is too large.' })
        }
        if (err instanceof SyntaxError) {
          return sendJson(res, 400, { error: 'Invalid JSON payload.' })
        }
        console.error('[planner-storage] upload failed:', errorSummary(err))
        return sendJson(res, 502, {
          error: 'Failed to save planner to Google Cloud Storage.',
          detail: err?.message || String(err),
        })
      }
    }

    return sendJson(res, 405, { error: 'Method not allowed' })
  }
}
