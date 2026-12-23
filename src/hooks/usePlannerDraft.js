import { useCallback, useEffect, useRef } from 'react'

// Keeps unsaved work in this browser (localStorage, one draft per user), so a reload or a closed tab does not lose
// it. The draft is written shortly after each change and when the page closes, and removed after a cloud save, so
// a draft found at startup always means unsaved work.
//
// start(userId): begin keeping drafts for this user; returns the draft left from last time, or null.
// stop(): write any pending change, then stop (sign-out). The draft stays for the next sign-in.
// skipNext(): the next change is not the user's work (loading the cloud file, filling in product details).
// clear(savedProjects): forget the draft, unless projects changed since savedProjects was sent to the cloud.

const KEY = 'tcv-planner-draft:'
const WAIT_MS = 500

export function usePlannerDraft({ projects, buildPayload, onError }) {
  const latest = useRef(null)
  latest.current = { projects, buildPayload, onError }
  const s = useRef({ key: null, timer: 0, skip: false, last: projects, warned: false }).current

  const write = useCallback(() => {
    clearTimeout(s.timer)
    s.timer = 0
    const { projects: now, buildPayload: build, onError: warn } = latest.current
    if (!s.key || !now.length) return
    try {
      window.localStorage.setItem(s.key, JSON.stringify(build()))
      s.warned = false
    } catch (err) {
      // Storage full or blocked: say so once, since the user would count on the draft.
      console.warn('[planner-draft] not saved:', err?.message || err)
      if (!s.warned) warn?.()
      s.warned = true
    }
  }, [s])

  useEffect(() => {
    if (projects === s.last) return
    s.last = projects
    const skip = s.skip
    s.skip = false
    if (skip || !s.key) return
    clearTimeout(s.timer)
    s.timer = setTimeout(write, WAIT_MS)
  }, [projects, s, write])

  useEffect(() => {
    const flush = () => { if (s.timer) write() }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [s, write])

  const start = useCallback((userId) => {
    s.key = userId ? `${KEY}${userId}` : null
    if (!s.key) return null
    try {
      const draft = JSON.parse(window.localStorage.getItem(s.key) || 'null')
      return Array.isArray(draft?.projects) && draft.projects.length ? draft : null
    } catch {
      return null
    }
  }, [s])

  const stop = useCallback(() => {
    if (s.timer) write()
    s.key = null
  }, [s, write])

  const skipNext = useCallback(() => { s.skip = true }, [s])

  const clear = useCallback((savedProjects) => {
    if (savedProjects && savedProjects !== latest.current.projects) return
    clearTimeout(s.timer)
    s.timer = 0
    try { if (s.key) window.localStorage.removeItem(s.key) } catch { /* storage blocked: nothing was kept */ }
  }, [s])

  return { start, stop, skipNext, clear }
}
