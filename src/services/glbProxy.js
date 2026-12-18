// Product GLBs load through the planner's /api/glb proxy (server/glb-proxy.js), which serves an optimized,
// cached copy at the chosen quality (services/quality.js). Where the planner runs without that server (a plain
// static host), models load from their original URL instead.

let proxyAvailable = false

// Called once before the app renders. Gives up after 1.5 s so a slow check never delays startup.
export async function initGlbProxy() {
  try {
    const res = await fetch('/api/glb/health', { signal: AbortSignal.timeout(1500) })
    proxyAvailable = res.status === 204
  } catch {
    proxyAvailable = false
  }
  return proxyAvailable
}

export const isGlbProxyAvailable = () => proxyAvailable

// The URL to load a product model from: the optimized copy when the proxy is running, else the original.
// High keeps the URL it had before quality levels, so models already in browser caches stay valid.
export function optimizedGlbUrl(url, quality = 'high') {
  if (!proxyAvailable || !url || !/^https?:\/\//i.test(url)) return url
  const q = quality && quality !== 'high' ? `&q=${quality}` : ''
  return `/api/glb?url=${encodeURIComponent(url)}${q}`
}
