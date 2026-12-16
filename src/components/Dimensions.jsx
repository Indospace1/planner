import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import * as THREE from 'three'
import { Check, ChevronDown, Ruler } from 'lucide-react'
import { UNITS, formatLength, setDimensionPrefs, useDimensionPrefs } from '../utils/units'

// Architectural dimensions on the floor plane: extension lines from the measured points, a dimension line
// set off to one side, 45° tick marks at its ends, and the length written along it at a constant screen size.

export const DIM_COLOR = { light: '#475569', dark: '#94a3b8', accent: '#d97706' }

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
export function DimensionLine({ a, b, offset, y = 0.03, scale, color, label, emphasized = false, xray = true }) {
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
}

// Text that lies along the projected dimension line, never upside down. When the line is too short on screen
// for its text, the whole dimension (groupRef: lines and text) hides.
function DimensionText({ from, to, at, y, color, emphasized, groupRef, xray, children }) {
  const ref = useRef(null)
  const { camera, size, invalidate } = useThree()
  const textWidth = useRef(40)
  const { scene } = useThree()
  const ray = useMemo(() => new THREE.Raycaster(), [])
  const pm = useMemo(() => new THREE.Vector3(), [])
  const dir = useMemo(() => new THREE.Vector3(), [])

  // Is something standing between the camera and the text (a wall, a product)? Floor-level surfaces don't count.
  const hidden = () => {
    pm.set(at[0], y, at[1])
    dir.copy(pm).sub(camera.position)
    const dist = dir.length()
    ray.set(camera.position, dir.normalize())
    ray.far = dist - 0.02
    ray.camera = camera
    // Only visible solid meshes: lines and points can't hide anything (and Line2 can't be raycast like this).
    const meshes = []
    scene.traverseVisible((o) => {
      if (o.isMesh && !o.isLine2 && !o.isLineSegments2) meshes.push(o)
    })
    for (const hit of ray.intersectObjects(meshes, false)) {
      if (hit.point.y < y + 0.05) continue
      // Only lit surfaces (walls, products): grid, overlays and handles use basic or shader materials.
      const mats = Array.isArray(hit.object.material) ? hit.object.material : [hit.object.material]
      if (!mats.some((m) => m && m.visible !== false && m.opacity > 0 && (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial))) continue
      return true
    }
    return false
  }
  // Html mounts its content after the frame that created it; draw once more so the check below runs.
  const attach = (el) => {
    ref.current = el
    if (el) invalidate()
  }
  const pa = useMemo(() => new THREE.Vector3(), [])
  const pb = useMemo(() => new THREE.Vector3(), [])

  useFrame(() => {
    const el = ref.current
    if (!el) return
    pa.set(from[0], y, from[1]).project(camera)
    pb.set(to[0], y, to[1]).project(camera)
    const sx = (pb.x - pa.x) * size.width * 0.5
    const sy = -(pb.y - pa.y) * size.height * 0.5
    let deg = (Math.atan2(sy, sx) * 180) / Math.PI
    if (deg > 90) deg -= 180
    if (deg <= -90) deg += 180
    // Measured once shown; kept, so a hidden label (width 0) cannot flip the check back and forth.
    if (el.offsetWidth) textWidth.current = el.offsetWidth
    const fits = Math.hypot(sx, sy) > textWidth.current + 12
    const t = `rotate(${deg.toFixed(1)}deg)`
    if (el.style.transform !== t) el.style.transform = t
    const op = fits && (xray || !hidden()) ? '1' : '0'
    if (el.style.opacity !== op) el.style.opacity = op
    const g = groupRef?.current
    if (g && g.visible !== fits) {
      g.visible = fits
      invalidate()
    }
  })

  return (
    <Html position={[at[0], y, at[1]]} center pointerEvents="none" zIndexRange={[6, 0]}>
      <div
        ref={attach}
        style={{ color, opacity: 0 }}
        className={`pointer-events-none select-none whitespace-nowrap rounded-sm bg-white/85 dark:bg-slate-950/80 px-1 leading-4 tabular-nums tracking-tight ${
          emphasized ? 'text-[12px] font-semibold' : 'text-[11px] font-medium'
        }`}
      >
        {children}
      </div>
    </Html>
  )
}

// A chain of dimensions along a shape's sides. closed: the shape is a polygon (adds the closing side).
export function ChainDimensions({ points, closed = true, offset, y, scale, color, unit, emphasized, xray }) {
  const sides = useMemo(() => {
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
  }, [points, closed])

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
}

// The space's overall width (along its near side) and depth (along its right side).
export function OverallDimensions({ width, depth, offset, y, scale, color, unit, xray }) {
  const hw = width / 2
  const hd = depth / 2
  return (
    <>
      <DimensionLine a={[-hw, hd]} b={[hw, hd]} offset={offset} y={y} scale={scale} color={color} xray={xray} label={formatLength(width, unit)} />
      <DimensionLine a={[hw, -hd]} b={[hw, hd]} offset={-offset} y={y} scale={scale} color={color} xray={xray} label={formatLength(depth, unit)} />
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
    'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition cursor-pointer'

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Dimensions and units"
        className={`flex items-center gap-1.5 rounded-xl bg-white/90 dark:bg-slate-900/85 backdrop-blur-md border px-3 py-2 text-xs font-medium transition shadow-md dark:shadow-xl cursor-pointer ${
          open
            ? 'border-amber-400 dark:border-amber-500/60 text-amber-700 dark:text-amber-300'
            : 'border-slate-200 dark:border-slate-700/60 text-slate-700 dark:text-slate-200 hover:border-amber-400 dark:hover:border-amber-500/50 hover:text-amber-700 dark:hover:text-amber-300'
        }`}
      >
        <Ruler className={`h-3.5 w-3.5 ${show ? '' : 'opacity-50'}`} />
        {current?.label}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-1 shadow-xl dark:shadow-2xl"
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
                show ? 'border-amber-500 bg-amber-500 text-white' : 'border-slate-300 dark:border-slate-600'
              }`}
            >
              {show && <Check className="h-3 w-3 stroke-[3]" />}
            </span>
            Show dimensions
          </button>
          {['metric', 'imperial'].map((system) => (
            <div key={system}>
              <div className="my-1 h-px bg-slate-200/80 dark:bg-slate-700/70" />
              <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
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
                  <span className="w-3.5">{unit === u.id && <Check className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />}</span>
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
