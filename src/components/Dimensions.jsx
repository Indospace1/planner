import React, { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import * as THREE from 'three'
import { Check, ChevronDown, Ruler } from 'lucide-react'
import { UNITS, formatLength, setDimensionPrefs, useDimensionPrefs } from '../utils/units'

// Architectural dimensions on the floor plane: extension lines from the measured points, a dimension line
// set off to one side, 45° tick marks at its ends, and the length written along it at a constant screen size.

export const DIM_COLOR = { base: '#475569', accent: '#d97706' }

// World size of ticks and offsets for a space of this size (larger plans get proportionally larger marks).
export function dimensionScale(width, depth) {
  return THREE.MathUtils.clamp(Math.max(width, depth) / 90, 0.06, 0.5)
}

// +1 or -1: the side of each edge, as a multiple of its left normal (-dz, dx), that faces out of the shape.
export function outwardSign(points) {
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, z1] = points[i]
    const [x2, z2] = points[(i + 1) % points.length]
    sum += x1 * z2 - x2 * z1
  }
  return sum > 0 ? -1 : 1
}

// One dimension from a to b ([x, z]), set off by `offset` (world units, signed, along the left normal).
// xray: draw over everything (2D plan). Otherwise walls and furniture in front hide the line and its text (3D).
export const DimensionLine = memo(function DimensionLine({ a, b, offset, y = 0.03, scale, color, label, emphasized = false, xray = true }) {
  const geom = useMemo(() => {
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const len = Math.hypot(dx, dz)
    if (len < 1e-6) return null
    const ux = dx / len
    const uz = dz / len
    const nx = -uz * Math.sign(offset || 1)
    const nz = ux * Math.sign(offset || 1)
    const off = Math.abs(offset)
    const gap = scale * 0.5
    const over = scale * 0.7
    const tick = scale * 0.7
    const A = [a[0] + nx * off, a[1] + nz * off]
    const B = [b[0] + nx * off, b[1] + nz * off]
    // 45° slash: halfway between the line direction and its normal.
    const tx = ((ux + nx) / Math.SQRT2) * tick
    const tz = ((uz + nz) / Math.SQRT2) * tick
    const P = (x, z) => [x, y, z]
    const segs = [
      // Extension lines, starting a little clear of the object and running just past the dimension line.
      P(a[0] + nx * Math.min(gap, off * 0.4), a[1] + nz * Math.min(gap, off * 0.4)), P(A[0] + nx * over, A[1] + nz * over),
      P(b[0] + nx * Math.min(gap, off * 0.4), b[1] + nz * Math.min(gap, off * 0.4)), P(B[0] + nx * over, B[1] + nz * over),
      // Dimension line, running slightly past the extension lines like a drafted one.
      P(A[0] - ux * over * 0.6, A[1] - uz * over * 0.6), P(B[0] + ux * over * 0.6, B[1] + uz * over * 0.6),
      // Ticks.
      P(A[0] - tx, A[1] - tz), P(A[0] + tx, A[1] + tz),
      P(B[0] - tx, B[1] - tz), P(B[0] + tx, B[1] + tz),
    ]
    return { segs, A, B, mid: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2] }
  }, [a, b, offset, y, scale])

  const groupRef = useRef(null)
  if (!geom) return null
  return (
    <group ref={groupRef} visible={false}>
      <Line
        segments
        points={geom.segs}
        color={color}
        lineWidth={emphasized ? 1.6 : 1.1}
        depthTest={!xray}
        renderOrder={xray ? 900 : 0}
      />
      <DimensionText from={geom.A} to={geom.B} at={geom.mid} y={y} color={color} emphasized={emphasized} groupRef={groupRef} xray={xray}>
        {label}
      </DimensionText>
    </group>
  )
})

// All dimension labels of a view are drawn on one 2D canvas laid over the 3D view, by a single per-frame pass
// that does nothing while the camera is still. No DOM element per label: with ~200 labels, moving DOM elements
// cost a style and layout pass of ~10 ms every frame (a drei <Html> per label cost even more), which was most
// of a frame's budget on a complex plan. Text widths come from measureText, so nothing reads the layout either.
const LayerContext = createContext(null)

const LABEL_BG = 'rgba(255,255,255,0.85)' // white/85
const LABEL_H = 16 // px, like leading-4
const LABEL_PAD = 4 // px each side, like px-1

