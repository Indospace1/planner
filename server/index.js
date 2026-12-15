// Production server: serves the built app (dist/) and the /api routes, without Vite.
// Listens on 127.0.0.1 only; put nginx in front for the public site and HTTPS.
//   npm run build && npm start
// Settings: .env (GEMINI_API_KEY ...), plus HOST and PORT (default 127.0.0.1:4173).

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { glbProxyMiddleware } from './glb-proxy.js'
import { eventsMiddleware } from './events.js'
import { analyzeMiddleware } from './analyze.js'
import { renderMiddleware } from './render.js'
import { plannerStorageMiddleware } from './planner-storage.js'
import { requireUser } from './require-user.js'
import { resolveAiConfig } from '../config/ai.js'

const root = process.cwd()
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'))
const env = process.env
const ai = resolveAiConfig(env)

const HOST = env.HOST || '127.0.0.1'
const PORT = Number(env.PORT) || 4173
const DIST = path.join(root, 'dist')

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html not found. Run `npm run build` first.')
  process.exit(1)
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
}

function sendFile(res, file, req) {
  const ext = path.extname(file).toLowerCase()
  res.setHeader('Content-Type', TYPES[ext] || 'application/octet-stream')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  // Vite puts hashed file names in /assets, so they can be cached for good; index.html must not be.
  res.setHeader('Cache-Control', file.startsWith(path.join(DIST, 'assets') + path.sep)
    ? 'public, max-age=31536000, immutable' : 'no-cache')
  if (req.method === 'HEAD') return res.end()
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res)
}

function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405
    return res.end()
  }
  let pathname
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname)
  } catch {
    res.statusCode = 400
    return res.end()
  }
  // Unknown /api paths get a 404, not the app page.
  if (pathname.startsWith('/api/')) {
    res.statusCode = 404
    res.setHeader('Content-Type', 'application/json')
    return res.end(JSON.stringify({ error: 'Not found' }))
  }
  const file = path.resolve(DIST, '.' + pathname)
  if (file !== DIST && !file.startsWith(DIST + path.sep)) {   // no ../ out of dist
    res.statusCode = 403
    return res.end()
  }
  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) return sendFile(res, file, req)
    sendFile(res, path.join(DIST, 'index.html'), req)          // app routes fall back to index.html
  })
}

// Same routes, same order, as vite.config.js.
const chain = [
  glbProxyMiddleware(root, env),
  eventsMiddleware(root),
  plannerStorageMiddleware(env),
  requireUser(['/api/analyze'], analyzeMiddleware(ai), ai),
  requireUser(['/api/render'], renderMiddleware(ai), ai),
]

const server = http.createServer((req, res) => {
  let i = 0
  const next = (err) => {
    if (err) {
      console.error(err)
      if (!res.headersSent) res.statusCode = 500
      return res.end()
    }
    const mw = chain[i++]
    if (!mw) return serveStatic(req, res)
    Promise.resolve()
      .then(() => mw(req, res, next))
      .catch(next)
  }
  next()
})

server.requestTimeout = 330_000   // AI requests can take a few minutes
server.listen(PORT, HOST, () => {
  console.log(`Planner on http://${HOST}:${PORT} (Gemini key ${ai.apiKey ? 'set' : 'MISSING'})`)
})
