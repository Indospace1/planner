import React, { useEffect, useState, useSyncExternalStore } from 'react'
import { Loader2 } from 'lucide-react'
import { getModelProgress, subscribeModelProgress } from '../services/modelLoader'

// Floating progress bar for product models: fetching details, downloading, compressing on the server, loading.
// Sits above the dialogs so it stays visible while Add Product is open.
export default function ModelLoadingBar() {
  const tasks = useSyncExternalStore(subscribeModelProgress, getModelProgress)
  const [shown, setShown] = useState(false)

  // Stay up briefly after the last model finishes, so a quick load still reads as done.
  useEffect(() => {
    if (tasks.length) { setShown(true); return }
    const t = setTimeout(() => setShown(false), 500)
    return () => clearTimeout(t)
  }, [tasks.length])

  if (!shown) return null

  const active = tasks[0]
  const known = tasks.filter((t) => t.pct != null)
  const indeterminate = tasks.length > 0 && known.length === 0
  const pct = tasks.length === 0 ? 100 : known.length ? Math.round(known.reduce((n, t) => n + t.pct, 0) / tasks.length) : 0
  const title = tasks.length > 1 ? `Loading ${tasks.length} products` : active?.label || 'Done'
  const phase = tasks.length === 0 ? 'Ready' : active.phase

  return (
    <div
      className="pointer-events-none fixed bottom-5 left-1/2 z-[70] w-[min(380px,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 px-4 py-3 shadow-xl backdrop-blur-md"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2.5">
        <Loader2 className={`h-4 w-4 shrink-0 text-amber-500 ${tasks.length ? 'animate-spin' : 'opacity-0'}`} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{title}</span>
            {!indeterminate && <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">{pct}%</span>}
          </div>
          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">{phase}</div>
        </div>
      </div>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
        role="progressbar"
        aria-label={`${title}: ${phase}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={indeterminate ? undefined : pct}
      >
        {indeterminate ? (
          <div className="model-bar-indeterminate h-full w-1/3 rounded-full bg-amber-500" />
        ) : (
          <div className="h-full rounded-full bg-amber-500 transition-[width] duration-300 ease-out" style={{ width: `${pct}%` }} />
        )}
      </div>
    </div>
  )
}
