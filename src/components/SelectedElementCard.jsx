import React, { useEffect, useState } from 'react'
import { AppWindow, BrickWall, Columns2, DoorOpen, FlipHorizontal2, Layers, Plus, Trash2, X } from 'lucide-react'
import { computePolygonArea } from '../utils/spaceUtils'
import { OPENING, OPENING_TYPES, openingCutout, openingType } from '../utils/zoneShell'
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

// The wall's own index of the i-th listed side (getWallSegments leaves out sides with no length).
function sideIndex(wall, i) {
  const pts = wall.points
  let n = -1
  for (let k = 0; k < pts.length - 1; k++) {
    if (Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) >= 0.005 && ++n === i) return k
  }
  return -1
}

// A floor's points form a closed polygon: include the edge from the last point back to the first.
function getFloorSegments(subFloor) {
  const pts = subFloor?.points || []
  if (pts.length < 2) return []
  return getWallSegments({ points: [...pts, pts[0]] })
}

// Total length plus, when there is more than one, each side's length. With onDeleteSide each side also gets a delete
// button, and onHoverSide(index | null) lets the plan show which side a row is.
function LengthSection({ label, segs, unit, onDeleteSide, onHoverSide }) {
  if (!segs.length) return null
  const total = segs.reduce((s, l) => s + l, 0)
  return (
    <div className="pt-2 border-t border-amber-200/70">
      <div className="flex items-baseline justify-between">
        <span className="text-[10px] font-semibold text-amber-900/80">{label}</span>
        <span className="text-[11px] font-bold text-slate-900">{formatLengthWithUnit(total, unit)}</span>
      </div>
      {segs.length > 1 && (
        <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 max-h-28 overflow-y-auto">
          {segs.map((len, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-1 text-[10px]"
              onPointerEnter={onHoverSide && (() => onHoverSide(i))}
              onPointerLeave={onHoverSide && (() => onHoverSide(null))}
            >
              <span className="text-amber-800/70">Side {i + 1}</span>
              <span className="ml-auto font-semibold tabular-nums text-slate-700">{formatLengthWithUnit(len, unit)}</span>
              {onDeleteSide && (
                <button
                  type="button"
                  onClick={() => { onHoverSide?.(null); onDeleteSide(i) }}
                  onFocus={() => onHoverSide?.(i)}
                  onBlur={() => onHoverSide?.(null)}
                  title={`Delete side ${i + 1}, with its doors and windows`}
                  aria-label={`Delete side ${i + 1}`}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const OPENING_ICONS = { door: DoorOpen, window: AppWindow, sliding: Columns2, slidingWindow: Columns2 }
const EDGE_GAP = 0.15 // m kept clear at each end of a wall side (corners)

// Where a new opening of the given width fits on the wall: the side with the widest free stretch, centred in it.
// Returns { seg, t, width } (width shrunk to fit, at least 0.5 m) or null when no side has room.
function placeOpening(wall, width) {
  const pts = wall.points || []
  const H = wall.height ?? 3.0
  let best = null
  for (let seg = 0; seg + 1 < pts.length; seg++) {
    const len = Math.hypot(pts[seg + 1][0] - pts[seg][0], pts[seg + 1][1] - pts[seg][1])
    if (len < 0.6) continue
    const taken = (wall.openings || [])
      .filter((o) => (o.seg | 0) === seg)
      .map((o) => openingCutout(o, len, H))
      .filter(Boolean)
      .map((k) => [k.c - k.half, k.c + k.half])
      .sort((a, b) => a[0] - b[0])
    let from = EDGE_GAP
    for (const [lo, hi] of [...taken, [len - EDGE_GAP, len]]) {
      const gap = lo - from - 0.1
      if (gap > 0 && (!best || gap > best.gap)) best = { seg, len, gap, mid: (from + lo) / 2 }
      from = Math.max(from, hi)
    }
  }
  if (!best || best.gap < 0.5) return null
  const w = Math.min(width, best.gap)
  return { seg: best.seg, t: Number((best.mid / best.len).toFixed(4)), width: Number(w.toFixed(3)) }
}

// Doors and windows on the selected wall: add one of each kind, change its kind or width, flip a door's swing,
// remove it. Each change is one wall update (one undo step); drag the blue dot on the wall to slide one along it.
function OpeningsSection({ wall, onUpdateWall, imperial, r }) {
  const [notice, setNotice] = useState(null)
  const openings = wall.openings || []
  const set = (next) => onUpdateWall?.(wall.id, { openings: next })
  const add = (type) => {
    const spec = OPENING[type]
    const at = placeOpening(wall, spec.width)
    if (!at) { setNotice('No free space left on this wall.'); return }
    setNotice(at.width < spec.width - 0.001 ? `Made narrower to fit: ${Math.round(at.width * 100)} cm.` : null)
    set([...openings, { ...at, type }])
  }
  const update = (i, patch) => set(openings.map((o, j) => (j === i ? { ...o, ...patch } : o)))
  const remove = (i) => { setNotice(null); set(openings.filter((_, j) => j !== i)) }
  const field = 'rounded-md border border-amber-300/80 bg-white px-1.5 py-1 text-[11px] font-semibold text-slate-900 focus:border-amber-500 focus:outline-none'

  return (
    <div className="pt-2 border-t border-amber-200/70 space-y-1.5">
      <span className="text-[10px] font-semibold text-amber-900/80">Doors &amp; windows</span>
      <div className="grid grid-cols-2 gap-1">
        {OPENING_TYPES.map((type) => {
          const Icon = OPENING_ICONS[type]
          return (
            <button
              key={type}
              type="button"
              onClick={() => add(type)}
              className="inline-flex items-center gap-1 rounded-md border border-amber-300/80 bg-white px-1.5 py-1 text-[10px] font-semibold text-amber-950 hover:bg-amber-100 transition cursor-pointer"
            >
              <Plus className="h-3 w-3 shrink-0" />
              <Icon className="h-3 w-3 shrink-0" />
              <span className="truncate">{OPENING[type].label}</span>
            </button>
          )
        })}
      </div>
      {notice && <div className="text-[10px] text-amber-800">{notice}</div>}
      {openings.length > 0 && (
        <div className="space-y-1 max-h-40 overflow-y-auto">
          {openings.map((o, i) => {
            const type = openingType(o.type)
            const width = o.width || OPENING[type].width
            return (
              <div key={i} className="flex items-center gap-1">
                <select
                  value={type}
                  onChange={(e) => update(i, { type: e.target.value, width: OPENING[e.target.value].width })}
                  aria-label="Opening type"
                  className={`${field} min-w-0 flex-1`}
                >
                  {OPENING_TYPES.map((t) => <option key={t} value={t}>{OPENING[t].label}</option>)}
                </select>
                <DraftNumberInput
                  key={`w-${wall.id}-${i}-${type}-${imperial}`}
                  min={imperial ? 16 : 40}
                  max={imperial ? 236 : 600}
                  step={imperial ? 0.5 : 1}
                  value={imperial ? r(metersToInches(width), 1) : Math.round(width * 100)}
                  onCommit={(v) => update(i, { width: imperial ? r(inchesToMeters(v), 4) : v / 100 })}
                  className={`${field} w-14`}
                />
                <span className="text-[10px] text-amber-800/70">{imperial ? 'in' : 'cm'}</span>
                {type === 'door' && (
                  <button
                    type="button"
                    onClick={() => update(i, { flip: !o.flip })}
                    title="Flip the door's swing"
                    aria-label="Flip the door's swing"
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-amber-200 bg-white hover:bg-amber-100 text-amber-900 transition cursor-pointer"
                  >
                    <FlipHorizontal2 className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => remove(i)}
                  title="Remove"
                  aria-label={`Remove ${OPENING[type].label.toLowerCase()}`}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 transition cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )
          })}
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
  onDeleteWallSide,
  onHoverWallSide,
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
      className={`absolute top-14 right-2 z-10 w-72 rounded-2xl border border-amber-300/90 bg-amber-50/95 backdrop-blur-md p-3 shadow-lg space-y-2.5 transition-[opacity,transform] ease-out motion-reduce:transition-none ${
        visible
          ? 'pointer-events-auto opacity-100 translate-y-0'
          : 'pointer-events-none opacity-0 -translate-y-2'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-white shadow-2xs">
            {isSubFloor ? (
              <Layers className="h-3.5 w-3.5" />
            ) : (
              <BrickWall className="h-3.5 w-3.5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
              <span className="text-xs font-bold text-amber-950 truncate">
                {isSubFloor ? subFloor.name : wall.name}
              </span>
            </div>
            <div className="mt-0.5 text-[10px] leading-snug text-amber-800/80">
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
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 transition cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onClose?.()}
            title="Back to main space"
            aria-label="Back to main space"
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-amber-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-900 transition cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isSubFloor && (
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-amber-200/70">
          <span className="text-[10px] font-semibold text-amber-900/80">
            Elevation ({imperial ? 'in' : 'cm'})
          </span>
          <DraftNumberInput
            key={`${subFloor.id}-${imperial}`}
            min={imperial ? 0.75 : 2}
            max={imperial ? 23.5 : 60}
            step={imperial ? 0.25 : 1}
            value={imperial ? r(metersToInches(subFloor.elevation ?? 0.06), 2) : Math.round((subFloor.elevation ?? 0.06) * 100)}
            onCommit={(v) => onUpdateSubFloor?.(subFloor.id, { elevation: imperial ? r(inchesToMeters(v), 4) : v / 100 })}
            className="w-20 rounded-md border border-amber-300/80 bg-white px-2 py-1 text-[11px] font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
          />
        </div>
      )}

      {!isSubFloor && wall && (
        <div className="grid grid-cols-2 gap-2 pt-0 border-t border-amber-200/70">
          <label className="block">
            <span className="text-[10px] font-semibold text-amber-900/80">
              Height ({imperial ? 'ft' : 'm'})
            </span>
            <DraftNumberInput
              key={`h-${wall.id}-${imperial}`}
              min={imperial ? 1.7 : 0.5}
              max={imperial ? 26.2 : 8}
              step={imperial ? 0.25 : 0.1}
              value={imperial ? r(metersToFeet(wall.height ?? 3.0), 2) : wall.height ?? 3.0}
              onCommit={(h) => onUpdateWall?.(wall.id, { height: imperial ? r(feetToMeters(h), 4) : h })}
              className="mt-1 w-full rounded-md border border-amber-300/80 bg-white px-2 py-1 text-[11px] font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-semibold text-amber-900/80">
              Thickness ({imperial ? 'in' : 'cm'})
            </span>
            <DraftNumberInput
              key={`t-${wall.id}-${imperial}`}
              min={imperial ? 1.5 : 4}
              max={imperial ? 31.5 : 80}
              step={imperial ? 0.25 : 1}
              value={imperial ? r(metersToInches(wall.thickness ?? 0.16), 2) : Math.round((wall.thickness ?? 0.16) * 100)}
              onCommit={(v) => onUpdateWall?.(wall.id, { thickness: imperial ? r(inchesToMeters(v), 4) : v / 100 })}
              className="mt-1 w-full rounded-md border border-amber-300/80 bg-white px-2 py-1 text-[11px] font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </label>
        </div>
      )}

      {!isSubFloor && wall && <OpeningsSection key={wall.id} wall={wall} onUpdateWall={onUpdateWall} imperial={imperial} r={r} />}
      {!isSubFloor && wall && (
        <LengthSection
          label="Length"
          segs={getWallSegments(wall)}
          unit={unit}
          onDeleteSide={onDeleteWallSide && ((i) => onDeleteWallSide(wall.id, sideIndex(wall, i)))}
          onHoverSide={onHoverWallSide && ((i) => onHoverWallSide(i === null ? null : { wallId: wall.id, seg: sideIndex(wall, i) }))}
        />
      )}
      {isSubFloor && <LengthSection label="Perimeter" segs={getFloorSegments(subFloor)} unit={unit} />}
    </div>
  )
}
