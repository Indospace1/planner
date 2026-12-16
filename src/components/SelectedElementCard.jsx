import React, { useEffect, useState } from 'react'
import { BrickWall, Layers, Trash2, X } from 'lucide-react'
import { computePolygonArea } from '../utils/spaceUtils'
import {
  feetToMeters,
  formatArea,
  formatLengthWithUnit,
  inchesToMeters,
  isImperial,
  metersToFeet,
  metersToInches,
  useDimensionPrefs,
} from '../utils/units'

const FADE_MS = 200

function getWallSegments(wall) {
  const pts = wall?.points || []
  const segs = []
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
    if (len >= 0.005) segs.push(len)
  }
  return segs
}

// A floor's points form a closed polygon: include the edge from the last point back to the first.
function getFloorSegments(subFloor) {
  const pts = subFloor?.points || []
  if (pts.length < 2) return []
  return getWallSegments({ points: [...pts, pts[0]] })
}

// Total length plus, when there is more than one, each side's length.
function LengthSection({ label, segs, unit }) {
  if (!segs.length) return null
  const total = segs.reduce((s, l) => s + l, 0)
  return (
    <div className="pt-2 border-t border-amber-200/70 dark:border-amber-500/20">
      <div className="flex items-baseline justify-between">
        <span className="text-[10px] font-semibold text-amber-900/80 dark:text-amber-300/90">{label}</span>
        <span className="text-[11px] font-bold text-slate-900 dark:text-slate-100">{formatLengthWithUnit(total, unit)}</span>
      </div>
      {segs.length > 1 && (
        <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 max-h-28 overflow-y-auto">
          {segs.map((len, i) => (
            <div key={i} className="flex items-baseline justify-between text-[10px]">
              <span className="text-amber-800/70 dark:text-amber-300/70">Side {i + 1}</span>
              <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-200">{formatLengthWithUnit(len, unit)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function getWallLength(wall) {
  return getWallSegments(wall).reduce((s, l) => s + l, 0)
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

  const { unit } = useDimensionPrefs()
  const imperial = isImperial(unit)
  const r = (v, d) => Number(v.toFixed(d))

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
                ? `${formatArea(computePolygonArea(subFloor.points), unit)} · Drag to move · Pick a Floor material on the right`
                : `${formatLengthWithUnit(getWallLength(wall), unit)} length · Drag to move · Pick a Wall material on the right`}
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
            Elevation ({imperial ? 'in' : 'cm'})
          </span>
          <DraftNumberInput
            key={`${subFloor.id}-${imperial}`}
            min={imperial ? 0.75 : 2}
            max={imperial ? 23.5 : 60}
            step={imperial ? 0.25 : 1}
            value={imperial ? r(metersToInches(subFloor.elevation ?? 0.06), 2) : Math.round((subFloor.elevation ?? 0.06) * 100)}
            onCommit={(v) => onUpdateSubFloor?.(subFloor.id, { elevation: imperial ? r(inchesToMeters(v), 4) : v / 100 })}
            className="w-20 rounded-md border border-amber-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
          />
        </div>
      )}

      {!isSubFloor && wall && (
        <div className="grid grid-cols-2 gap-2 pt-0 border-t border-amber-200/70 dark:border-amber-500/20">
          <label className="block">
            <span className="text-[10px] font-semibold text-amber-900/80 dark:text-amber-300/90">
              Height ({imperial ? 'ft' : 'm'})
            </span>
            <DraftNumberInput
              key={`h-${wall.id}-${imperial}`}
              min={imperial ? 1.7 : 0.5}
              max={imperial ? 26.2 : 8}
              step={imperial ? 0.25 : 0.1}
              value={imperial ? r(metersToFeet(wall.height ?? 3.0), 2) : wall.height ?? 3.0}
              onCommit={(h) => onUpdateWall?.(wall.id, { height: imperial ? r(feetToMeters(h), 4) : h })}
              className="mt-1 w-full rounded-md border border-amber-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-semibold text-amber-900/80 dark:text-amber-300/90">
              Thickness ({imperial ? 'in' : 'cm'})
            </span>
            <DraftNumberInput
              key={`t-${wall.id}-${imperial}`}
              min={imperial ? 1.5 : 4}
              max={imperial ? 31.5 : 80}
              step={imperial ? 0.25 : 1}
              value={imperial ? r(metersToInches(wall.thickness ?? 0.16), 2) : Math.round((wall.thickness ?? 0.16) * 100)}
              onCommit={(v) => onUpdateWall?.(wall.id, { thickness: imperial ? r(inchesToMeters(v), 4) : v / 100 })}
              className="mt-1 w-full rounded-md border border-amber-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
            />
          </label>
        </div>
      )}

      {!isSubFloor && wall && <LengthSection label="Length" segs={getWallSegments(wall)} unit={unit} />}
      {isSubFloor && <LengthSection label="Perimeter" segs={getFloorSegments(subFloor)} unit={unit} />}
    </div>
  )
}
