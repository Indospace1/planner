// Optimizes every catalog 3D model ahead of time through a running planner server, so no user waits for the
// first /api/glb compression. Run after a deploy or after changing server/glb-optimize.js (and CACHE_VERSION).
//
//   npm run warm-glb-cache                       -> server at http://127.0.0.1:4173
//   npm run warm-glb-cache -- http://host:port   -> another server (e.g. the Vite dev server)

const SERVER = (process.argv[2] || 'http://127.0.0.1:4173').replace(/\/$/, '')
const CATALOG = 'https://gopro.indospacegroup.com/api/v-space/categories/'
const GROUPS = ['furniture-cg42', 'spaces-cg44', 'accessories-cg43']
const CONCURRENCY = 2 // optimizing is CPU heavy; keep the server responsive

async function listModels() {
  const models = new Map() // glb url -> sku
  for (const group of GROUPS) {
    for (let page = 1, max = 1; page <= max; page++) {
      const res = await fetch(`${CATALOG}${group}/?limit=100&pagination=${page}`)
      if (!res.ok) throw new Error(`Catalog ${group} page ${page}: ${res.status}`)
      const data = (await res.json()).data || {}
      max = data.max_page || 1
      for (const p of data.results || []) if (p.file_3d_glb) models.set(p.file_3d_glb, p.sku)
    }
  }
  return [...models]
}

const health = await fetch(`${SERVER}/api/glb/health`).catch(() => null)
if (health?.status !== 204) {
  console.error(`No planner GLB proxy at ${SERVER}. Start it with "npm start" (or "npm run dev"), then run this again.`)
  process.exit(1)
}

const models = await listModels()
console.log(`${models.length} models to check on ${SERVER}`)
let done = 0, built = 0, failed = 0
const mb = (n) => (Number(n) / 1048576).toFixed(1)

async function worker() {
  while (models.length) {
    const [url, sku] = models.shift()
    const t = Date.now()
    try {
      const res = await fetch(`${SERVER}/api/glb?url=${encodeURIComponent(url)}`)
      const body = await res.arrayBuffer()
      const cache = res.headers.get('x-glb-cache')
      if (!res.ok || cache === 'FAILED') failed++
      if (cache === 'MISS') built++
      const sizes = res.headers.get('x-glb-original-bytes')
        ? ` ${mb(res.headers.get('x-glb-original-bytes'))} -> ${mb(body.byteLength)} MB`
        : ''
      console.log(`[${++done}] ${sku.padEnd(14)} ${res.ok ? cache : res.status}${sizes} (${((Date.now() - t) / 1000).toFixed(1)}s)`)
    } catch (err) {
      failed++
      console.log(`[${++done}] ${sku.padEnd(14)} error: ${err.message}`)
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, worker))
console.log(`Done: ${built} optimized now, ${done - built - failed} already cached, ${failed} failed.`)
process.exit(failed ? 1 : 0)
