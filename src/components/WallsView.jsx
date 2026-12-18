import React, { useSyncExternalStore } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { BrickWall } from 'lucide-react'

// Walls view, adapted from 2d_floorplan (view3d.js updateCutaway): one setting for every 3D view of every space.
//   cutaway: walls between the camera and the room drop low as you orbit, so you can always see in
//   full:    every wall at full height     low: every wall dropped low     off: walls hidden
// Railings, fences and other low walls never block the view, so they stay as they are (except Off).
//
// A wall opts in with object.userData.wallView = { mid: [x, z], n: [nx, nz], low? }: its middle in its parent's
// coordinates and its facing direction. The object must stand on y = 0, so squashing its height lowers it.

export const WALL_VIEWS = ['cutaway', 'full', 'low', 'off']
export const WALL_VIEW_LABEL = { cutaway: 'Cutaway', full: 'Up', low: 'Down', off: 'Off' }
const LOW_SCALE = 0.11
const KEY = 'tcv.wallsView'

let mode = (() => {
  try {
    const v = localStorage.getItem(KEY)
    return WALL_VIEWS.includes(v) ? v : 'cutaway'
  } catch {
    return 'cutaway'
  }
})()
const listeners = new Set()

export function setWallsView(next) {
  if (!WALL_VIEWS.includes(next) || next === mode) return
  mode = next
  try { localStorage.setItem(KEY, next) } catch { /* private mode */ }
  listeners.forEach((l) => l())
}
export const cycleWallsView = () => setWallsView(WALL_VIEWS[(WALL_VIEWS.indexOf(mode) + 1) % WALL_VIEWS.length])

export function useWallsView() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l) },
    () => mode
  )
}

// Inside a <Canvas>: applies the walls view to every tagged wall each frame. enabled=false shows walls in full
// (used by the top-down 2D plan, where cutaway has no meaning).
const v = new THREE.Vector3()
export function WallsViewController({ enabled = true }) {
  const current = useWallsView()
  const invalidate = useThree((s) => s.invalidate)
  React.useEffect(() => { invalidate() }, [current, enabled, invalidate]) // views draw on demand
  const applied = React.useRef(null)
  useFrame(({ scene, camera }) => {
    const m = enabled ? current : 'full'
    // 'full' does not depend on the camera, and new walls start in full: once applied, there is nothing to do.
    if (m === 'full' && applied.current === 'full') return
    applied.current = m
    const walls = []
    scene.traverse((o) => { if (o.userData.wallView) walls.push(o) })
    if (!walls.length) return
    // Middles in world space, and the middle of all walls as the building's center.
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    const mids = walls.map((o) => {
      const [x, z] = o.userData.wallView.mid
      v.set(x, 0, z)
      if (o.parent) o.parent.localToWorld(v)
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z)
      return [v.x, v.z]
    })
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
    const camDx = camera.position.x - cx, camDz = camera.position.z - cz
    const camDist = Math.hypot(camDx, camDz) || 1
    const viewX = camDx / camDist, viewZ = camDz / camDist
    walls.forEach((o, i) => {
      const ud = o.userData.wallView
      o.visible = m !== 'off'
      let s = 1
      if (m === 'low' && !ud.low) s = LOW_SCALE
      else if (m === 'cutaway' && !ud.low) {
        const [mx, mz] = mids[i]
        const sideProj = (mx - cx) * viewX + (mz - cz) * viewZ
        const toX = camera.position.x - mx, toZ = camera.position.z - mz
        const toLen = Math.hypot(toX, toZ) || 1
        const faceAlign = Math.abs((ud.n[0] * toX + ud.n[1] * toZ) / toLen)
        if (sideProj > -0.35 && faceAlign > 0.26) s = LOW_SCALE
      }
      if (o.scale.y !== s) o.scale.y = s
    })
  })
  return null
}

// The toolbar button: shows the current view, a click moves to the next one (also the H key).
export function WallsViewButton({ className = '' }) {
  const current = useWallsView()
  return (
    <button
      type="button"
      onClick={cycleWallsView}
      title="Walls view: Cutaway → Up → Down → Off (H)"
      aria-label={`Walls view: ${WALL_VIEW_LABEL[current]}. Click for the next view.`}
      className={`inline-flex items-center gap-1.5 transition cursor-pointer ${className} ${
        current === 'cutaway' ? 'text-amber-700' : ''
      }`}
    >
      <BrickWall className="h-3.5 w-3.5" />
      Walls: {WALL_VIEW_LABEL[current]}
    </button>
  )
}
