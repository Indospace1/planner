import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { LayoutGrid, Maximize2, Package, Sparkles } from 'lucide-react'
import { computePolygonArea } from '../utils/spaceUtils'
import { findFloorMaterial } from '../utils/surfaceMaterials'
import { getItemFinishSummary } from '../utils/materialUtils'
import AiRenderModal from './AiRenderModal'
import { cycleWallsView, WallsViewButton } from './WallsView'
import { EDGE_KINDS, isSolidWall, shellBounds, wallCutouts, wallLength } from '../utils/zoneShell'

const ZonePlan3D = lazy(() => import('./ZonePlan3D'))

// Whole-zone floor plan: every sub-space drawn in place, seen from above, with the products placed in it.
// Shown when a zone (a space with sub-spaces) is selected in the sidebar. Click a room to open it.
//
// Positions: an imported floor plan stores each room's center in the drawing as planX / planZ (meters).
// Sub-spaces without one (made by hand, or imported before positions were saved) are laid out in rows
// beside the rest, and a note says the layout is arranged rather than real.
// Walls, doors and windows come from zone.shell (saved by Import Floorplan); hand-made zones have none.

const GAP = 1 // meters between auto-arranged rooms
const PAD = 1.2 // meters of margin around the plan
const r1 = (v) => Math.round(v * 10) / 10

const outlineOf = (s) =>
  s.floorPolygon?.length >= 3
    ? s.floorPolygon
    : [[-s.width / 2, -s.depth / 2], [s.width / 2, -s.depth / 2], [s.width / 2, s.depth / 2], [-s.width / 2, s.depth / 2]]

const areaOf = (s) => (s.floorPolygon?.length >= 3 ? computePolygonArea(s.floorPolygon) : s.width * s.depth)

// Rooms with a saved position keep it; the others are packed in rows to the right of them.
function layoutRooms(subSpaces) {
  const placed = []
  const loose = []
  for (const s of subSpaces) {
    if (Number.isFinite(s.planX) && Number.isFinite(s.planZ)) placed.push({ space: s, cx: s.planX, cz: s.planZ })
    else loose.push(s)
  }
  if (loose.length) {
    let startX = 0, startZ = 0
    if (placed.length) {
      startX = Math.max(...placed.map((p) => p.cx + p.space.width / 2)) + GAP * 2
      startZ = Math.min(...placed.map((p) => p.cz - p.space.depth / 2))
    }
    const total = loose.reduce((n, s) => n + s.width * s.depth, 0)
    const rowLimit = Math.max(Math.sqrt(total) * 1.6, ...loose.map((s) => s.width))
    let x = 0, z = 0, rowDepth = 0
    for (const s of loose) {
      if (x > 0 && x + s.width > rowLimit) { x = 0; z += rowDepth + GAP; rowDepth = 0 }
      placed.push({ space: s, cx: startX + x + s.width / 2, cz: startZ + z + s.depth / 2, auto: true })
      x += s.width + GAP
      rowDepth = Math.max(rowDepth, s.depth)
    }
  }
  return placed
}

// A wall as drawable pieces in drawing meters: solid runs between openings, and the openings themselves.
function wallPieces(shell, wi) {
  const w = shell.walls[wi]
  const len = wallLength(w)
  if (len < 0.05) return { runs: [], gaps: [] }
  const ux = (w.b.x - w.a.x) / len, uz = (w.b.y - w.a.y) / len
  const at = (d) => [w.a.x + ux * d, w.a.y + uz * d]
  if (!isSolidWall(w)) return { runs: [[at(0), at(len)]], gaps: [], edge: true }
  const cut = wallCutouts(shell, wi, 10)
  const runs = []
  const gaps = []
  let from = 0
  for (const k of cut) {
    if (k.c - k.half > from) runs.push([at(from), at(k.c - k.half)])
    gaps.push({ type: k.type, a: at(k.c - k.half), b: at(k.c + k.half), width: k.half * 2, ux, uz })
    from = k.c + k.half
  }
  if (from < len) runs.push([at(from), at(len)])
  return { runs, gaps }
}

