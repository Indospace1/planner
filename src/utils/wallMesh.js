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
// joint (from wallJoints) instead cuts each end to fit its neighbours: { a: { p, m }, b: { p, m } } gives the end's
// x on the +z face (p) and the -z face (m); a slanted end is a miter, a flat one stops against a wall's face.
export function wallBodyGeometry(len, H, T, cutouts, extA = 0, extB = extA, joint = null) {
  const x0 = -extA, x1 = len + extB
  const shape = new THREE.Shape([[x0, 0], [x1, 0], [x1, H], [x0, H]].map(([x, y]) => new THREE.Vector2(x, y)))
  for (const k of cutouts) {
    const a = k.c - k.half, b = k.c + k.half
    shape.holes.push(new THREE.Path([[a, k.sill], [b, k.sill], [b, k.top], [a, k.top]].map(([x, y]) => new THREE.Vector2(x, y))))
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false })
  geo.translate(0, 0, -T / 2)
  if (joint && T > 0) {
    // The end vertices sit exactly on x0 / x1 (openings never reach the ends): slide each along x by its depth.
    const pos = geo.attributes.position
    const endX = (end, z) => end.m + ((z + T / 2) / T) * (end.p - end.m)
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      if (Math.abs(x - x0) < 1e-6) pos.setX(i, endX(joint.a, pos.getZ(i)))
      else if (Math.abs(x - x1) < 1e-6) pos.setX(i, endX(joint.b, pos.getZ(i)))
    }
    pos.needsUpdate = true
    geo.computeVertexNormals()
    geo.computeBoundingBox()
    geo.computeBoundingSphere()
  }
  return geo
}

// How every wall end meets its neighbours, so joined walls connect cleanly without overlapping.
// segs: [{ key, a: [x, z], b: [x, z], T }], every straight piece of every wall. Returns Map key -> joint for
// wallBodyGeometry, in each piece's own frame (x along it from a, +z on its left: n = (-uz, ux)).
//   - an end meeting exactly one other end: a miter, both sides cut where their faces cross;
//   - an end landing on the middle of another piece (a T): cut flat against that piece's near face;
//   - a free end, or a crowded junction: it ends square at its point.
export function wallJoints(segs, eps = 0.02) {
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1]]
  const cross = (p, q) => p[0] * q[1] - p[1] * q[0]
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1]
  const unit = (p) => { const l = Math.hypot(p[0], p[1]) || 1; return [p[0] / l, p[1] / l] }
  const items = segs
    .map((s) => {
      const d = sub(s.b, s.a), len = Math.hypot(d[0], d[1])
      if (len < 0.05) return null
      const u = [d[0] / len, d[1] / len]
      return { ...s, len, u, n: [-u[1], u[0]] }
    })
    .filter(Boolean)

  // Our face line at offset s along n crosses the other piece's face line (through P, direction v, normal n2,
  // offset s2): distance t from P along w (our direction pointing away from P, into our wall).
  const cut = (P, w, n, s, v, n2, s2) => {
    const c = cross(w, v)
    if (Math.abs(c) < 1e-6) return 0
    const q = sub([n2[0] * s2, n2[1] * s2], [n[0] * s, n[1] * s])
    return cross(q, v) / c
  }

  const endJoint = (it, atB) => {
    const P = atB ? it.b : it.a
    const w = atB ? [-it.u[0], -it.u[1]] : it.u // into our wall
    const h = it.T / 2
    const meets = []
    const ons = []
    for (const o of items) {
      if (o === it) continue
      for (const [Q, away] of [[o.a, o.u], [o.b, [-o.u[0], -o.u[1]]]]) {
        if (Math.hypot(Q[0] - P[0], Q[1] - P[1]) < eps) meets.push({ o, v: away })
      }
      // P on the middle of o (a T-junction)
      const r = dot(sub(P, o.a), o.u)
      if (r > eps && r < o.len - eps && Math.abs(cross(o.u, sub(P, o.a))) < eps) ons.push(o)
    }
    const square = { p: 0, m: 0 }
    let tp = 0, tm = 0
    if (meets.length === 1 && !ons.length) {
      const { o, v } = meets[0]
      const along = dot(w, v)
      if (along < -0.999) return square // straight on: the two ends simply touch
      if (along > 0.999) return square // folded back on itself: leave it
      const n2 = o.n
      // Pair the inner faces (towards the other wall) and the outer faces.
      const inner = Math.sign(dot(it.n, v)) || 1
      const inner2 = Math.sign(dot(n2, w)) || 1
      tp = cut(P, w, it.n, h, v, n2, (inner === 1 ? inner2 : -inner2) * o.T / 2)
      tm = cut(P, w, it.n, -h, v, n2, (inner === -1 ? inner2 : -inner2) * o.T / 2)
    } else if (ons.length === 1 && !meets.length) {
      const o = ons[0]
      const side = Math.sign(dot(o.n, w)) || 1 // the face of o that looks at our wall
      tp = cut(P, w, it.n, h, o.u, o.n, side * o.T / 2)
      tm = cut(P, w, it.n, -h, o.u, o.n, side * o.T / 2)
    } else {
      return square
    }
    // Very sharp corners would make long spikes: keep the cut within a few thicknesses.
    const lim = Math.max(it.T, 0.05) * 4
    tp = Math.max(-lim, Math.min(lim, tp))
    tm = Math.max(-lim, Math.min(lim, tm))
    // t runs into the wall from P; in the piece's frame x runs from a to b.
    return atB ? { p: -tp, m: -tm } : { p: tp, m: tm }
  }

  const out = new Map()
  for (const it of items) {
    const a = endJoint(it, false)
    const b = endJoint(it, true)
    out.set(it.key, { a, b: { p: it.len + b.p, m: it.len + b.m } })
  }
  return out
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
