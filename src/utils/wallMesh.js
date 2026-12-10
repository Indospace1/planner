import * as THREE from 'three'

// Wall pieces shared by the zone's 3D plan (ZonePlan3D) and a room's 3D view (SpaceCanvas3D), adapted from
// 2d_floorplan view3d.js buildWall. Local frame of one straight wall: x runs along it from its start, y is up,
// z is across it (the wall is centered on z = 0). Cutouts come from zoneShell.openingCutout.

export const doorMat = new THREE.MeshStandardMaterial({ color: '#7a4e2d', roughness: 0.65 })
export const trimMat = new THREE.MeshStandardMaterial({ color: '#f5f2ea', roughness: 0.5 })
export const glassMat = new THREE.MeshStandardMaterial({ color: '#bfe3f2', transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.1 })
export const frameLine = new THREE.LineBasicMaterial({ color: '#5b4636' })
export const SHARED_MATS = [doorMat, trimMat, glassMat, frameLine]

// The wall body: a len x H face extruded T deep, with a hole per cutout. extA / extB lengthen it past its start
// and end so neighbouring walls meet at the corners. UVs are in meters on every face.
export function wallBodyGeometry(len, H, T, cutouts, extA = 0, extB = extA) {
  const x0 = -extA, x1 = len + extB
  const shape = new THREE.Shape([[x0, 0], [x1, 0], [x1, H], [x0, H]].map(([x, y]) => new THREE.Vector2(x, y)))
  for (const k of cutouts) {
    const a = k.c - k.half, b = k.c + k.half
    shape.holes.push(new THREE.Path([[a, k.sill], [b, k.sill], [b, k.top], [a, k.top]].map(([x, y]) => new THREE.Vector2(x, y))))
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false })
  geo.translate(0, 0, -T / 2)
  return geo
}

// Door leaves, glass, frames and sills for the cutouts, as one group in the wall's frame.
export function openingFittings(cutouts, T) {
  const g = new THREE.Group()
  for (const k of cutouts) {
    const ow = k.half * 2, oh = k.top - k.sill, cx = k.c, cy = k.sill + oh / 2
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(ow, oh, T + 0.015)), frameLine)
    frame.position.set(cx, cy, 0)
    // Decoration only: three picks lines up to 1 m away, which would steal clicks near every opening.
    frame.raycast = () => {}
    if (k.type === 'window') {
      const pane = new THREE.Mesh(new THREE.BoxGeometry(ow, oh, 0.02), glassMat)
      pane.position.set(cx, cy, 0)
      const mullV = new THREE.Mesh(new THREE.BoxGeometry(0.03, oh, 0.045), doorMat)
      mullV.position.set(cx, cy, 0)
      const mullH = new THREE.Mesh(new THREE.BoxGeometry(ow, 0.03, 0.045), doorMat)
      mullH.position.set(cx, cy, 0)
      const sill = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.06, 0.035, T + 0.05), trimMat)
      sill.position.set(cx, k.sill, 0)
      g.add(pane, frame, mullV, mullH, sill)
    } else {
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, oh - 0.02, 0.045), doorMat)
      leaf.position.set(cx, cy, 0)
      leaf.castShadow = true
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), trimMat)
      knob.position.set(cx + ow * 0.34, Math.min(cy - 0.05, 1.0), 0.04)
      g.add(frame, leaf, knob)
    }
  }
  return g
}

// Frees the geometries of a group made here (the shared materials stay).
export function disposeGroup(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose?.()
    if (o.material && !SHARED_MATS.includes(o.material)) o.material.dispose?.()
  })
}