export function DimensionLayer({ children }) {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const scene = useThree((s) => s.scene)
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)

  const state = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:6'
    canvas.setAttribute('aria-hidden', 'true')
    return {
      canvas,
      ctx: canvas.getContext('2d'),
      items: new Set(),
      dirty: true,
      w: 0,
      h: 0,
      dpr: 0,
      font: '',
      vp: new THREE.Matrix4(),
      last: new THREE.Matrix4(),
      pa: new THREE.Vector3(),
      pb: new THREE.Vector3(),
      pm: new THREE.Vector3(),
      dir: new THREE.Vector3(),
      ray: new THREE.Raycaster(),
    }
  }, [])

  useLayoutEffect(() => {
    const parent = gl.domElement.parentNode
    parent?.appendChild(state.canvas)
    // The page font may arrive after the first draw: measure and draw again then.
    let alive = true
    document.fonts?.ready.then(() => {
      if (!alive) return
      for (const it of state.items) it.width = null
      state.dirty = true
      invalidate()
    })
    return () => {
      alive = false
      state.canvas.remove()
    }
  }, [gl, state, invalidate])

  const api = useMemo(
    () => ({
      add: (it) => { state.items.add(it); state.dirty = true; invalidate() },
      remove: (it) => { state.items.delete(it); state.dirty = true; invalidate() },
      changed: () => { state.dirty = true; invalidate() },
    }),
    [state, invalidate]
  )

  useFrame(() => {
    const st = state
    const W = size.width
    const H = size.height
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    camera.updateMatrixWorld()
    st.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    let occlusion = false
    for (const it of st.items) if (!it.xray) { occlusion = true; break }
    // Labels only move with the camera or the canvas size; 3D labels can also be hidden by things that move.
    if (!st.dirty && !occlusion && st.w === W && st.h === H && st.dpr === dpr && st.vp.equals(st.last)) return
    st.dirty = false
    st.last.copy(st.vp)

    const { canvas, ctx } = st
    if (st.w !== W || st.h !== H || st.dpr !== dpr) {
      st.w = W
      st.h = H
      st.dpr = dpr
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      canvas.style.width = `${W}px`
      canvas.style.height = `${H}px`
    }
    if (!st.font) st.font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif'
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    // Meshes that can hide a 3D label, collected once for all labels.
    let meshes = null
    const hiddenAt = (x, y, z) => {
      if (!meshes) {
        meshes = []
        scene.traverseVisible((o) => {
          if (o.isMesh && !o.isLine2 && !o.isLineSegments2) meshes.push(o)
        })
      }
      st.pm.set(x, y, z)
      st.dir.copy(st.pm).sub(camera.position)
      const dist = st.dir.length()
      st.ray.set(camera.position, st.dir.normalize())
      st.ray.far = dist - 0.02
      st.ray.camera = camera
      for (const hit of st.ray.intersectObjects(meshes, false)) {
        if (hit.point.y < y + 0.05) continue
        // Only lit surfaces (walls, products): grid, overlays and handles use basic or shader materials.
        const mats = Array.isArray(hit.object.material) ? hit.object.material : [hit.object.material]
        if (!mats.some((m) => m && m.visible !== false && m.opacity > 0 && (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial))) continue
        return true
      }
      return false
    }

    let redraw = false
    let font = ''
    for (const it of st.items) {
      const f = `${it.emphasized ? 600 : 500} ${it.emphasized ? 12 : 11}px ${st.font}`
      if (f !== font) ctx.font = font = f
      if (it.width == null) it.width = Math.ceil(ctx.measureText(it.text).width) + LABEL_PAD * 2

      st.pa.set(it.from[0], it.y, it.from[1]).applyMatrix4(st.vp)
      st.pb.set(it.to[0], it.y, it.to[1]).applyMatrix4(st.vp)
      const sx = (st.pb.x - st.pa.x) * W * 0.5
      const sy = -(st.pb.y - st.pa.y) * H * 0.5
      const fits = Math.hypot(sx, sy) > it.width + 12

      const g = it.group?.current
      if (g && g.visible !== fits) {
        g.visible = fits
        redraw = true
      }

      st.pm.set(it.at[0], it.y, it.at[1]).applyMatrix4(st.vp)
      const x = (st.pm.x + 1) * 0.5 * W
      const y = (1 - st.pm.y) * 0.5 * H
      const onScreen = st.pm.z < 1 && x > -it.width && x < W + it.width && y > -it.width && y < H + it.width
      if (!fits || !onScreen || (!it.xray && hiddenAt(it.at[0], it.y, it.at[1]))) continue

      // Along the line, never upside down.
      let a = Math.atan2(sy, sx)
      if (a > Math.PI / 2) a -= Math.PI
      if (a <= -Math.PI / 2) a += Math.PI
      const c = Math.cos(a)
      const s = Math.sin(a)
      ctx.setTransform(dpr * c, dpr * s, -dpr * s, dpr * c, dpr * x, dpr * y)
      ctx.fillStyle = LABEL_BG
      ctx.beginPath()
      ctx.roundRect(-it.width / 2, -LABEL_H / 2, it.width, LABEL_H, 2)
      ctx.fill()
      ctx.fillStyle = it.color
      ctx.fillText(it.text, 0, 0.5)
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    if (redraw) invalidate()
  })

  return <LayerContext.Provider value={api}>{children}</LayerContext.Provider>
}

