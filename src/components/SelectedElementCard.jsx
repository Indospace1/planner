import React, { useEffect, useState } from 'react'
import { BrickWall, Layers, Trash2, X } from 'lucide-react'
import { computePolygonArea } from '../utils/spaceUtils'

const FADE_MS = 200

function getWallLength(wall) {
  const pts = wall?.points || []
  let total = 0
  for (let i = 0; i < pts.length - 1; i++) {
    total += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
  }
  return total
}

// Number input that keeps a free-typed draft: live-commits only in-range values,
// clamps on blur/Enter, reverts on Escape. Avoids snapping while the user types.
export function DraftNumberInput({ value, min, max, step, onCommit, className }) {
  const [draft, setDraft] = useState(String(value))
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    if (!focused) setDraft(String(value))
  }, [value, focused])

  const parse = (s) => {
    const n = parseFloat(String(s).replace(',', '.'))
    return Number.isFinite(n) ? n : null
  }

  const finish = () => {
    const n = parse(draft)
    const next = n === null ? value : Math.max(min, Math.min(max, n))
    if (next !== value) onCommit(next)
    setDraft(String(next))
  }

  return (
    <input
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        setDraft(e.target.value)
        const n = parse(e.target.value)
        if (n !== null && n >= min && n <= max && n !== value) onCommit(n)
      }}
      onBlur={() => {
        finish()
        setFocused(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          finish()
          e.currentTarget.blur()
        } else if (e.key === 'Escape') {
          setDraft(String(value))
          e.currentTarget.blur()
        }
      }}
      className={className}
    />
  )
}

// Floating card in the top-right corner of the canvas (below Add Product) for the selected drawn Wall or Sub-Floor,
// mirroring SelectedProductCard's position and fade/slide transition.
export default function SelectedElementCard({
  selectedSubFloor,
  selectedWall,
  hidden = false,
  onUpdateSubFloor,
  onDeleteSubFloor,
  onUpdateWall,
  onDeleteWall,
  onClose,
}) {
  const open = Boolean(selectedSubFloor || selectedWall) && !hidden
  const [shown, setShown] = useState(
    open ? { subFloor: selectedSubFloor, wall: selectedWall } : null
  )
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (open) {
      setShown({ subFloor: selectedSubFloor, wall: selectedWall })
      const raf = requestAnimationFrame(() => setVisible(true))
      return () => cancelAnimationFrame(raf)
    }
    setVisible(false)
    const t = setTimeout(() => setShown(null), FADE_MS)
    return () => clearTimeout(t)
  }, [open, selectedSubFloor, selectedWall])

  if (!shown) return null
  const { subFloor, wall } = shown
  const isSubFloor = Boolean(subFloor)

  return (
    <div
      style={{ transitionDuration: `${FADE_MS}ms` }}
      className={`absolute top-14 right-2 z-10 w-72 rounded-2xl border border-amber-300/90 dark:border-amber-500/45 bg-amber-50/95 dark:bg-slate-900/95 backdrop-blur-md p-3 shadow-lg dark:shadow-2xl space-y-2.5 transition-[opacity,transform] ease-out motion-reduce:transition-none ${
        visible
          ? 'pointer-events-auto opacity-100 translate-y-0'
          : 'pointer-events-none opacity-0 -translate-y-2'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-white dark:text-slate-950 shadow-2xs">
            {isSubFloor ? (
              <Layers className="h-3.5 w-3.5" />
            ) : (
              <BrickWall className="h-3.5 w-3.5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
              <span className="text-xs font-bold text-amber-950 dark:text-amber-200 truncate">
                {isSubFloor ? subFloor.name : wall.name}
              </span>
            </div>
            <div className="mt-0.5 text-[10px] leading-snug text-amber-800/80 dark:text-amber-300/80">
              {isSubFloor
                ? `${Math.round(computePolygonArea(subFloor.points))} m² · Drag to move · Pick a Floor material on the right`
                : `${getWallLength(wall).toFixed(1)}m length · Drag to move · Pick a Wall material on the right`}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() =>
              isSubFloor ? onDeleteSubFloor?.(subFloor.id) : onDeleteWall?.(wall.id)
            }
            title="Delete selected element"
            aria-label="Delete selected element"
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 transition cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onClose?.()}
            title="Back to main space"
            aria-label="Back to main space"
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-amber-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isSubFloor && (
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-amber-200/70 dark:border-amber-500/20">
          <span className="text-[10px] font-semibold text-amber-900/80 dark:text-amber-300/90">
            Elevation (cm)
          </span>
          <DraftNumberInput
            key={subFloor.id}
            min={2}
            max={60}
            step={1}
            value={Math.round((subFloor.elevation ?? 0.06) * 100)}
            onCommit={(cm) => onUpdateSubFloor?.(subFloor.id, { elevation: cm / 100 })}
            className="w-20 rounded-md border border-amber-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
          />
        </div>
      )}

      {!isSubFloor && wall && (
        <div className="grid grid-cols-2 gap-2 pt-0 border-t border-amber-200/70 dark:border-amber-500/20">
          <label className="block">
            <span className="text-[10px] font-semibold text-amber-900/80 dark:text-amber-300/90">
              Height (m)
            </span>
            <DraftNumberInput
              key={`h-${wall.id}`}
              min={0.5}
              max={8}
              step={0.1}
              value={wall.height ?? 3.0}
              onCommit={(h) => onUpdateWall?.(wall.id, { height: h })}
              className="mt-1 w-full rounded-md border border-amber-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-semibold text-amber-900/80 dark:text-amber-300/90">
              Thickness (cm)
            </span>
            <DraftNumberInput
              key={`t-${wall.id}`}
              min={4}
              max={80}
              step={1}
              value={Math.round((wall.thickness ?? 0.16) * 100)}
              onCommit={(cm) => onUpdateWall?.(wall.id, { thickness: cm / 100 })}
              className="mt-1 w-full rounded-md border border-amber-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
            />
          </label>
        </div>
      )}
    </div>
  )
}
