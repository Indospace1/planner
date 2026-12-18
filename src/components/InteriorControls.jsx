import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { getSurfaceElevationAt } from '../utils/spaceUtils'
import { isDoorType, openingCutout } from '../utils/zoneShell'

// Interior view: stand in the room at eye height and walk it like a first-person game.
//   Click the floor (lockRef): the mouse is captured and moving it turns the view; Esc gives it back.
//   While captured, the dot in the middle is the pointer (aimRef: down / up / context / move, from the parent):
//   hold left-click on a product to carry it, right-click it for its finishes.
//   Without capture, dragging turns the view the same way. W A S D or arrows: walk and strafe · Shift: run ·
//   Wheel: step forward / back. Walls stop you, except through door openings.

export const EYE_HEIGHT = 1.6
// Lenses as a full-frame camera's focal length; a wide 20-24 mm is the usual interior photo.
export const LENSES = [16, 20, 24, 35]
export const DEFAULT_LENS = 24
// Lenses with straight verticals (two-point perspective, like an architectural shift lens): the camera stays level
// and looking up or down slides the picture instead of tilting it, so walls and door frames stay upright.
export const STRAIGHT_LENSES = new Set([24, 35])
const MAX_SHIFT_PITCH = THREE.MathUtils.degToRad(40) // past this a shifted picture stretches too much
// Vertical field of view in degrees (three.js measures fov vertically), from a 24 mm tall full-frame sensor.
export const lensToFov = (mm) => THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm))

const BODY = 0.25 // how close to a wall you can stand, in meters
const WALK_SPEED = 1.8 // m/s
const RUN_FACTOR = 2
const ACCEL = 12 // how fast walking speeds up and slows down (1/s)
const MOUSE_SPEED = 0.0014 // rad per pixel, mouse captured
const DRAG_SPEED = 0.0014 // rad per pixel, mouse move without capture
const MAX_PITCH = THREE.MathUtils.degToRad(85)
const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'])

// Wall pieces you cannot walk through, with their door gaps as distances along the piece.
function wallPieces(walls) {
  const out = []
  for (const w of walls || []) {
    const p = w.points || []
    const H = w.height ?? 3.0
    const T = w.thickness ?? 0.16
    for (let i = 0; i + 1 < p.length; i++) {
      const [ax, az] = p[i], [bx, bz] = p[i + 1]
      const len = Math.hypot(bx - ax, bz - az)
      if (len < 0.05) continue
      const doors = (w.openings || [])
        .filter((o) => (o.seg | 0) === i)
        .map((o) => openingCutout(o, len, H))
        .filter((k) => k && isDoorType(k.type) && k.sill < 0.3)
        .map((k) => [k.c - k.half + BODY * 0.6, k.c + k.half - BODY * 0.6])
        .filter(([lo, hi]) => hi > lo)
      out.push({ ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, reach: T / 2 + BODY, doors })
    }
  }
  return out
}

// Moves from (x, z) by (mx, mz), kept inside the space and out of the walls. Returns [x, z].
function step(x, z, mx, mz, pieces, hw, hd) {
  let nx = x + mx, nz = z + mz
  for (let pass = 0; pass < 2; pass++) {
    for (const s of pieces) {
      const t = (nx - s.ax) * s.dx + (nz - s.az) * s.dz
      if (t < -s.reach || t > s.len + s.reach) continue
      if (s.doors.some(([lo, hi]) => t > lo && t < hi)) continue
      const ct = Math.max(0, Math.min(s.len, t))
      const px = s.ax + s.dx * ct, pz = s.az + s.dz * ct
      let ox = nx - px, oz = nz - pz
      const d = Math.hypot(ox, oz)
      if (d >= s.reach) continue
      if (d < 1e-6) {
        // Exactly on the wall's line: push back to the side we came from.
        ox = x - px; oz = z - pz
        const d0 = Math.hypot(ox, oz) || 1
        nx = px + (ox / d0) * s.reach; nz = pz + (oz / d0) * s.reach
      } else {
        nx = px + (ox / d) * s.reach; nz = pz + (oz / d) * s.reach
      }
    }
  }
  nx = Math.max(-hw + BODY, Math.min(hw - BODY, nx))
  nz = Math.max(-hd + BODY, Math.min(hd - BODY, nz))
  return [nx, nz]
}

