// Fire-and-forget usage log, stored by server/events.js (data/events.jsonl).
// Same event format as 2d_floorplan, so both logs can be analyzed together. Never blocks or breaks the planner.

const session = Math.random().toString(36).slice(2, 10) // one per page load; no personal data

export function track(type, data = {}) {
  try {
    const body = JSON.stringify({ type, session, t: Date.now(), app: 'planner', ...data })
    if (!navigator.sendBeacon?.('/api/events', new Blob([body], { type: 'application/json' }))) {
      fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {})
    }
  } catch {
    /* logging must never get in the way */
  }
}
