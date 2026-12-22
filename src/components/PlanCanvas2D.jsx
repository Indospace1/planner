import React, { useEffect, useMemo, useRef } from 'react'
import { chainSides, DIM_COLOR, dimensionScale } from './Dimensions'
import { formatArea, formatLength, useDimensionPrefs } from '../utils/units'
import { findFloorMaterial, findWallMaterial, getSurfaceCanvas } from '../utils/surfaceMaterials'
import { computePolygonArea } from '../utils/spaceUtils'
import { planIcon, planIconKey } from '../utils/planIcons'
import {
  cornerAngle,
  moveOpening,
  pointInPolygon,
  segmentDistance,
  snapPoint,
  snapTargets,
  wallClosed,
  wallMoveSnap,
  wallPieces,
} from '../utils/plan2d'

// The 2D plan: a flat drawing on a canvas, like 2d_floorplan's editor2d.js, instead of the 3D scene seen from
// above. It draws the floor, sub-floors, walls with their doors and windows, every product as a picture of its
// own model seen from above (utils/planIcons.js), dimensions, and the drawing tools; and it does the editing:
// selecting, moving and turning products, moving walls and sub-floors and their points, sliding doors and
// windows, and drawing new walls and floors. Changes go to the same planner callbacks as in 3D, saved once
// when a drag ends (one undo step). Keys (R, arrows, Delete, W, Z, Enter, Esc...) are handled by the planner.
//
// World meters: plan x = world x, plan y (down the screen) = world z. A product's rotation (three.js, about y)
// turns it by -rotation on the screen.

const C = {
    bg: '#eef2f6', gridMinor: '#dfe5ec', gridMajor: '#c3ccd8', wall: '#334155', lowWall: '#64748b', glass: '#38bdf8',
    door: '#9a5b2e', window: '#2b7fc2', footprint: '#e2e8f0', footprintLine: '#94a3b8', subLine: 'rgba(71,85,105,0.45)',
    labelBg: 'rgba(255,255,255,0.85)',
}
const SELECT = '#f59e0b'
const DELETE_SIDE = '#e11d48' // the wall side whose row is under the pointer in the wall card
const OPENING_HANDLE = '#0ea5e9'
const SNAP = '#16a34a'
const FLOOR_EDGE = '#d97706'
const MIN_SCALE = 4
const MAX_SCALE = 600 // px per meter

const ROTATE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
    '<g stroke="white" stroke-width="4.5"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></g>' +
    '<g stroke="#1e293b" stroke-width="2"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></g></svg>'
)}") 12 12, grab`

const r2 = (v) => Number(v.toFixed(2))
const r3 = (v) => Number(v.toFixed(3))

