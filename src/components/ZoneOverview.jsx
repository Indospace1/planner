import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { LayoutGrid, ImagePlus, Maximize2 } from 'lucide-react'
import { computePolygonArea } from '../utils/spaceUtils'
import { findFloorMaterial } from '../utils/surfaceMaterials'
import { getItemFinishSummary } from '../utils/materialUtils'
import AiRenderModal from './AiRenderModal'
import { DrawingOverlayControl, useDrawingOverlay } from './DrawingOverlay'
import { cycleWallsView, WallsViewButton } from './WallsView'
import { shellBounds } from '../utils/zoneShell'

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

export default function ZoneOverview({ zone, projectName, productsMap = {}, isDark, onSelectSpace, hotkeysEnabled = true }) {
  const [mode, setMode] = useState('2d') // '2d' | '3d'
  const [isRenderOpen, setIsRenderOpen] = useState(false)
  const captureRef = useRef(null)
  const [overlay, setOverlay] = useDrawingOverlay(zone?.id)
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

  const totalArea = subs.reduce((n, s) => n + areaOf(s) * (s.multiplier || 1), 0)
  const totalItems = subs.reduce((n, s) => n + (s.items?.length || 0), 0)
  const arranged = rooms.some((r) => r.auto)
  // The original drawing, under the plan; only when every room sits where the drawing put it.
  const drawing = zone?.underlay?.src && !arranged ? zone.underlay : null
  const showDrawing = Boolean(drawing && overlay.show)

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
          {mode === '3d' && (shell || subs.some((s) => s.walls?.length)) && (
            <WallsViewButton className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white" />
          )}
          {view && drawing && (
            <DrawingOverlayControl
              overlay={overlay}
              onChange={setOverlay}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px]"
            />
          )}
          {view && (
            <button
              type="button"
              onClick={() => setIsRenderOpen(true)}
              disabled={mode !== '3d'}
              title={mode === '3d' ? 'Generate a photorealistic render of this view' : 'Switch to 3D to render'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ImagePlus className="h-3.5 w-3.5" />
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
            ? "These spaces weren't placed from a floor plan, so they're shown side by side. Import the plan again to see the real layout."
            : "Spaces you added by hand aren't on the floor plan, so they're shown to its right."}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {view ? (
          <Suspense fallback={<div className="flex h-full items-center justify-center text-xs text-slate-500 dark:text-slate-400">Loading view…</div>}>
            <ZonePlan3D
              rooms={rooms}
              shell={shell}
              bounds={{ x0: view.x0, z0: view.z0, x1: view.x1, z1: view.z1, w: view.spanW, d: view.spanD }}
              productsMap={productsMap}
              isDark={isDark}
              onSelectSpace={onSelectSpace}
              captureRef={captureRef}
              drawing={showDrawing ? drawing : null}
              drawingOpacity={overlay.opacity}
              topView={mode === '2d'}
            />
          </Suspense>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-slate-500 dark:text-slate-400">
            No spaces in this zone yet. Add one with + in the sidebar.
          </div>
        )}
      </div>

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
  const hasWalls = Boolean(shell?.walls?.length) || subs.some((s) => s.walls?.length)
  return { summary, materials, fileName, hasWalls }
}
