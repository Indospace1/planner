export const API_BASE_URL = 'https://gopro.indospacegroup.com'
export const LOGIN_URL = `${API_BASE_URL}/api/v1/login/`
export const MY_USER_URL = `${API_BASE_URL}/api/v-space/myuser`
export const AUTH_TOKEN_STORAGE_KEY = 'tcv-auth-token'

/**
 * Strips any leading "Token " prefix and trims whitespace so both
 * "59174c37..." and "Token 59174c37..." are accepted seamlessly.
 */
export function normalizeToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return ''
  return rawToken.trim().replace(/^token\s+/i, '').trim()
}

export function getStoredAuthToken() {
  try {
    return normalizeToken(window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || '')
  } catch {
    return ''
  }
}

export function setStoredAuthToken(rawToken) {
  const clean = normalizeToken(rawToken)
  try {
    if (clean) {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, clean)
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY)
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  return clean
}

export function clearStoredAuthToken() {
  try {
    window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}

/**
 * Builds the Authorization header for authenticated gopro.indospacegroup.com requests.
 */
export function getAuthHeaders(overrideToken = null) {
  const token = normalizeToken(overrideToken || getStoredAuthToken())
  if (!token) return {}
  return {
    Authorization: `Token ${token}`,
  }
}

/**
 * Resolves relative media paths (e.g. "/media/user_image/...") against API_BASE_URL.
 */
export function resolveMediaUrl(path) {
  if (!path || typeof path !== 'string') return ''
  const trimmed = path.trim()
  if (!trimmed) return ''
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (trimmed.startsWith('/')) return `${API_BASE_URL}${trimmed}`
  return `${API_BASE_URL}/${trimmed}`
}

function getAvatarInitials(name) {
  if (!name) return 'U'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/**
 * Formats a numeric price using the authenticated user's currency (e.g. Rp 12,320,000 or $1,250).
 */
export function formatCurrency(amount, currency = null) {
  const numeric = Number(amount)
  if (!Number.isFinite(numeric)) return '—'

  const symbol =
    (typeof currency === 'string' ? currency : currency?.cur_symbol || currency?.currencySymbol) ||
    '$'
  const code =
    typeof currency === 'object' && currency
      ? currency.cur_code || currency.currencyCode || ''
      : ''

  const formatted = Math.round(numeric).toLocaleString()

  if (symbol === '$' || symbol === '€' || symbol === '£') {
    return `${symbol}${formatted}`
  }
  return `${symbol || code} ${formatted}`.trim()
}

/**
 * Verifies the provided Authorization Token via GET /api/v-space/myuser
 * and returns a normalized user profile object.
 */
export async function fetchMyUser(rawToken) {
  const cleanToken = normalizeToken(rawToken)
  if (!cleanToken) {
    throw new Error('Please enter an authorization token.')
  }

  const res = await fetch(MY_USER_URL, {
    method: 'GET',
    headers: {
      Authorization: `Token ${cleanToken}`,
    },
  })

  if (!res.ok) {
    throw new Error(`Authentication failed (${res.status}). Please verify your token.`)
  }

  const json = await res.json()
  const d = json?.data

  // The API returns HTTP 200 with { data: null } when the token is invalid or unauthorized
  if (!d || !d.id) {
    throw new Error('Invalid or unauthorized token. Please check your token and try again.')
  }

  const business = d.business || null
  const company = business?.company || ''
  const businessType = business?.business_type?.name || ''
  const customerGroup = business?.customer_group_view?.company || ''
  const locationParts = [business?.city, business?.region, business?.country].filter(Boolean)
  const fullname = d.fullname || d.username || d.email || 'Authenticated User'

  return {
    id: d.id,
    fullname,
    name: fullname,
    email: d.email || '',
    username: d.username || '',
    userImage: resolveMediaUrl(d.user_image),
    company,
    companyLogo: resolveMediaUrl(business?.logo),
    businessType,
    customerGroup,
    role: [company, businessType].filter(Boolean).join(' · ') || 'Designer',
    location: locationParts.join(', ') || '—',
    website: business?.website || '',
    phone: business?.phone || '',
    currency: business?.currency || {
      id: 1,
      name: 'US Dollar',
      cur_code: 'USD',
      cur_symbol: '$',
    },
    isActive: Boolean(d.is_active),
    isSuperuser: Boolean(d.is_superuser),
    joinDate: d.join_date || '',
    lastLogin: d.last_login || '',
    avatarInitials: getAvatarInitials(fullname),
    business,
    raw: d,
  }
}

/**
 * Authenticates via POST https://gopro.indospacegroup.com/api/v1/login/
 * using multipart/form-data (`username`, `password`), extracts the returned Token,
 * and fetches the full user profile from GET /api/v-space/myuser.
 */
export async function loginWithCredentials(username, password) {
  const cleanUsername = (username || '').trim()
  if (!cleanUsername || !password) {
    throw new Error('Please enter both username and password.')
  }

  const formData = new FormData()
  formData.append('username', cleanUsername)
  formData.append('password', password)

  const res = await fetch(LOGIN_URL, {
    method: 'POST',
    body: formData,
  })

  let json = null
  try {
    json = await res.json()
  } catch {
    json = null
  }

  if (!res.ok || (json?.status && json.status >= 400)) {
    const msg =
      json?.message ||
      json?.detail ||
      json?.error ||
      `Login failed (${res.status}). Please check your username and password.`
    throw new Error(msg)
  }

  const rawToken =
    json?.data?.token ||
    json?.data?.key ||
    json?.data?.access_token ||
    json?.token ||
    json?.key ||
    json?.access_token ||
    (typeof json?.data === 'string' ? json.data : '')

  const token = normalizeToken(rawToken)
  if (!token) {
    throw new Error(
      json?.message || 'Login succeeded, but no authorization token was returned.'
    )
  }

  const user = await fetchMyUser(token)
  return { token, user }
}