// Text that lies along the projected dimension line. When the line is too short on screen for its text, the
// whole dimension (groupRef: lines and text) hides. Drawn by DimensionLayer.
function DimensionText({ from, to, at, y, color, emphasized, groupRef, xray, children }) {
  const layer = useContext(LayerContext)
  const item = useMemo(() => ({ width: null }), [])

  useLayoutEffect(() => {
    if (!layer) return
    layer.add(item)
    return () => layer.remove(item)
  }, [layer, item])

  // New text or weight: measure again.
  useLayoutEffect(() => {
    Object.assign(item, { text: String(children ?? ''), emphasized: Boolean(emphasized), color, width: null })
    layer?.changed()
  }, [layer, item, children, emphasized, color])

  useLayoutEffect(() => {
    Object.assign(item, { from, to, at, y, xray, group: groupRef })
    layer?.changed()
  }, [layer, item, from, to, at, y, xray, groupRef])

  return null
}

// The sides a chain of dimensions labels: [{ key, a, b, len, sign }], sign the outward side (see outwardSign).
// Shared by the 3D dimensions and the 2D plan (PlanCanvas2D).
export function chainSides(points, closed = true) {
  const pts = points || []
  if (pts.length < 2) return []
  // An open polyline still has an inside if its ends were joined: dimension it on the outer side.
  const sign = pts.length >= 3 ? outwardSign(pts) : 1
  const out = []
  const n = closed ? pts.length : pts.length - 1
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 0.01) continue
    // A side parallel to and as long as one already dimensioned (a rectangle's opposite side) says nothing new.
    const ux = (b[0] - a[0]) / len
    const uz = (b[1] - a[1]) / len
    if (out.some((o) => Math.abs(o.len - len) < 0.005 && Math.abs(o.ux * uz - o.uz * ux) < 0.01)) continue
    out.push({ key: i, a, b, len, sign, ux, uz })
  }
  return out
}

// A chain of dimensions along a shape's sides. closed: the shape is a polygon (adds the closing side).
export const ChainDimensions = memo(function ChainDimensions({ points, closed = true, offset, y, scale, color, unit, emphasized, xray }) {
  const sides = useMemo(() => chainSides(points, closed), [points, closed])

  return sides.map((s) => (
    <DimensionLine
      key={s.key}
      a={s.a}
      b={s.b}
      offset={s.sign * offset}
      y={y}
      scale={scale}
      color={color}
      emphasized={emphasized}
      xray={xray}
      label={formatLength(s.len, unit)}
    />
  ))
})

// The space's overall width (along its near side) and depth (along its right side).
export function OverallDimensions({ width, depth, offset, y, scale, color, unit, xray }) {
  const c = useMemo(() => {
    const hw = width / 2
    const hd = depth / 2
    return { nearA: [-hw, hd], nearB: [hw, hd], sideA: [hw, -hd], sideB: [hw, hd] }
  }, [width, depth])
  return (
    <>
      <DimensionLine a={c.nearA} b={c.nearB} offset={offset} y={y} scale={scale} color={color} xray={xray} label={formatLength(width, unit)} />
      <DimensionLine a={c.sideA} b={c.sideB} offset={-offset} y={y} scale={scale} color={color} xray={xray} label={formatLength(depth, unit)} />
    </>
  )
}

// Toolbar control: show or hide dimensions, and pick the unit.
export function DimensionsMenu() {
  const { unit, show } = useDimensionPrefs()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const current = UNITS.find((u) => u.id === unit)
  const item =
    'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition cursor-pointer'

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Dimensions and units"
        className={`flex items-center gap-1.5 rounded-xl bg-white/90 backdrop-blur-md border px-3 py-2 text-xs font-medium transition shadow-md cursor-pointer ${
          open
            ? 'border-amber-400 text-amber-700'
            : 'border-slate-200 text-slate-700 hover:border-amber-400 hover:text-amber-700'
        }`}
      >
        <Ruler className={`h-3.5 w-3.5 ${show ? '' : 'opacity-50'}`} />
        {current?.label}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white/95 backdrop-blur-md p-1 shadow-xl"
        >
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={show}
            onClick={() => setDimensionPrefs({ show: !show })}
            className={item}
          >
            <span
              className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                show ? 'border-amber-500 bg-amber-500 text-white' : 'border-slate-300'
              }`}
            >
              {show && <Check className="h-3 w-3 stroke-[3]" />}
            </span>
            Show dimensions
          </button>
          {['metric', 'imperial'].map((system) => (
            <div key={system}>
              <div className="my-1 h-px bg-slate-200/80" />
              <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                {system === 'metric' ? 'Metric' : 'Imperial'}
              </div>
              {UNITS.filter((u) => u.system === system).map((u) => (
                <button
                  key={u.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={unit === u.id}
                  onClick={() => setDimensionPrefs({ unit: u.id })}
                  className={item}
                >
                  <span className="w-3.5">{unit === u.id && <Check className="h-3.5 w-3.5 text-amber-600" />}</span>
                  <span className="flex-1 text-left">{u.hint}</span>
                  <span className="text-[10px] text-slate-400">{u.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
