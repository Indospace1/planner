// Only signed-in planner users may call the paid AI routes. The browser sends the same token it uses for the
// product API (Authorization: Token <key>); it is checked once against the user endpoint and remembered for a
// while. Settings: config/ai.js (auth). AI_REQUIRE_AUTH=0 in .env turns the check off (local testing only).

const valid = new Map() // token -> expiry time

async function isValidToken(header, { verifyUrl, cacheMs }) {
  const token = String(header || '').replace(/^Token\s+/i, '').trim()
  if (!token || token.length > 200) return false
  const until = valid.get(token)
  if (until && until > Date.now()) return true
  try {
    const res = await fetch(verifyUrl, { headers: { Authorization: `Token ${token}` }, signal: AbortSignal.timeout(10000) })
    const body = res.ok ? await res.json().catch(() => null) : null
    if (!body?.data?.id) return false   // the API answers 200 with { data: null } for a bad token
    if (valid.size > 1000) valid.clear()
    valid.set(token, Date.now() + cacheMs)
    return true
  } catch {
    return false
  }
}

// Wraps a middleware so POST requests to the given paths need a valid planner sign-in.
// ai = resolveAiConfig(env) from config/ai.js
export function requireUser(paths, middleware, ai) {
  if (!ai.auth.required) return middleware
  return async (req, res, next) => {
    const pathname = new URL(req.url, 'http://local').pathname
    if (req.method === 'POST' && paths.includes(pathname) && !(await isValidToken(req.headers.authorization, ai.auth))) {
      res.statusCode = 401
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify({ error: 'Please sign in again to use AI features.' }))
    }
    return middleware(req, res, next)
  }
}