export default function InteriorControls({ spaceKey, width, depth, walls, subFloors, lens, lockRef, onLockChange, aimRef, isBusy, autoLook = false, enabled = true }) {
  const { camera, gl, invalidate } = useThree()
  const straightRef = useRef(STRAIGHT_LENSES.has(lens))
  straightRef.current = STRAIGHT_LENSES.has(lens)
  const s = useRef({ x: 0, z: 0, yaw: 0, pitch: 0, eye: 0, vx: 0, vz: 0, keys: new Set(), run: false })
  const pieces = useRef([])
  pieces.current = wallPieces(walls)
  const bounds = useRef({ hw: 1, hd: 1, subFloors: [] })
  bounds.current = { hw: width / 2, hd: depth / 2, subFloors }
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const autoLookRef = useRef(autoLook)
  autoLookRef.current = autoLook
  const busyRef = useRef(isBusy)
  busyRef.current = isBusy
  const lockCb = useRef(onLockChange)
  lockCb.current = onLockChange

  const apply = () => {
    const st = s.current
    const floor = getSurfaceElevationAt(st.x, st.z, bounds.current.subFloors)
    // Ease the eye onto a step or deck instead of jumping.
    st.eye += (floor + EYE_HEIGHT - st.eye) * 0.25
    if (Math.abs(floor + EYE_HEIGHT - st.eye) < 0.002) st.eye = floor + EYE_HEIGHT
    camera.position.set(st.x, st.eye, st.z)
    if (straightRef.current) {
      // Level camera; the view window moves up or down by where a tilted camera would have looked.
      const pitch = Math.max(-MAX_SHIFT_PITCH, Math.min(MAX_SHIFT_PITCH, st.pitch))
      camera.rotation.set(0, st.yaw, 0, 'YXZ')
      const W = gl.domElement.clientWidth || 1, H = gl.domElement.clientHeight || 1
      const f = H / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
      camera.setViewOffset(W, H, 0, -f * Math.tan(pitch), W, H)
    } else {
      camera.rotation.set(st.pitch, st.yaw, 0, 'YXZ')
      if (camera.view?.enabled) camera.clearViewOffset()
    }
  }
  const look = (dx, dy, speed) => {
    const st = s.current
    st.yaw -= dx * speed
    const max = straightRef.current ? MAX_SHIFT_PITCH : MAX_PITCH
    st.pitch = Math.max(-max, Math.min(max, st.pitch - dy * speed))
    apply()
    invalidate()
    if (document.pointerLockElement === gl.domElement) aimRef?.current?.move()
  }

  // Step in: stand near the side of the room the 3D view was looking from, facing its middle.
  useEffect(() => {
    const st = s.current
    const { hw, hd } = bounds.current
    let vx = camera.position.x, vz = camera.position.z
    const vl = Math.hypot(vx, vz)
    if (vl < 0.01) { vx = 0; vz = 1 } else { vx /= vl; vz /= vl }
    const reach = Math.min(hw / Math.max(Math.abs(vx), 1e-3), hd / Math.max(Math.abs(vz), 1e-3)) * 0.8
    ;[st.x, st.z] = step(0, 0, vx * reach, vz * reach, pieces.current, hw, hd)
    st.yaw = Math.atan2(st.x, st.z) // look back at the middle
    st.pitch = -0.08
    st.vx = st.vz = 0
    st.eye = getSurfaceElevationAt(st.x, st.z, bounds.current.subFloors) + EYE_HEIGHT
    const near = camera.near
    camera.near = 0.05
    camera.updateProjectionMatrix()
    apply()
    invalidate()
    return () => {
      camera.near = near
      camera.fov = 42
      camera.rotation.order = 'XYZ'
      camera.clearViewOffset()
      camera.updateProjectionMatrix()
      st.keys.clear()
    }
    // Only on entering the interior view and on changing space.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, spaceKey, width, depth])

  useEffect(() => {
    camera.fov = lensToFov(lens)
    camera.updateProjectionMatrix()
    if (STRAIGHT_LENSES.has(lens)) {
      const max = MAX_SHIFT_PITCH
      s.current.pitch = Math.max(-max, Math.min(max, s.current.pitch))
    }
    apply()
    invalidate()
  }, [camera, lens, invalidate])

  // Mouse capture (pointer lock), like a first-person game. lockRef.current() captures; Esc (the browser) releases.
  useEffect(() => {
    const el = gl.domElement
    const locked = () => document.pointerLockElement === el
    if (lockRef) {
      lockRef.current = () => {
        if (!locked() && enabledRef.current) el.requestPointerLock?.()?.catch?.(() => {})
      }
    }
    const change = () => {
      if (!locked()) s.current.keys.clear()
      lockCb.current?.(locked())
      if (locked()) aimRef?.current?.move()
    }
    // While captured the pointer stays where it was, so the scene gets no clicks or hovers of its own: the buttons
    // act at the dot in the middle instead.
    const swallow = (e) => {
      if (!locked()) return
      e.stopPropagation()
      e.preventDefault()
      if (!enabledRef.current) return
      if (e.type === 'pointerdown' && e.button === 0) aimRef?.current?.down()
      else if (e.type === 'pointerdown' && e.button === 2) aimRef?.current?.context()
      else if (e.type === 'pointerup' && e.button === 0) aimRef?.current?.up()
    }
    const mouse = (e) => { if (locked() && enabledRef.current) look(e.movementX, e.movementY, MOUSE_SPEED) }
    document.addEventListener('pointerlockchange', change)
    document.addEventListener('mousemove', mouse)
    for (const t of ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu']) window.addEventListener(t, swallow, true)
    return () => {
      if (lockRef) lockRef.current = null
      document.removeEventListener('pointerlockchange', change)
      document.removeEventListener('mousemove', mouse)
      for (const t of ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu']) window.removeEventListener(t, swallow, true)
      if (locked()) document.exitPointerLock()
      lockCb.current?.(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, lockRef])

  useEffect(() => {
    if (!enabled && document.pointerLockElement === gl.domElement) document.exitPointerLock()
  }, [enabled, gl])

  // Without capture: hold left-click & drag to look manually, or move mouse freely when autoLook is enabled.
  useEffect(() => {
    const el = gl.domElement
    let last = null
    const down = (e) => {
      if (e.button === 0) last = { x: e.clientX, y: e.clientY }
    }
    const move = (e) => {
      if (!enabledRef.current || document.pointerLockElement || busyRef.current?.()) {
        last = null
        return
      }
      if (autoLookRef.current) {
        if (e.target !== el) {
          last = null
          return
        }
        if (!last) {
          last = { x: e.clientX, y: e.clientY }
          return
        }
        const dx = e.clientX - last.x, dy = e.clientY - last.y
        last = { x: e.clientX, y: e.clientY }
        if (dx === 0 && dy === 0) return
        look(dx, dy, DRAG_SPEED)
        return
      }
      if (!last || !(e.buttons & 1)) return
      const dx = e.clientX - last.x, dy = e.clientY - last.y
      last = { x: e.clientX, y: e.clientY }
      if (dx === 0 && dy === 0) return
      look(dx, dy, DRAG_SPEED)
    }
    const up = () => {
      if (!autoLookRef.current) last = null
    }
    const leave = () => {
      if (autoLookRef.current) last = null
    }
    const wheel = (e) => {
      if (!enabledRef.current) return
      e.preventDefault()
      const st = s.current
      const d = -Math.sign(e.deltaY) * 0.35
      ;[st.x, st.z] = step(st.x, st.z, -Math.sin(st.yaw) * d, -Math.cos(st.yaw) * d, pieces.current, bounds.current.hw, bounds.current.hd)
      apply()
      invalidate()
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointerleave', leave)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointerleave', leave)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      el.removeEventListener('wheel', wheel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, invalidate])

  // Walking keys. Caught before the app's own shortcuts (W draws a wall, arrows nudge the selection, A opens the
  // library), which do not apply while walking.
  useEffect(() => {
    const typing = (e) => {
      const tag = e.target?.tagName?.toUpperCase()
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable
    }
    const down = (e) => {
      if (!enabledRef.current || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault()
        e.stopImmediatePropagation()
        s.current.run = true
        invalidate()
        return
      }
      const k = e.key.toLowerCase()
      if (!MOVE_KEYS.has(k)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      s.current.keys.add(k)
      invalidate()
    }
    const up = (e) => {
      if (e.code === 'Space' || e.key === ' ') {
        s.current.run = false
        return
      }
      s.current.keys.delete(e.key.toLowerCase())
    }
    const blur = () => {
      s.current.keys.clear()
      s.current.run = false
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
    }
  }, [invalidate])

  useFrame((_, delta) => {
    const st = s.current
    const dt = Math.min(delta, 0.05) // frames are drawn on demand: the first one after a pause has a long delta
    const k = st.keys
    const fwd = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0)
    const side = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0)
    // Wanted velocity on the floor, in the direction you face; diagonal is no faster than straight.
    const sin = Math.sin(st.yaw), cos = Math.cos(st.yaw)
    let tx = -sin * fwd + cos * side, tz = -cos * fwd - sin * side
    const tl = Math.hypot(tx, tz)
    const speed = WALK_SPEED * (st.run ? RUN_FACTOR : 1)
    if (tl > 0) { tx = (tx / tl) * speed; tz = (tz / tl) * speed }
    // Speed up and slow down smoothly instead of starting and stopping dead.
    const a = 1 - Math.exp(-ACCEL * dt)
    st.vx += (tx - st.vx) * a
    st.vz += (tz - st.vz) * a
    let moving = tl > 0
    if (Math.hypot(st.vx, st.vz) > 0.01) {
      const [nx, nz] = step(st.x, st.z, st.vx * dt, st.vz * dt, pieces.current, bounds.current.hw, bounds.current.hd)
      // Against a wall: keep only the part of the speed that slides along it.
      if (dt > 0) { st.vx = (nx - st.x) / dt; st.vz = (nz - st.z) / dt }
      st.x = nx; st.z = nz
      moving = true
    } else {
      st.vx = st.vz = 0
    }
    const floor = getSurfaceElevationAt(st.x, st.z, bounds.current.subFloors)
    if (Math.abs(floor + EYE_HEIGHT - st.eye) > 0.002) moving = true
    apply()
    if (moving) {
      invalidate()
      if (document.pointerLockElement === gl.domElement) aimRef?.current?.move()
    }
  })

  return null
}
