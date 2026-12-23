// Loads product models with progress, for the loading bar (components/ModelLoadingBar.jsx).
//
// A model is fetched here (not by the 3D loader) so every byte can be counted. While the /api/glb proxy is still
// downloading or compressing it, the request has no bytes yet, so /api/glb/status is checked to show that stage.
// The finished file becomes an object URL that the 3D view loads instantly. Each URL is fetched once per session.
//
// Other slow steps (fetching product details) can show in the same bar with startTask / endTask.

const listeners = new Set()
const tasks = new Map() // key -> { label, phase, pct (0-100) | null when unknown }
let snapshot = []

function emit() {
  snapshot = [...tasks.values()]
  listeners.forEach((fn) => fn())
}

export function subscribeModelProgress(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const getModelProgress = () => snapshot

export function startTask(key, label, phase, pct = null) {
  tasks.set(key, { label, phase, pct })
  emit()
}
export function updateTask(key, patch) {
  const t = tasks.get(key)
  if (!t) return
  tasks.set(key, { ...t, ...patch })
  emit()
}
export function endTask(key) {
  if (tasks.delete(key)) emit()
}

// Share of the bar for each stage when the proxy prepares the model; a direct download uses the whole bar.
const SERVER_DOWNLOAD = [0, 35], COMPRESS = [35, 70], BROWSER_DOWNLOAD = [70, 100]
const within = ([lo, hi], f) => Math.round(lo + (hi - lo) * Math.min(Math.max(f, 0), 1))

// When to first ask the server about a model, and how long to wait between questions.
const STATUS_FIRST_MS = 1500, STATUS_EVERY_MS = 1000

async function fetchWithProgress(url, key, label) {
  const proxied = url.startsWith('/api/glb?')
  startTask(key, label, proxied ? 'Preparing model…' : 'Downloading model…', 0)

  // While the server works on the model, ask it how far along it is. A model that is already compressed arrives
  // before the first check, so only slow ones are asked about, one request at a time.
  let headersIn = false
  let finished = false
  let poll = null
  if (proxied) {
    const statusUrl = url.replace('/api/glb?', '/api/glb/status?')
    const check = async () => {
      try {
        const s = await (await fetch(statusUrl, { cache: 'no-store' })).json()
        if (headersIn) return
        if (s.phase === 'downloading') {
          const f = s.total ? s.received / s.total : 0
          updateTask(key, { phase: 'Downloading model from the catalog…', pct: within(SERVER_DOWNLOAD, f) })
        } else if (s.phase === 'optimizing') {
          updateTask(key, { phase: 'Compressing model for fast loading…', pct: null })
        }
      } catch { /* status is only for display */ }
      if (!headersIn && !finished) poll = setTimeout(check, STATUS_EVERY_MS)
    }
    poll = setTimeout(check, STATUS_FIRST_MS)
  }

  try {
    const res = await fetch(url)
    headersIn = true
    if (!res.ok) throw new Error(`Model request failed (${res.status})`)
    const total = Number(res.headers.get('content-length')) || 0
    const range = proxied ? BROWSER_DOWNLOAD : [0, 100]
    updateTask(key, { phase: 'Loading model…', pct: range[0] })

    const chunks = []
    let received = 0
    if (res.body?.getReader) {
      const reader = res.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        received += value.length
        if (total) updateTask(key, { pct: within(range, received / total) })
      }
    } else {
      chunks.push(new Uint8Array(await res.arrayBuffer()))
    }
    updateTask(key, { phase: 'Placing model…', pct: 100 })
    return URL.createObjectURL(new Blob(chunks, { type: 'model/gltf-binary' }))
  } finally {
    finished = true
    clearTimeout(poll)
  }
}

// url -> { promise, value?, error? }, so a model shared by several placed items loads once.
const cache = new Map()

export function loadModel(url, label = 'Product') {
  let entry = cache.get(url)
  if (!entry) {
    const key = `model:${url}`
    entry = {}
    entry.promise = fetchWithProgress(url, key, label)
      .then((value) => { entry.value = value })
      .catch((error) => { entry.error = error })   // kept, so a failed model is not re-requested on every render
      .finally(() => endTask(key))
    cache.set(url, entry)
  }
  return entry
}

// For React Suspense: returns the object URL once the model is downloaded, suspends until then,
// and throws the load error so the error boundary can fall back.
export function useModelUrl(url, label) {
  const entry = loadModel(url, label)
  if (entry.error) throw entry.error
  if (entry.value === undefined) throw entry.promise
  return entry.value
}