export default function ZoneOverview({ zone, projectName, productsMap = {}, isDark, onSelectSpace, hotkeysEnabled = true }) {
  const [hoverId, setHoverId] = useState(null)
  const [mode, setMode] = useState('2d') // '2d' | '3d'
  const [isRenderOpen, setIsRenderOpen] = useState(false)
  const captureRef = useRef(null)
  const subs = zone?.subSpaces || []

  // M switches 2D / 3D, like the room view.
  useEffect(() => {
    if (!hotkeysEnabled) return undefined
    const onKey = (e) => {
      const tag = e.target?.tagName?.toUpperCase()
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      if (e.key.toLowerCase() === 'm') setMode((m) => (m === '3d' ? '2d' : '3d'))
      if (e.key.toLowerCase() === 'h') cycleWallsView()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hotkeysEnabled])
  const shell = zone?.shell?.walls?.length ? zone.shell : null

  const rooms = useMemo(() => layoutRooms(subs), [subs])

  const view = useMemo(() => {
    if (!rooms.length) return null
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
    for (const r of rooms) {
      for (const [px, pz] of outlineOf(r.space)) {
        x0 = Math.min(x0, r.cx + px); x1 = Math.max(x1, r.cx + px)
        z0 = Math.min(z0, r.cz + pz); z1 = Math.max(z1, r.cz + pz)
      }
    }
    const sb = shellBounds(shell)
    if (sb) { x0 = Math.min(x0, sb.x0); z0 = Math.min(z0, sb.z0); x1 = Math.max(x1, sb.x1); z1 = Math.max(z1, sb.z1) }
    return { x: x0 - PAD, z: z0 - PAD, w: x1 - x0 + PAD * 2, d: z1 - z0 + PAD * 2, spanW: x1 - x0, spanD: z1 - z0, x0, z0, x1, z1 }
  }, [rooms, shell])

  const walls = useMemo(() => (shell ? shell.walls.map((w, wi) => ({ w, ...wallPieces(shell, wi) })) : []), [shell])

  const totalArea = subs.reduce((n, s) => n + areaOf(s) * (s.multiplier || 1), 0)
  const totalItems = subs.reduce((n, s) => n + (s.items?.length || 0), 0)
  const arranged = rooms.some((r) => r.auto)

  // Text and strokes are sized in meters, scaled to the plan so labels stay readable at any size.
  const unit = view ? Math.max(view.w, view.d) / 60 : 1
  const ink = isDark ? '#e2e8f0' : '#1e293b'
  const muted = isDark ? '#94a3b8' : '#64748b'
  const stroke = isDark ? '#cbd5e1' : '#334155'
  const halo = isDark ? '#0f172a' : '#ffffff'

  return (
    <div className="relative flex min-w-0 flex-1 flex-col bg-slate-100 dark:bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 px-5 py-3 backdrop-blur">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <LayoutGrid className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <h2 className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">{zone.name}</h2>
            <span className="rounded-full bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
              Full floor plan
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {subs.length} {subs.length === 1 ? 'space' : 'spaces'} · {Math.round(totalArea)} m²
            {view ? ` · ${r1(view.spanW)} × ${r1(view.spanD)} m overall` : ''} · {totalItems} {totalItems === 1 ? 'item' : 'items'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="hidden items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 xl:flex">
            <Maximize2 className="h-3.5 w-3.5" />
            Click a space to open and furnish it
          </p>
          {mode === '3d' && shell && (
            <WallsViewButton className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white" />
          )}
          {view && (
            <button
              type="button"
              onClick={() => setIsRenderOpen(true)}
              disabled={mode !== '3d'}
              title={mode === '3d' ? 'Generate a photorealistic render of this view' : 'Switch to 3D to render'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Render
            </button>
          )}
          <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5" role="group" aria-label="View">
            {['2d', '3d'].map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase transition cursor-pointer ${
                  mode === m
                    ? 'bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      {arranged && (
        <div className="border-b border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 px-5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
          {rooms.every((r) => r.auto)
            ? 'These spaces have no position in a drawing, so they are arranged side by side, not as built. Re-import the drawing to see them as built.'
            : 'Spaces added by hand have no position in the drawing, so they are shown to the right of the plan.'}
        </div>
      )}

      <div className={`relative min-h-0 flex-1 ${mode === '3d' ? '' : 'p-4'}`}>
        {view && mode === '3d' ? (
          <Suspense fallback={<div className="flex h-full items-center justify-center text-xs text-slate-500 dark:text-slate-400">Loading 3D view…</div>}>
            <ZonePlan3D
              rooms={rooms}
              shell={shell}
              bounds={{ x0: view.x0, z0: view.z0, x1: view.x1, z1: view.z1, w: view.spanW, d: view.spanD }}
              productsMap={productsMap}
              isDark={isDark}
              onSelectSpace={onSelectSpace}
              captureRef={captureRef}
            />
          </Suspense>
        ) : !view ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-500 dark:text-slate-400">
            No spaces in this zone yet. Add one with + in the sidebar.
          </div>
        ) : (
          <svg
            viewBox={`${view.x} ${view.z} ${view.w} ${view.d}`}
            className="h-full w-full"
            role="group"
            aria-label={`Floor plan of ${zone.name} with ${subs.length} spaces`}
          >
            {rooms.map(({ space: s, cx, cz }) => {
              const mat = findFloorMaterial(s.floorMaterial)
              const pts = outlineOf(s).map(([x, z]) => `${cx + x},${cz + z}`).join(' ')
              const hot = hoverId === s.id
              const items = s.items || []
              const label = Math.min(unit * 1.5, s.width / 7, s.depth / 2.6)
              return (
                <g
                  key={s.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Open ${s.name}, ${Math.round(areaOf(s))} square meters, ${items.length} items`}
                  className="cursor-pointer outline-none"
                  onClick={() => onSelectSpace(s.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectSpace(s.id) }
                  }}
                  onMouseEnter={() => setHoverId(s.id)}
                  onMouseLeave={() => setHoverId(null)}
                  onFocus={() => setHoverId(s.id)}
                  onBlur={() => setHoverId(null)}
                >
                  <polygon
                    points={pts}
                    fill={mat?.color || '#e2e8f0'}
                    fillOpacity={hot ? 1 : 0.85}
                    stroke={hot ? '#f59e0b' : stroke}
                    strokeWidth={hot ? unit * 0.35 : unit * 0.18}
                    strokeLinejoin="round"
                  />
                  {items.map((it) => {
                    const dims = productsMap[it.productId]?.dimensions || {}
                    const w = dims.width || 0.8, d = dims.depth || 0.8
                    const deg = (-(it.rotation || 0) * 180) / Math.PI
                    return (
                      <rect
                        key={it.instanceId}
                        x={-w / 2}
                        y={-d / 2}
                        width={w}
                        height={d}
                        rx={Math.min(w, d) * 0.12}
                        transform={`translate(${cx + (it.x || 0)} ${cz + (it.z || 0)}) rotate(${deg})`}
                        fill={halo}
                        fillOpacity={0.85}
                        stroke={isDark ? '#fbbf24' : '#b45309'}
                        strokeWidth={unit * 0.12}
                        pointerEvents="none"
                      />
                    )
                  })}
                  <g pointerEvents="none" textAnchor="middle" style={{ paintOrder: 'stroke' }}>
                    <text x={cx} y={cz - label * 0.2} fontSize={label} fontWeight="700" fill={ink} stroke={halo} strokeWidth={label * 0.18}>
                      {s.name.length > 22 ? `${s.name.slice(0, 21)}…` : s.name}
                    </text>
                    <text x={cx} y={cz + label * 1.05} fontSize={label * 0.78} fill={muted} stroke={halo} strokeWidth={label * 0.14}>
                      {`${Math.round(areaOf(s))} m²${s.multiplier > 1 ? ` · ×${s.multiplier}` : ''}${items.length ? ` · ${items.length} items` : ''}`}
                    </text>
                  </g>
                </g>
              )
            })}

            {/* Walls with door swings and windows, drawn over the floors */}
            <g pointerEvents="none">
              {walls.map(({ w, runs, gaps, edge }, wi) => (
                <g key={wi}>
                  {runs.map(([a, b], ri) => (
                    <line
                      key={ri}
                      x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
                      stroke={edge ? (EDGE_KINDS[w.kind]?.color || muted) : stroke}
                      strokeWidth={edge ? unit * 0.25 : Math.max(w.thickness || 0.15, unit * 0.3)}
                      strokeDasharray={edge ? `${unit * 1.2} ${unit * 0.8}` : undefined}
                      strokeLinecap="square"
                    />
                  ))}
                  {gaps.map((g, gi) => {
                    if (g.type === 'window') {
                      const T = (w.thickness || 0.15) / 2, nx = -g.uz * T, nz = g.ux * T
                      return (
                        <g key={gi} stroke={stroke} strokeWidth={unit * 0.1}>
                          <line x1={g.a[0] + nx} y1={g.a[1] + nz} x2={g.b[0] + nx} y2={g.b[1] + nz} />
                          <line x1={g.a[0] - nx} y1={g.a[1] - nz} x2={g.b[0] - nx} y2={g.b[1] - nz} />
                          <line x1={g.a[0]} y1={g.a[1]} x2={g.b[0]} y2={g.b[1]} stroke="#38bdf8" strokeWidth={unit * 0.14} />
                        </g>
                      )
                    }
                    // Door: leaf drawn open at 90 degrees from the hinge (start of the gap), with its swing arc.
                    const r = g.width, nx = -g.uz, nz = g.ux
                    const tip = [g.a[0] + nx * r, g.a[1] + nz * r]
                    return (
                      <g key={gi} fill="none" stroke={stroke} strokeWidth={unit * 0.1}>
                        <line x1={g.a[0]} y1={g.a[1]} x2={tip[0]} y2={tip[1]} strokeWidth={unit * 0.16} />
                        <path d={`M ${tip[0]} ${tip[1]} A ${r} ${r} 0 0 0 ${g.b[0]} ${g.b[1]}`} strokeDasharray={`${unit * 0.4} ${unit * 0.3}`} />
                      </g>
                    )
                  })}
                </g>
              ))}
            </g>
          </svg>
        )}
      </div>

      {view && mode === '2d' && totalItems > 0 && (
        <div className="pointer-events-none absolute bottom-5 left-5 flex items-center gap-1.5 rounded-lg bg-white/90 dark:bg-slate-900/90 px-2.5 py-1.5 text-[10px] text-slate-500 dark:text-slate-400 shadow-sm">
          <Package className="h-3 w-3 text-amber-600 dark:text-amber-400" />
          Outlined shapes are placed products
        </div>
      )}
      <AiRenderModal
        isOpen={isRenderOpen}
        onClose={() => setIsRenderOpen(false)}
        capture={() => captureRef.current?.() || null}
        scene={() => describeZoneForRender({ projectName, zone, shell, productsMap })}
      />
    </div>
  )
}

// Text that tells the render model what is in the picture: the zone, each room with its floor, every product
// with its finish, and the walls.
function describeZoneForRender({ projectName, zone, shell, productsMap }) {
  const subs = zone?.subSpaces || []
  const counts = new Map()
  let pieces = 0
  for (const s of subs) {
    for (const item of s.items || []) {
      const product = productsMap[item.productId]
      if (!product) continue
      pieces++
      const label = `${product.name} (${getItemFinishSummary(item, product)}) in ${s.name}`
      counts.set(label, (counts.get(label) || 0) + 1)
    }
  }
  const products = [...counts].map(([label, n]) => (n > 1 ? `${n}x ${label}` : label))
  const rooms = subs.map((s) => `${s.name} (${findFloorMaterial(s.floorMaterial)?.name || s.floorMaterial} floor)`)
  const doors = (shell?.openings || []).filter((o) => o.type !== 'window').length
  const windows = (shell?.openings || []).length - doors
  const summary = [
    projectName ? `Project "${projectName}"` : '',
    `Full floor plan of "${zone?.name}" with ${subs.length} spaces`,
    pieces ? `${pieces} placed furniture pieces` : '',
  ].filter(Boolean).join('. ')
  const materials = [
    rooms.length ? `Spaces: ${rooms.join(', ')}` : '',
    products.length ? `Products & finishes: ${products.join(' | ')}` : '',
    shell?.walls?.length
      ? `Walls: white plaster, ${shell.wallHeight || 2.7} m high${doors ? `, ${doors} doors` : ''}${windows ? `, ${windows} windows` : ''}`
      : '',
  ].filter(Boolean).join(String.fromCharCode(10))
  const fileName = [projectName, zone?.name].filter(Boolean).join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
  return { summary, materials, fileName }
}
