import { getAuthHeaders } from './authService'

const SIGNED_URLS_ENDPOINT = '/api/planner/signed-urls'
const PROXY_FILE_ENDPOINT = '/api/planner/file'

export async function fetchPlannerSignedUrls(token) {
  const res = await fetch(SIGNED_URLS_ENDPOINT, {
    method: 'GET',
    cache: 'no-store',
    headers: getAuthHeaders(token),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json?.readUrl || !json?.writeUrl) {
    throw new Error(json?.error || `Failed to get planner storage URLs (${res.status}).`)
  }
  return json
}

/**
 * Loads `<user_id>.json` from the `planner-tcv` GCS bucket via a signed read URL
 * (falling back to `/api/planner/file` if the browser blocks cross-origin GCS reads).
 * Returns `{ found: false, fileName }` when the user has no saved file yet (404).
 */
export async function loadPlannerFromBucket(token) {
  const { fileName, readUrl, proxied } = await fetchPlannerSignedUrls(token)

  const fetchTarget = async (url, sendAuth) =>
    fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: sendAuth ? getAuthHeaders(token) : undefined,
    })

  let res
  try {
    res = await fetchTarget(readUrl, Boolean(proxied))
  } catch (err) {
    if (proxied) throw err
    res = await fetchTarget(PROXY_FILE_ENDPOINT, true)
  }

  if (res.status === 404) {
    return { found: false, fileName }
  }
  if (!res.ok) {
    const errJson = await res.json().catch(() => null)
    const detail = errJson?.detail || errJson?.error
    throw new Error(detail ? `Failed to load ${fileName} (${res.status}): ${detail}` : `Failed to load ${fileName} (${res.status}).`)
  }

  const data = await res.json()
  return { found: true, fileName, data }
}

/**
 * Saves the serialized planner JSON to `<user_id>.json` in the `planner-tcv` GCS bucket
 * via a signed write URL (falling back to `/api/planner/file` on CORS/network errors).
 */
export async function savePlannerToBucket(token, payload) {
  const { fileName, writeUrl, proxied } = await fetchPlannerSignedUrls(token)
  const body = JSON.stringify(payload, null, 2)

  const putTarget = async (url, sendAuth) =>
    fetch(url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, max-age=0',
        ...(sendAuth ? getAuthHeaders(token) : {}),
      },
      body,
    })

  let res
  try {
    res = await putTarget(writeUrl, Boolean(proxied))
  } catch (err) {
    if (proxied) throw err
    res = await putTarget(PROXY_FILE_ENDPOINT, true)
  }

  if (!res.ok) {
    const errJson = await res.json().catch(() => null)
    const detail = errJson?.detail || errJson?.error
    throw new Error(detail ? `Failed to save ${fileName} (${res.status}): ${detail}` : `Failed to save ${fileName} (${res.status}).`)
  }

  return { fileName }
}