export default function PlanCanvas2D(props) {
  const { space, fitKey } = props
  const canvasRef = useRef(null)
  const { unit, show: showDims } = useDimensionPrefs()
  const view = useRef({ scale: 40, ox: 0, oy: 0, fitted: null })
  const ui = useRef({
    gesture: null, // the drag or press in progress
    hover: null, // drawing: the snapped point under the pointer
    mark: null, // { x, z, kind } where a point snapped
    hoverItem: null,
    pointers: new Map(), // touch: pointerId -> { x, y }
  })
  const pieces = useMemo(() => wallPieces(space?.walls || []), [space?.walls])
  // Everything the drawing and the handlers read, current as of the last render.
  const live = useRef(null)
  live.current = { ...props, unit, showDims, pieces }

  const rafRef = useRef(0)
  const pollRef = useRef(0)
  const paintRef = useRef(null)
  const schedule = useRef(() => {
    if (!rafRef.current) rafRef.current = requestAnimationFrame(() => { rafRef.current = 0; paintRef.current?.() })
  }).current

  // ---------- coordinates ----------
  const toWorld = (sx, sy) => { const v = view.current; return [(sx - v.ox) / v.scale, (sy - v.oy) / v.scale] }
  const toScreen = (x, z) => { const v = view.current; return [v.ox + x * v.scale, v.oy + z * v.scale] }
  const evWorld = (e) => {
    const r = canvasRef.current.getBoundingClientRect()
    return toWorld(e.clientX - r.left, e.clientY - r.top)
  }

  const fit = () => {
    const c = canvasRef.current
    const s = live.current.space
    if (!c || !s || !c.clientWidth) return
    const cw = c.clientWidth, ch = c.clientHeight
    const pts = s.floorPolygon?.length >= 3 ? s.floorPolygon : [[-s.width / 2, -s.depth / 2], [s.width / 2, s.depth / 2]]
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1])
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs)
    const pad = Math.min(140, 0.18 * Math.min(cw, ch))
    const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.min((cw - pad) / Math.max(x1 - x0, 0.5), (ch - pad) / Math.max(z1 - z0, 0.5))))
    Object.assign(view.current, { scale, ox: cw / 2 - ((x0 + x1) / 2) * scale, oy: ch / 2 - ((z0 + z1) / 2) * scale })
    schedule()
  }

  // ---------- derived data, with the drag in progress applied ----------
  function current() {
    const L = live.current
    const s = L.space
    const g = ui.current.gesture
    let walls = s.walls || []
    let subFloors = s.subFloors || []
    let items = s.items || []
    if (g?.kind === 'item' && g.moved) items = items.map((it) => (it.instanceId === g.id ? { ...it, x: g.x, z: g.z } : it))
    else if (g?.kind === 'group' && g.moved) items = items.map((it) => (g.ids.has(it.instanceId) ? { ...it, x: it.x + g.dx, z: it.z + g.dz } : it))
    else if (g?.kind === 'rotate' && g.moved) items = items.map((it) => (it.instanceId === g.id ? { ...it, rotation: g.rot } : it))
    else if (g?.kind === 'wallMove' && g.moved) walls = walls.map((w) => (w.id === g.id ? { ...w, points: w.points.map(([x, z]) => [x + g.dx, z + g.dz]) } : w))
    else if (g?.kind === 'sfMove' && g.moved) subFloors = subFloors.map((sf) => (sf.id === g.id ? { ...sf, points: sf.points.map(([x, z]) => [x + g.dx, z + g.dz]) } : sf))
    else if (g?.kind === 'wallNode' && g.points) walls = walls.map((w) => (w.id === g.id ? { ...w, points: g.points } : w))
    else if (g?.kind === 'sfNode' && g.points) subFloors = subFloors.map((sf) => (sf.id === g.id ? { ...sf, points: g.points } : sf))
    else if (g?.kind === 'opening' && g.walls) walls = g.walls
    const wallsChanged = walls !== (s.walls || [])
    return { walls, subFloors, items, pieces: wallsChanged ? wallPieces(walls) : L.pieces }
  }

  // A product's footprint (from its top picture once there is one, else its catalogue size) and how high it is.
  const budget = { n: 0 }
  let missingIcons = false
  function itemShape(it) {
    const L = live.current
    const product = L.productsMap?.[it.productId]
    if (!product) return null
    const icon = planIcon(planIconKey(it, product), L.itemGroupsRef?.current?.get(it.instanceId), L.glRef?.current, budget)
    if (!icon || icon.stale) missingIcons = true
    const dims = product.dimensions || {}
    const w = icon?.w ?? (Number(dims.width) || 0.6)
    const d = icon?.d ?? (Number(dims.depth) || 0.6)
    const x0 = icon?.x0 ?? -w / 2
    const z0 = icon?.z0 ?? -d / 2
    const top = (Number(it.y) || 0) + (Number(it.lift) || 0) + (icon?.h ?? (Number(dims.height) || 0.5))
    return { it, product, icon, w, d, x0, z0, top, ring: Math.max(w, d, 0.5) * 0.58 }
  }
  // Products drawn lowest first (a rug under a table, a cushion on a sofa), so the last one hit is the top one.
  function shapes(items) {
    const out = []
    for (const it of items) {
      const s = itemShape(it)
      if (s) out.push(s)
    }
    return out.sort((a, b) => a.top - b.top)
  }
  // World point -> the product's own frame (x across, z along its front).
  const toLocal = (s, p) => {
    const rot = s.it.rotation || 0
    const dx = p[0] - s.it.x, dz = p[1] - s.it.z
    // Inverse of: world = (lx cos r + lz sin r, -lx sin r + lz cos r)
    return [dx * Math.cos(rot) - dz * Math.sin(rot), dx * Math.sin(rot) + dz * Math.cos(rot)]
  }
  const inShape = (s, p) => {
    const [lx, lz] = toLocal(s, p)
    return lx >= s.x0 && lx <= s.x0 + s.w && lz >= s.z0 && lz <= s.z0 + s.d
  }

  // ---------- drawing ----------
  let fontFamily = ''
  function paint() {
    const c = canvasRef.current
    const L = live.current
    const s = L.space
    if (!c || !s) return
    const cw = c.clientWidth, ch = c.clientHeight
    if (!cw || !ch) return
    const dpr = c.width / cw
    const g = c.getContext('2d')
    const v = view.current
    if (!fontFamily) fontFamily = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif'
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.fillStyle = C.bg
    g.fillRect(0, 0, cw, ch)

    budget.n = ui.current.gesture ? 1 : 4
    missingIcons = false
    const { walls, subFloors, items, pieces: wp } = current()
    const S = (x, z) => toScreen(x, z)
    const path = (pts, close = true) => {
      g.beginPath()
      pts.forEach(([x, z], i) => { const [px, py] = S(x, z); if (i) g.lineTo(px, py); else g.moveTo(px, py) })
      if (close) g.closePath()
    }

    // Grid
    if (L.showGrid) {
      const [wx0, wz0] = toWorld(0, 0)
      const [wx1, wz1] = toWorld(cw, ch)
      const big = Math.max(s.width, s.depth) > 60
      const lines = (step, color) => {
        if (step * v.scale < 6) return
        g.strokeStyle = color
        g.lineWidth = 1
        g.beginPath()
        for (let x = Math.floor(wx0 / step) * step; x <= wx1; x += step) { const px = Math.round(v.ox + x * v.scale) + 0.5; g.moveTo(px, 0); g.lineTo(px, ch) }
        for (let z = Math.floor(wz0 / step) * step; z <= wz1; z += step) { const py = Math.round(v.oy + z * v.scale) + 0.5; g.moveTo(0, py); g.lineTo(cw, py) }
        g.stroke()
      }
      if (v.scale >= 60) lines(big ? 1 : 0.25, C.gridMinor)
      lines(big ? 5 : 1, v.scale >= 60 ? C.gridMajor : C.gridMinor)
      lines(big ? 20 : 5, C.gridMajor)
    }

    // Floor
    const floorPts = s.floorPolygon?.length >= 3
      ? s.floorPolygon
      : [[-s.width / 2, -s.depth / 2], [s.width / 2, -s.depth / 2], [s.width / 2, s.depth / 2], [-s.width / 2, s.depth / 2]]
    const floorMat = findFloorMaterial(s.floorMaterial, L.floorMaterials)
    path(floorPts)
    setFill(g, floorMat, v, '#DDD5C7')
    g.fill()
    g.globalAlpha = 1

    // The original drawing, over the floor and under everything else (as in 3D)
    const u = L.drawing
    if (u?.src && L.overlay?.show) {
      const img = underlayImage(u.src, schedule)
      if (img) {
        const [px, py] = S(u.x, u.y)
        g.globalAlpha = L.overlay.opacity
        g.drawImage(img, px, py, u.w * v.scale, u.h * v.scale)
        g.globalAlpha = 1
      }
    }

    // Sub-floors
    // A door being dragged onto another wall takes the selection with it.
    const og = ui.current.gesture
    const sel = og?.kind === 'opening' ? { type: 'wall', id: og.id } : L.selectedElement
    for (const sf of subFloors) {
      if ((sf.points || []).length < 3) continue
      path(sf.points)
      setFill(g, findFloorMaterial(sf.material, L.floorMaterials), v, '#A97447')
      g.fill()
      g.globalAlpha = 1
      const isSel = sel?.type === 'subfloor' && sel.id === sf.id
      g.strokeStyle = isSel ? SELECT : C.subLine
      g.lineWidth = isSel ? 2.5 : 1
      g.stroke()
    }
    // Floor edge
    path(floorPts)
    g.strokeStyle = FLOOR_EDGE
    g.globalAlpha = 0.8
    g.lineWidth = 1.6
    g.stroke()
    g.globalAlpha = 1

    // Products
    const shapeList = shapes(items)
    const groupSet = new Set(L.groupIds || [])
    const isGroup = groupSet.size > 1
    for (const sh of shapeList) {
      const { it, icon } = sh
      const [px, py] = S(it.x, it.z)
      g.save()
      g.translate(px, py)
      g.rotate(-(it.rotation || 0))
      const x = sh.x0 * v.scale, y = sh.z0 * v.scale, w = sh.w * v.scale, h = sh.d * v.scale
      if (icon) {
        g.drawImage(icon.canvas, x, y, w, h)
      } else {
        g.fillStyle = C.footprint
        g.strokeStyle = C.footprintLine
        g.lineWidth = 1
        g.fillRect(x, y, w, h)
        g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
      }
      g.restore()
    }

    // Walls
    for (const pc of wp) {
      const w = walls.find((x) => x.id === pc.wallId)
      const mat = findWallMaterial(w?.material) || findWallMaterial('wall-wpc-teak')
      const isSel = sel?.type === 'wall' && sel.id === pc.wallId
      g.fillStyle = isSel ? SELECT : mat?.transparent ? C.glass : pc.H < 1.3 ? C.lowWall : C.wall
      if (isSel && L.hoverSide?.wallId === pc.wallId && L.hoverSide.seg === pc.seg) g.fillStyle = DELETE_SIDE
      for (const poly of pc.polys) { path(poly); g.fill() }
      for (const o of pc.openings) drawOpening(g, pc, o, C, v)
    }

    // Dimensions
    if (L.showDims) drawDimensions(g, { walls, subFloors, floorPts, s, sel, C, v, unit: L.unit })

    // Selection: rings on products, points on the selected wall or sub-floor
    for (const sh of shapeList) {
      const id = sh.it.instanceId
      const single = L.selectedItemId === id && !isGroup
      if (!single && !(isGroup && groupSet.has(id))) continue
      drawRing(g, sh, v, single && Boolean(L.onRotateItem))
    }
    if (sel?.type === 'wall') {
      const w = walls.find((x) => x.id === sel.id)
      if (w) {
        const pts = w.points || []
        pts.forEach(([x, z], i) => {
          if (i === pts.length - 1 && wallClosed(pts)) return
          handle(g, S(x, z), SELECT, 5, false, ui.current.gesture?.kind === 'wallNode' && ui.current.gesture.index === i)
        })
        for (const pc of wp) {
          if (pc.wallId !== w.id) continue
          for (const o of pc.openings) handle(g, S(...pc.at(o.c, 0)), OPENING_HANDLE, 5, true, ui.current.gesture?.kind === 'opening' && ui.current.gesture.oi === o.oi)
        }
      }
    } else if (sel?.type === 'subfloor') {
      const sf = subFloors.find((x) => x.id === sel.id)
      ;(sf?.points || []).forEach(([x, z], i) =>
        handle(g, S(x, z), '#d97706', 6, false, ui.current.gesture?.kind === 'sfNode' && ui.current.gesture.index === i))
    }

    // Drawing
    if (L.drawMode) drawDraft(g, L, C, v)
    const m = ui.current.mark
    if (m) {
      const [px, py] = S(m.x, m.z)
      g.strokeStyle = SNAP
      g.lineWidth = 2
      g.beginPath()
      g.arc(px, py, m.kind === 'point' ? 11 : 8, 0, Math.PI * 2)
      g.stroke()
    }

    // Selection box
    const mq = ui.current.gesture?.kind === 'marquee' && ui.current.gesture.moved ? ui.current.gesture : null
    if (mq) {
      const [ax, ay] = S(mq.start[0], mq.start[1])
      const [bx, by] = S(mq.end[0], mq.end[1])
      g.fillStyle = 'rgba(16,185,129,0.10)'
      g.strokeStyle = '#10b981'
      g.lineWidth = 1.5
      g.setLineDash([5, 4])
      g.fillRect(ax, ay, bx - ax, by - ay)
      g.strokeRect(ax, ay, bx - ax, by - ay)
      g.setLineDash([])
    }

    // Products still loading (or pictures waiting for a texture): look again shortly.
    if (missingIcons && !pollRef.current) pollRef.current = setTimeout(() => { pollRef.current = 0; schedule() }, 350)
    budget.n = 0 // picking between paints never draws pictures
  }
  paintRef.current = paint

  function setFill(g, mat, v, fallback) {
    const tile = mat?.pattern ? getSurfaceCanvas(mat) : null
    const tilePx = (mat?.tileSize || 1.5) * v.scale
    if (!tile || tilePx < 14 || typeof DOMMatrix === 'undefined') {
      g.fillStyle = mat?.color || fallback
      return
    }
    const pat = g.createPattern(tile, 'repeat')
    const k = tilePx / tile.width
    pat.setTransform(new DOMMatrix([k, 0, 0, k, v.ox, v.oy])) // anchored to the plan origin: pans and zooms with it
    g.fillStyle = pat
  }

  function drawOpening(g, pc, o, C, v) {
    const h = pc.T / 2
    const s0 = o.c - o.half, s1 = o.c + o.half
    const P = (s, k) => toScreen(...pc.at(s, k))
    const sliding = o.type === 'sliding' || o.type === 'slidingWindow'
    const col = o.type === 'window' || o.type === 'slidingWindow' ? C.window : o.type === 'sliding' ? C.glass : C.door
    g.strokeStyle = col
    g.lineWidth = 1.5
    g.beginPath()
    for (const s of [s0, s1]) { const [ax, ay] = P(s, -h), [bx, by] = P(s, h); g.moveTo(ax, ay); g.lineTo(bx, by) }
    if (sliding) {
      // Two panels on two tracks, each a little over half the opening, overlapping in the middle.
      const mid = (s0 + s1) / 2, lap = Math.min(0.05, o.half * 0.2), k = h * 0.4
      g.stroke()
      g.lineWidth = o.type === 'sliding' ? 3 : 2.2
      g.beginPath()
      for (const [a, b, off] of [[s0, mid + lap, -k], [mid - lap, s1, k]]) {
        const [ax, ay] = P(a, off), [bx, by] = P(b, off)
        g.moveTo(ax, ay); g.lineTo(bx, by)
      }
      g.stroke()
      return
    }
    if (o.type === 'window') {
      for (const k of [-h, 0, h]) { const [ax, ay] = P(s0, k), [bx, by] = P(s1, k); g.moveTo(ax, ay); g.lineTo(bx, by) }
      g.stroke()
      return
    }
    g.stroke()
    // A door: the leaf standing open on the wall's left, and its swing.
    const hingeS = o.flip ? s1 : s0, farS = o.flip ? s0 : s1
    const [hx, hy] = P(hingeS, 0)
    const [fx, fy] = P(farS, 0)
    const r = o.half * 2 * v.scale
    const [lx, ly] = [hx + pc.n[0] * r, hy + pc.n[1] * r]
    const a0 = Math.atan2(fy - hy, fx - hx), a1 = Math.atan2(ly - hy, lx - hx)
    let d = a1 - a0
    while (d > Math.PI) d -= Math.PI * 2
    while (d < -Math.PI) d += Math.PI * 2
    g.lineWidth = 1.8
    g.beginPath(); g.moveTo(hx, hy); g.lineTo(lx, ly); g.stroke()
    g.lineWidth = 1
    g.setLineDash([3, 3])
    g.beginPath(); g.arc(hx, hy, r, a0, a1, d < 0); g.stroke()
    g.setLineDash([])
  }

  function drawRing(g, sh, v, knob) {
    const [px, py] = toScreen(sh.it.x, sh.it.z)
    const r = sh.ring * v.scale
    g.strokeStyle = SELECT
    g.lineWidth = Math.max(2, r * 0.12)
    g.globalAlpha = 0.9
    g.beginPath()
    g.arc(px, py, r - g.lineWidth / 2, 0, Math.PI * 2)
    g.stroke()
    g.globalAlpha = 1
    if (!knob) return
    // The knob at the product's front (+z in its own frame), on a short stem.
    const rot = sh.it.rotation || 0
    const fx = Math.sin(rot), fz = Math.cos(rot) // world direction of local +z
    const k = Math.max(6, sh.ring * 0.1 * v.scale)
    const kx = px + fx * (r + k * 1.6), ky = py + fz * (r + k * 1.6)
    g.lineWidth = Math.max(2, k * 0.35)
    g.beginPath(); g.moveTo(px + fx * r, py + fz * r); g.lineTo(kx, ky); g.stroke()
    g.fillStyle = SELECT
    g.beginPath(); g.arc(kx, ky, k, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#ffffff'
    g.beginPath(); g.arc(kx, ky, k * 0.45, 0, Math.PI * 2); g.fill()
  }

  function handle(g, [x, y], color, radius, filled, hot) {
    const rr = hot ? radius * 1.25 : radius
    g.fillStyle = filled ? color : '#ffffff'
    g.strokeStyle = color
    g.lineWidth = 2.5
    g.beginPath()
    g.arc(x, y, rr, 0, Math.PI * 2)
    g.fill()
    g.stroke()
  }

  function label(g, text, x, y, angle, color, bg, emph = false, bold = false) {
    g.font = `${bold || emph ? 600 : 500} ${bold || emph ? 12 : 11}px ${fontFamily}`
    const w = Math.ceil(g.measureText(text).width) + 8
    g.save()
    g.translate(x, y)
    if (angle) g.rotate(angle)
    g.fillStyle = bg
    g.beginPath()
    g.roundRect(-w / 2, -8, w, 16, 3)
    g.fill()
    g.fillStyle = color
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, 0, 0.5)
    g.restore()
    return w
  }

  // Architectural dimensions, as in the 3D view (Dimensions.jsx DimensionLine): extension lines, a dimension
  // line set off to one side with 45° ticks, the length along it. Hidden when there is no room for the text.
  function dimension(g, a, b, offset, scale, color, text, emph, C) {
    const dx = b[0] - a[0], dz = b[1] - a[1]
    const len = Math.hypot(dx, dz)
    if (len < 1e-6) return
    const ux = dx / len, uz = dz / len
    const sg = Math.sign(offset || 1)
    const nx = -uz * sg, nz = ux * sg
    const off = Math.abs(offset)
    const A = [a[0] + nx * off, a[1] + nz * off]
    const B = [b[0] + nx * off, b[1] + nz * off]
    const [sax, say] = toScreen(...A)
    const [sbx, sby] = toScreen(...B)
    g.font = `${emph ? 600 : 500} ${emph ? 12 : 11}px ${fontFamily}`
    const tw = Math.ceil(g.measureText(text).width) + 8
    if (Math.hypot(sbx - sax, sby - say) <= tw + 12) return
    const gap = Math.min(scale * 0.5, off * 0.4), over = scale * 0.7, tick = scale * 0.7
    const tx = ((ux + nx) / Math.SQRT2) * tick, tz = ((uz + nz) / Math.SQRT2) * tick
    const seg = (p, q) => { const [x1, y1] = toScreen(...p), [x2, y2] = toScreen(...q); g.moveTo(x1, y1); g.lineTo(x2, y2) }
    g.strokeStyle = color
    g.lineWidth = emph ? 1.6 : 1.1
    g.beginPath()
    seg([a[0] + nx * gap, a[1] + nz * gap], [A[0] + nx * over, A[1] + nz * over])
    seg([b[0] + nx * gap, b[1] + nz * gap], [B[0] + nx * over, B[1] + nz * over])
    seg([A[0] - ux * over * 0.6, A[1] - uz * over * 0.6], [B[0] + ux * over * 0.6, B[1] + uz * over * 0.6])
    seg([A[0] - tx, A[1] - tz], [A[0] + tx, A[1] + tz])
    seg([B[0] - tx, B[1] - tz], [B[0] + tx, B[1] + tz])
    g.stroke()
    let ang = Math.atan2(sby - say, sbx - sax)
    if (ang > Math.PI / 2) ang -= Math.PI
    if (ang <= -Math.PI / 2) ang += Math.PI
    label(g, text, (sax + sbx) / 2, (say + sby) / 2, ang, color, C.labelBg, emph)
  }

  function drawDimensions(g, { walls, subFloors, floorPts, s, sel, unit }) {
    const sc = dimensionScale(s.width, s.depth)
    const base = DIM_COLOR.base
    const hasPolygon = s.floorPolygon?.length >= 3
    const chain = (pts, closed, offset, color, emph) => {
      for (const sd of chainSides(pts, closed)) dimension(g, sd.a, sd.b, sd.sign * offset, sc, color, formatLength(sd.len, unit), emph, C)
    }
    const hw = s.width / 2, hd = s.depth / 2
    const ov = sc * (hasPolygon ? 9 : 5)
    dimension(g, [-hw, hd], [hw, hd], ov, sc, base, formatLength(s.width, unit), false, C)
    dimension(g, [hw, -hd], [hw, hd], -ov, sc, base, formatLength(s.depth, unit), false, C)
    if (hasPolygon) chain(floorPts, true, sc * 4, base, false)
    const gk = ui.current.gesture
    for (const sf of subFloors) {
      if (gk?.kind === 'sfMove' && gk.id === sf.id) continue
      const isSel = sel?.type === 'subfloor' && sel.id === sf.id
      chain(sf.points, true, sc * 3, isSel ? DIM_COLOR.accent : base, isSel)
    }
    for (const w of walls) {
      if (gk?.kind === 'wallMove' && gk.id === w.id) continue
      const pts = w.points || []
      const loop = pts.length > 3 && wallClosed(pts)
      const isSel = sel?.type === 'wall' && sel.id === w.id
      chain(loop ? pts.slice(0, -1) : pts, loop, (w.thickness ?? 0.16) / 2 + sc * 3, isSel ? DIM_COLOR.accent : base, isSel)
    }
  }

  function drawDraft(g, L, C, v) {
    const pts = L.draftPoints || []
    const isWall = L.drawMode === 'wall'
    const color = isWall ? '#0284c7' : '#d97706'
    const hover = ui.current.gesture?.kind === 'draftNode' ? null : ui.current.hover
    const preview = !isWall && hover && pts.length ? [...pts, hover] : pts
    const S = (p) => toScreen(p[0], p[1])
    if (!isWall && preview.length >= 3) {
      g.beginPath()
      preview.forEach((p, i) => { const [x, y] = S(p); if (i) g.lineTo(x, y); else g.moveTo(x, y) })
      g.closePath()
      g.fillStyle = 'rgba(245,158,11,0.24)'
      g.fill()
    }
    if (pts.length >= 2) {
      g.strokeStyle = color
      g.lineWidth = isWall ? 3.5 : 2.5
      g.beginPath()
      pts.forEach((p, i) => { const [x, y] = S(p); if (i) g.lineTo(x, y); else g.moveTo(x, y) })
      if (!isWall && pts.length >= 3 && !hover) g.closePath()
      g.stroke()
    }
    if (hover && pts.length) {
      const last = pts[pts.length - 1]
      g.strokeStyle = isWall ? '#38bdf8' : '#f59e0b'
      g.lineWidth = 2
      g.setLineDash([8, 5])
      g.beginPath()
      g.moveTo(...S(last))
      g.lineTo(...S(hover))
      if (!isWall && pts.length >= 2) g.lineTo(...S(pts[0]))
      g.stroke()
      g.setLineDash([])
    }
    // Lengths: every placed segment, the floor's closing edge, and the live one to the pointer (with its angle).
    const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])
    const seg = (a, b, isLive, angle = null) => {
      if (len(a, b) < 0.05) return
      const [ax, ay] = S(a), [bx, by] = S(b)
      const text = formatLength(len(a, b), L.unit) + (angle !== null ? `  ${angle}°` : '')
      label(g, text, (ax + bx) / 2, (ay + by) / 2, 0, isLive ? '#2563eb' : '#475569', C.labelBg, false, isLive)
    }
    for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i], false)
    if (!isWall && !hover && pts.length >= 3) seg(pts[pts.length - 1], pts[0], false)
    if (hover && pts.length) seg(pts[pts.length - 1], hover, true, cornerAngle(pts[pts.length - 2], pts[pts.length - 1], hover))
    if (hover && !isWall && pts.length >= 2) seg(hover, pts[0], false)
    if (!isWall && preview.length >= 3) {
      const cx = preview.reduce((s, p) => s + p[0], 0) / preview.length
      const cz = preview.reduce((s, p) => s + p[1], 0) / preview.length
      const [x, y] = S([cx, cz])
      label(g, formatArea(computePolygonArea(preview), L.unit), x, y, 0, '#b45309', 'rgba(255,251,235,0.92)', true)
    }
    // Points: the first is green (click it to close the shape); the pointer's spot is a small dot.
    pts.forEach((p, i) => handle(g, S(p), i === 0 ? '#10b981' : color, i === 0 ? 7 : 6, false, ui.current.gesture?.kind === 'draftNode' && ui.current.gesture.index === i))
    if (hover) {
      const [x, y] = S(hover)
      g.fillStyle = color
      g.globalAlpha = 0.7
      g.beginPath(); g.arc(x, y, 3.5, 0, Math.PI * 2); g.fill()
      g.globalAlpha = 1
    }
  }

  // ---------- picking ----------
  const tolM = (px = 9) => px / view.current.scale
  function pickHandle(p) {
    const L = live.current
    const { walls, subFloors, items, pieces: wp } = current()
    const near = (q, px) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tolM(px)
    const groupIds = L.groupIds || []
    if (L.selectedItemId && groupIds.length <= 1 && L.onRotateItem) {
      const it = items.find((x) => x.instanceId === L.selectedItemId)
      const sh = it && itemShape(it)
      if (sh) {
        const dist = Math.hypot(p[0] - it.x, p[1] - it.z)
        const rot = it.rotation || 0
        const k = Math.max(6 / view.current.scale, sh.ring * 0.1)
        const kp = [it.x + Math.sin(rot) * (sh.ring + k * 1.6), it.z + Math.cos(rot) * (sh.ring + k * 1.6)]
        if (Math.hypot(p[0] - kp[0], p[1] - kp[1]) <= k * 2) return { kind: 'rotate', id: it.instanceId }
        if (dist >= sh.ring * 0.84 && dist <= sh.ring * 1.14 + tolM(4) && !inShape(sh, p)) return { kind: 'rotate', id: it.instanceId }
      }
    }
    const sel = L.selectedElement
    if (sel?.type === 'wall') {
      const w = walls.find((x) => x.id === sel.id)
      if (w && L.onUpdateWall) {
        const pts = w.points || []
        for (let i = 0; i < pts.length; i++) {
          if (i === pts.length - 1 && wallClosed(pts)) continue
          if (near(pts[i], 10)) return { kind: 'wallNode', id: w.id, index: i }
        }
        for (const pc of wp) {
          if (pc.wallId !== w.id) continue
          for (const o of pc.openings) if (near(pc.at(o.c, 0), 10)) return { kind: 'opening', id: w.id, oi: o.oi }
        }
      }
    } else if (sel?.type === 'subfloor' && L.onUpdateSubFloor) {
      const sf = subFloors.find((x) => x.id === sel.id)
      const pts = sf?.points || []
      for (let i = 0; i < pts.length; i++) if (near(pts[i], 11)) return { kind: 'sfNode', id: sf.id, index: i }
    }
    return null
  }
  function pickItem(p) {
    const { items } = current()
    const list = shapes(items)
    for (let i = list.length - 1; i >= 0; i--) if (inShape(list[i], p)) return list[i].it.instanceId
    return null
  }
  function pickWall(p) {
    const { pieces: wp } = current()
    let best = null
    for (const pc of wp) {
      const s = segmentDistance(p, pc.a, pc.b)
      if (s.d <= Math.max(pc.T / 2, tolM(5)) && (!best || s.d < best.d)) best = { d: s.d, id: pc.wallId }
    }
    return best?.id || null
  }
  function pickSubFloor(p) {
    const { subFloors } = current()
    for (let i = subFloors.length - 1; i >= 0; i--) if ((subFloors[i].points || []).length >= 3 && pointInPolygon(p, subFloors[i].points)) return subFloors[i].id
    return null
  }
  function pickDraftNode(p) {
    const pts = live.current.draftPoints || []
    for (let i = pts.length - 1; i >= 0; i--) if (Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]) <= tolM(11)) return i
    return null
  }

  // ---------- snapping ----------
  function snap(raw, { skip = null, ortho = false, free = false } = {}) {
    const L = live.current
    const s = L.space
    const { walls, subFloors } = current()
    const pts = L.draftPoints || []
    const targets = free ? null : snapTargets({ width: s.width, depth: s.depth, floorPolygon: s.floorPolygon, walls, subFloors, draftPoints: pts, skip })
    const prev = skip?.kind === 'draft' ? null : pts[pts.length - 1]
    return snapPoint(raw, {
      targets,
      tol: Math.max(0.05, tolM(12)),
      grid: Math.max(s.width, s.depth) > 60 ? 0.5 : 0.1,
      prev,
      ortho,
      free,
      width: s.width,
      depth: s.depth,
    })
  }
  const setMark = (m) => {
    const cur = ui.current.mark
    if (cur === m || (cur && m && cur.x === m.x && cur.z === m.z && cur.kind === m.kind)) return
    ui.current.mark = m
    schedule()
  }

  // ---------- gestures ----------
  function startGesture(kind, e, extra = {}) {
    const L = live.current
    const p = evWorld(e)
    const g = { kind, start: p, sx: e.clientX, sy: e.clientY, moved: false, ...extra }
    const s = L.space
    const { items, walls, subFloors } = current()
    if (kind === 'item') {
      const it = items.find((x) => x.instanceId === g.id)
      Object.assign(g, { dx: it.x - p[0], dz: it.z - p[1], x: it.x, z: it.z })
    } else if (kind === 'group') {
      const members = items.filter((x) => g.ids.has(x.instanceId))
      const halfW = s.width / 2 - 0.35, halfD = s.depth / 2 - 0.35
      const xs = members.map((m) => m.x), zs = members.map((m) => m.z)
      Object.assign(g, { members, dx: 0, dz: 0, lim: { x0: -halfW - Math.min(...xs), x1: halfW - Math.max(...xs), z0: -halfD - Math.min(...zs), z1: halfD - Math.max(...zs) } })
    } else if (kind === 'rotate') {
      const it = items.find((x) => x.instanceId === g.id)
      Object.assign(g, { cx: it.x, cz: it.z, orig: it.rotation || 0, rot: it.rotation || 0, a0: Math.atan2(p[0] - it.x, p[1] - it.z) })
    } else if (kind === 'wallMove') {
      const w = walls.find((x) => x.id === g.id)
      const pts = w.points
      const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1])
      const others = walls.filter((x) => x.id !== g.id && (x.points || []).length >= 2)
      Object.assign(g, {
        pts, dx: 0, dz: 0,
        lim: { x0: -s.width / 2 - Math.min(...xs), x1: s.width / 2 - Math.max(...xs), z0: -s.depth / 2 - Math.min(...zs), z1: s.depth / 2 - Math.max(...zs) },
        targetPts: others.flatMap((x) => x.points),
        targetSegs: others.flatMap((x) => x.points.slice(1).map((q, i) => [x.points[i], q])),
      })
    } else if (kind === 'sfMove') {
      const sf = subFloors.find((x) => x.id === g.id)
      const xs = sf.points.map((q) => q[0]), zs = sf.points.map((q) => q[1])
      Object.assign(g, { pts: sf.points, dx: 0, dz: 0, lim: { x0: -s.width / 2 - Math.min(...xs), x1: s.width / 2 - Math.max(...xs), z0: -s.depth / 2 - Math.min(...zs), z1: s.depth / 2 - Math.max(...zs) } })
    } else if (kind === 'pan' || kind === 'press' || kind === 'drawPress') {
      Object.assign(g, { ox: view.current.ox, oy: view.current.oy })
    }
    ui.current.gesture = g
    setHoverItem(null)
    return g
  }

  function moveGesture(e) {
    const L = live.current
    const g = ui.current.gesture
    const s = L.space
    if (!g.moved) {
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < (g.kind === 'press' || g.kind === 'drawPress' ? 4 : 3)) return
      g.moved = true
      if (g.kind === 'press' || g.kind === 'drawPress') {
        g.kind = 'pan'
        canvasRef.current.style.cursor = 'grabbing'
      }
    }
    if (g.kind === 'pan') {
      view.current.ox = g.ox + e.clientX - g.sx
      view.current.oy = g.oy + e.clientY - g.sy
      schedule()
      return
    }
    const p = evWorld(e)
    const grid = Math.max(s.width, s.depth) > 60 ? 0.5 : 0.1
    if (g.kind === 'item') {
      const halfW = s.width / 2 - 0.35, halfD = s.depth / 2 - 0.35
      g.x = Math.max(-halfW, Math.min(halfW, p[0] + g.dx))
      g.z = Math.max(-halfD, Math.min(halfD, p[1] + g.dz))
    } else if (g.kind === 'group') {
      g.dx = Math.max(g.lim.x0, Math.min(g.lim.x1, p[0] - g.start[0]))
      g.dz = Math.max(g.lim.z0, Math.min(g.lim.z1, p[1] - g.start[1]))
    } else if (g.kind === 'rotate') {
      const step = ((e.shiftKey ? 1 : 15) * Math.PI) / 180
      g.rot = Math.round((g.orig + Math.atan2(p[0] - g.cx, p[1] - g.cz) - g.a0) / step) * step
      showRotateLabel(e, g.rot)
    } else if (g.kind === 'wallMove') {
      let dx = p[0] - g.start[0], dz = p[1] - g.start[1]
      let mark = null
      if (!e.altKey) {
        const sn = wallMoveSnap(g.pts, dx, dz, g.targetPts, g.targetSegs, Math.max(0.05, tolM(12)))
        if (sn) { dx = sn.dx; dz = sn.dz; mark = { x: sn.x, z: sn.z, kind: sn.kind } }
        else { dx = Math.round(dx / grid) * grid; dz = Math.round(dz / grid) * grid }
      }
      g.dx = Math.max(g.lim.x0, Math.min(g.lim.x1, dx))
      g.dz = Math.max(g.lim.z0, Math.min(g.lim.z1, dz))
      if (g.dx !== dx || g.dz !== dz) mark = null // pushed back by the space's edge: no longer on the target
      ui.current.mark = mark
    } else if (g.kind === 'sfMove') {
      let dx = p[0] - g.start[0], dz = p[1] - g.start[1]
      if (!e.altKey) { dx = Math.round(dx / grid) * grid; dz = Math.round(dz / grid) * grid }
      g.dx = Math.max(g.lim.x0, Math.min(g.lim.x1, dx))
      g.dz = Math.max(g.lim.z0, Math.min(g.lim.z1, dz))
    } else if (g.kind === 'wallNode') {
      const w = (s.walls || []).find((x) => x.id === g.id)
      const { p: q, mark } = snap(p, { skip: { kind: 'wall', id: g.id, index: g.index }, free: e.altKey })
      ui.current.mark = mark
      const pts = w.points
      const last = pts.length - 1
      const closed = wallClosed(pts)
      g.points = pts.map((pt, idx) => (idx === g.index || (closed && ((g.index === 0 && idx === last) || (g.index === last && idx === 0))) ? q : pt))
    } else if (g.kind === 'sfNode') {
      const sf = (s.subFloors || []).find((x) => x.id === g.id)
      const { p: q, mark } = snap(p, { skip: { kind: 'subfloor', id: g.id, index: g.index }, free: e.altKey })
      ui.current.mark = mark
      g.points = sf.points.map((pt, idx) => (idx === g.index ? q : pt))
    } else if (g.kind === 'opening') {
      // Always from where it was when the drag began; g.id and g.oi are where it is now, maybe on another wall.
      const walls = s.walls || []
      g.from ??= { id: g.id, oi: g.oi, opening: walls.find((x) => x.id === g.id)?.openings?.[g.oi] }
      const next = g.from.opening && moveOpening(walls, g.from.id, g.from.oi, g.from.opening, p, { free: e.altKey })
      if (next) Object.assign(g, { walls: next.changed ? next.walls : null, id: next.wallId, oi: next.oi })
    } else if (g.kind === 'draftNode') {
      const { p: q, mark } = snap(p, { skip: { kind: 'draft', index: g.index }, free: e.altKey })
      ui.current.mark = mark
      L.setDraftPoints((prev) => prev.map((pt, i) => (i === g.index ? q : pt)))
    } else if (g.kind === 'marquee') {
      g.end = p
    }
    schedule()
  }

  function endGesture(e, commit = true) {
    const L = live.current
    const g = ui.current.gesture
    ui.current.gesture = null
    hideRotateLabel()
    canvasRef.current.style.cursor = ''
    if (g.kind !== 'drawPress') ui.current.mark = null
    if (!commit) { schedule(); return }
    if (!g.moved) {
      // A click.
      if (g.kind === 'press') {
        const p = g.start
        const wallId = pickWall(p)
        const sfId = wallId ? null : pickSubFloor(p)
        if (wallId) L.onSelectElement?.({ type: 'wall', id: wallId })
        else if (sfId) L.onSelectElement?.({ type: 'subfloor', id: sfId })
        else { L.onSelectItem(null); L.onSelectElement?.(null) }
      } else if (g.kind === 'group') {
        L.onSelectItem(g.clickId) // one product of the group clicked: just it
      } else if (g.kind === 'drawPress') {
        const { p: q } = snap(g.start, { ortho: true, free: e?.altKey })
        L.setDraftPoints((prev) => {
          const last = prev[prev.length - 1]
          return last && last[0] === q[0] && last[1] === q[1] ? prev : [...prev, q]
        })
      } else if (g.kind === 'draftNode') {
        const pts = L.draftPoints || []
        if (g.index === 0 && pts.length >= 3) {
          if (L.drawMode === 'subfloor') L.onApplyDrawing(pts)
          else if (L.drawMode === 'wall') L.onApplyDrawing([...pts, pts[0]]) // a wall closes into a loop
        }
      }
      schedule()
      return
    }
    if (g.kind === 'item') L.onMoveItem(g.id, r3(g.x), r3(g.z), null)
    else if (g.kind === 'group') L.onMoveItems?.(g.members.map((m) => ({ id: m.instanceId, x: r3(m.x + g.dx), z: r3(m.z + g.dz) })))
    else if (g.kind === 'rotate') L.onRotateItem?.(g.id, { rotation: Number(Math.atan2(Math.sin(g.rot), Math.cos(g.rot)).toFixed(4)) })
    else if (g.kind === 'wallMove' && (g.dx || g.dz)) L.onUpdateWall?.(g.id, { points: g.pts.map(([x, z]) => [r3(x + g.dx), r3(z + g.dz)]) })
    else if (g.kind === 'sfMove' && (g.dx || g.dz)) L.onUpdateSubFloor?.(g.id, { points: g.pts.map(([x, z]) => [r2(x + g.dx), r2(z + g.dz)]) })
    else if (g.kind === 'wallNode' && g.points) L.onUpdateWall?.(g.id, { points: g.points })
    else if (g.kind === 'sfNode' && g.points) L.onUpdateSubFloor?.(g.id, { points: g.points })
    else if (g.kind === 'opening' && g.walls) L.onMoveOpening?.(g.walls, g.id)
    else if (g.kind === 'marquee') {
      const x0 = Math.min(g.start[0], g.end[0]), x1 = Math.max(g.start[0], g.end[0])
      const z0 = Math.min(g.start[1], g.end[1]), z1 = Math.max(g.start[1], g.end[1])
      const hits = (L.space.items || []).filter((it) => it.x >= x0 && it.x <= x1 && it.z >= z0 && it.z <= z1).map((it) => it.instanceId)
      if (hits.length) L.onSelectItems?.([...(L.groupIds?.length ? L.groupIds : L.selectedItemId ? [L.selectedItemId] : []), ...hits])
    }
    schedule()
  }

  function showRotateLabel(e, rot) {
    const el = live.current.rotateLabelRef?.current
    const root = live.current.rootRef?.current
    if (!el || !root) return
    const r = root.getBoundingClientRect()
    el.textContent = `${Math.round((Math.atan2(Math.sin(rot), Math.cos(rot)) * 180) / Math.PI)}°`
    el.style.left = `${e.clientX - r.left + 16}px`
    el.style.top = `${e.clientY - r.top + 16}px`
    el.style.display = 'block'
  }
  function hideRotateLabel() {
    const el = live.current.rotateLabelRef?.current
    if (el) el.style.display = 'none'
  }
  function setHoverItem(id) {
    if (ui.current.hoverItem === id) return
    ui.current.hoverItem = id
    live.current.onItemHover?.(id)
  }

  function updateHover(e) {
    const L = live.current
    const c = canvasRef.current
    const p = evWorld(e)
    if (L.drawMode) {
      setHoverItem(null)
      const node = pickDraftNode(p)
      if (node !== null) {
        c.style.cursor = node === 0 && (L.draftPoints || []).length >= 3 ? 'pointer' : 'grab'
        if (ui.current.hover) { ui.current.hover = null; setMark(null); schedule() }
        return
      }
      c.style.cursor = 'crosshair'
      const { p: q, mark } = snap(p, { ortho: true, free: e.altKey })
      const h = ui.current.hover
      if (!h || h[0] !== q[0] || h[1] !== q[1]) { ui.current.hover = q; schedule() }
      setMark(mark)
      return
    }
    const hnd = pickHandle(p)
    if (hnd) {
      setHoverItem(null)
      c.style.cursor = hnd.kind === 'rotate' ? ROTATE_CURSOR : 'grab'
      return
    }
    const id = pickItem(p)
    setHoverItem(id)
    if (id) { c.style.cursor = 'grab'; return }
    const sel = L.selectedElement
    if (sel?.type === 'wall' && pickWall(p) === sel.id) { c.style.cursor = 'move'; return }
    if (sel?.type === 'subfloor' && pickSubFloor(p) === sel.id) { c.style.cursor = 'move'; return }
    c.style.cursor = pickWall(p) || pickSubFloor(p) ? 'pointer' : ''
  }

  function onPointerDown(e) {
    const L = live.current
    const c = canvasRef.current
    const pts = ui.current.pointers
    if (e.pointerType === 'touch') pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    // Two fingers: pinch to zoom (and pan), whatever the first finger had started.
    if (pts.size === 2) {
      const g = ui.current.gesture
      if (g && g.kind !== 'pan' && g.kind !== 'press' && g.kind !== 'drawPress') endGesture(e, false)
      const [a, b] = [...pts.values()]
      ui.current.gesture = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), mid: [(a.x + b.x) / 2, (a.y + b.y) / 2], moved: true }
      return
    }
    if (ui.current.gesture) return
    try { c.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
    setHoverItem(null)
    // Middle or right button: pan (a right-click that does not move opens the menu instead, see contextmenu).
    if (e.button === 1 || e.button === 2) { startGesture('pan', e); return }
    if (e.button !== 0) return
    const p = evWorld(e)
    if (L.drawMode) {
      const node = pickDraftNode(p)
      if (node !== null) startGesture('draftNode', e, { index: node })
      else startGesture('drawPress', e)
      return
    }
    const hnd = pickHandle(p)
    if (hnd) {
      startGesture(hnd.kind, e, { id: hnd.id, index: hnd.index, oi: hnd.oi })
      c.style.cursor = hnd.kind === 'rotate' ? ROTATE_CURSOR : 'grabbing'
      return
    }
    const id = pickItem(p)
    if (e.shiftKey) {
      if (id) L.onToggleSelectItem ? L.onToggleSelectItem(id) : L.onSelectItem(id)
      else if (L.onSelectItems) startGesture('marquee', e, { end: p })
      return
    }
    if (id) {
      const groupIds = L.groupIds || []
      if (groupIds.length > 1 && groupIds.includes(id) && L.onMoveItems) {
        startGesture('group', e, { ids: new Set(groupIds), clickId: id })
      } else {
        if (L.selectedItemId !== id || groupIds.length > 1) L.onSelectItem(id)
        startGesture('item', e, { id })
      }
      c.style.cursor = 'grabbing'
      return
    }
    const sel = L.selectedElement
    if (sel?.type === 'wall' && L.onUpdateWall && pickWall(p) === sel.id) { startGesture('wallMove', e, { id: sel.id }); return }
    if (sel?.type === 'subfloor' && L.onUpdateSubFloor && pickSubFloor(p) === sel.id) { startGesture('sfMove', e, { id: sel.id }); return }
    startGesture('press', e)
  }

  function onPointerMove(e) {
    const pts = ui.current.pointers
    if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = ui.current.gesture
    if (g?.kind === 'pinch') {
      if (pts.size < 2) return
      const [a, b] = [...pts.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const mid = [(a.x + b.x) / 2, (a.y + b.y) / 2]
      const r = canvasRef.current.getBoundingClientRect()
      zoomAt(dist / (g.dist || dist), mid[0] - r.left, mid[1] - r.top)
      view.current.ox += mid[0] - g.mid[0]
      view.current.oy += mid[1] - g.mid[1]
      g.dist = dist
      g.mid = mid
      schedule()
      return
    }
    if (g) moveGesture(e)
    else updateHover(e)
  }

  function onPointerUp(e) {
    const pts = ui.current.pointers
    pts.delete(e.pointerId)
    const g = ui.current.gesture
    if (!g) return
    if (g.kind === 'pinch') {
      if (pts.size === 0) ui.current.gesture = null
      return
    }
    endGesture(e, e.type !== 'pointercancel')
    updateHover(e)
  }

  function zoomAt(factor, sx, sy) {
    const v = view.current
    const [wx, wz] = toWorld(sx, sy)
    v.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, v.scale * factor))
    v.ox = sx - wx * v.scale
    v.oy = sy - wz * v.scale
    schedule()
  }

  // ---------- wiring ----------
  useEffect(() => {
    const c = canvasRef.current
    let rightDown = null
    const down = (e) => { if (e.button === 2) rightDown = { x: e.clientX, y: e.clientY }; onPointerDown(e) }
    const move = (e) => onPointerMove(e)
    const up = (e) => onPointerUp(e)
    const leave = () => {
      if (ui.current.gesture) return
      setHoverItem(null)
      if (ui.current.hover || ui.current.mark) { ui.current.hover = null; ui.current.mark = null; schedule() }
    }
    // A finger lifted somewhere the canvas did not hear: forget it, or the next touch would pinch.
    const lost = (e) => ui.current.pointers.delete(e.pointerId)
    const wheel = (e) => {
      e.preventDefault()
      const r = c.getBoundingClientRect()
      const k = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 1 : 0.0015
      zoomAt(Math.exp(-e.deltaY * k), e.clientX - r.left, e.clientY - r.top)
    }
    const dbl = (e) => {
      const L = live.current
      if (!L.drawMode || e.button !== 0) return
      const pts = L.draftPoints || []
      const { p: q } = snap(evWorld(e), { ortho: true, free: e.altKey })
      const last = pts[pts.length - 1]
      const next = last && last[0] === q[0] && last[1] === q[1] ? pts : [...pts, q]
      if ((L.drawMode === 'wall' && next.length >= 2) || (L.drawMode === 'subfloor' && next.length >= 3)) L.onApplyDrawing(next)
    }
    // Right-click on a product (without dragging): its finish pop-up. In drawing mode the planner cancels instead.
    const menu = (e) => {
      e.preventDefault()
      // A right-drag was a pan: not a click for the planner either (in drawing mode that would cancel the draft).
      if (rightDown && Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y) > 5) { e.stopPropagation(); return }
      const L = live.current
      if (L.drawMode || !L.onItemContextMenu) return
      const id = pickItem(evWorld(e))
      if (id) L.onItemContextMenu(id, e.clientX, e.clientY)
    }
    // Esc cancels a drag in progress (before the planner's own Esc handling).
    const key = (e) => {
      if (e.key !== 'Escape' || !ui.current.gesture) return
      e.stopPropagation()
      e.preventDefault()
      endGesture(e, false)
    }
    c.addEventListener('pointerdown', down)
    c.addEventListener('pointermove', move)
    c.addEventListener('pointerup', up)
    c.addEventListener('pointercancel', up)
    c.addEventListener('pointerleave', leave)
    c.addEventListener('lostpointercapture', lost)
    c.addEventListener('wheel', wheel, { passive: false })
    c.addEventListener('dblclick', dbl)
    c.addEventListener('contextmenu', menu)
    window.addEventListener('keydown', key, true)
    return () => {
      c.removeEventListener('pointerdown', down)
      c.removeEventListener('pointermove', move)
      c.removeEventListener('pointerup', up)
      c.removeEventListener('pointercancel', up)
      c.removeEventListener('pointerleave', leave)
      c.removeEventListener('lostpointercapture', lost)
      c.removeEventListener('wheel', wheel)
      c.removeEventListener('dblclick', dbl)
      c.removeEventListener('contextmenu', menu)
      window.removeEventListener('keydown', key, true)
      setHoverItem(null)
      hideRotateLabel()
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
      clearTimeout(pollRef.current)
      pollRef.current = 0
    }
    // The handlers read everything through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Canvas size follows its box; the first size, a new space and Shift+Z fit the plan to the view.
  const spaceId = space?.id
  useEffect(() => {
    const c = canvasRef.current
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = c.clientWidth, h = c.clientHeight
      if (!w || !h) return
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
      if (view.current.fitted !== `${spaceId}:${fitKey}`) {
        view.current.fitted = `${spaceId}:${fitKey}`
        fit()
      }
      paintRef.current?.()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(c)
    resize()
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaceId, fitKey])

  // Draft finished or cancelled: forget the pointer's point.
  useEffect(() => {
    if (!props.drawMode) { ui.current.hover = null; ui.current.mark = null }
  }, [props.drawMode])

  // What the planner needs from the plan: a screen point on the floor (dropping a product from the library),
  // and a product's box on the screen (to open its finish pop-up beside it).
  useEffect(() => {
    if (!props.apiRef) return
    props.apiRef.current = {
      toWorld: (clientX, clientY) => {
        const r = canvasRef.current?.getBoundingClientRect()
        if (!r) return null
        const [x, z] = toWorld(clientX - r.left, clientY - r.top)
        return { x, z }
      },
      itemRect: (id) => {
        const r = canvasRef.current?.getBoundingClientRect()
        const it = (live.current.space.items || []).find((x) => x.instanceId === id)
        const sh = it && itemShape(it)
        if (!r || !sh) return null
        const [cx, cy] = toScreen(it.x, it.z)
        const rad = Math.hypot(sh.w, sh.d) / 2 * view.current.scale
        return { left: r.left + cx - rad, right: r.left + cx + rad, top: r.top + cy - rad, bottom: r.top + cy + rad }
      },
    }
    return () => { props.apiRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.apiRef])

  // Redraw whenever the planner's data or settings change.
  useEffect(() => { schedule() })

  return <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none select-none" aria-label="2D floor plan" />
}

// The original floor plan drawings, loaded once.
const underlays = new Map()
function underlayImage(src, onLoad) {
  let rec = underlays.get(src)
  if (!rec) {
    const img = new Image()
    rec = { img, ready: false }
    img.onload = () => { rec.ready = true; onLoad() }
    img.src = src
    underlays.set(src, rec)
  }
  return rec.ready ? rec.img : null
}
