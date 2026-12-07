import { useCallback, useEffect, useRef, useState } from 'react'

// Undo / redo over the planner's `projects` state (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y).
// Every change to projects becomes an undo step. Changes less than COALESCE_MS apart join one step, so dragging
// a product across the floor undoes in one go. Projects are immutable, so a step is just the previous array.
//
// silent(): the next change is not an undo step (loading a file, filling in product details from the API).
// reset(): forget all steps, e.g. after loading a planner file.

const COALESCE_MS = 600
const LIMIT = 100

export function useUndoHistory(projects, setProjects) {
  const h = useRef({ past: [], future: [], last: projects, lastTime: 0, applying: false, silent: false })
  const [, bump] = useState(0) // re-render so canUndo / canRedo stay current

  useEffect(() => {
    const s = h.current
    if (projects === s.last) return
    if (s.applying || s.silent || !s.last?.length) {
      // undo/redo itself, a silent change, or the first load (nothing to go back to)
      s.applying = false
      s.silent = false
    } else {
      const now = Date.now()
      if (now - s.lastTime > COALESCE_MS) {
        s.past.push(s.last)
        if (s.past.length > LIMIT) s.past.shift()
      }
      s.future = []
      s.lastTime = now
    }
    s.last = projects
    bump((n) => n + 1)
  }, [projects])

  const undo = useCallback(() => {
    const s = h.current
    if (!s.past.length) return false
    s.future.push(s.last)
    s.applying = true
    s.lastTime = 0
    setProjects(s.past.pop())
    return true
  }, [setProjects])

  const redo = useCallback(() => {
    const s = h.current
    if (!s.future.length) return false
    s.past.push(s.last)
    s.applying = true
    s.lastTime = 0
    setProjects(s.future.pop())
    return true
  }, [setProjects])

  const silent = useCallback(() => { h.current.silent = true }, [])
  const reset = useCallback(() => {
    Object.assign(h.current, { past: [], future: [], lastTime: 0, silent: true })
    bump((n) => n + 1)
  }, [])

  return { undo, redo, silent, reset, canUndo: h.current.past.length > 0, canRedo: h.current.future.length > 0 }
}
