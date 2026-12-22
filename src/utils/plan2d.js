// Geometry for the 2D plan editor (components/PlanCanvas2D.jsx), in world meters: a point is [x, z], plan x is
// world x and plan y (down the screen) is world z. Adapted from 2d_floorplan's editor2d.js and the snapping and
// dragging rules the 3D view used for drawing.

import { wallJoints } from './wallMesh'
import { OPENING, openingCutout, openingType } from './zoneShell'

export const DEFAULT_WALL_THICKNESS = 0.16
export const DEFAULT_WALL_HEIGHT = 3.0

// A drawn wall that ends where it starts is a loop.
export const wallClosed = (pts) =>
  Array.isArray(pts) && pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]

// Every straight piece of every wall, ready to draw: its outline split around doors and windows, with each end
// cut to meet its neighbours (utils/wallMesh.js wallJoints, the same cuts as the 3D walls).
//   { wallId, seg, a, b, len, u, n, T, H, polys: [[x, z][]], openings: [{ oi, c, half, type, hinge, far }], lo, hi }
// lo, hi: the stretch along the piece (m) that openings keep to, clear of its corners.
// u runs a -> b, n = (-uz, ux) is the piece's left (the +z side of its 3D frame).
export function wallPieces(walls) {
  const segs = []
  for (const w of walls) {
    const p = w.points || []
    for (let i = 0; i + 1 < p.length; i++) segs.push({ key: `${w.id}:${i}`, a: p[i], b: p[i + 1], T: w.thickness ?? DEFAULT_WALL_THICKNESS })
  }
  const joints = wallJoints(segs)
  const out = []
  for (const w of walls) {
    const p = w.points || []
    const T = w.thickness ?? DEFAULT_WALL_THICKNESS
    const H = w.height ?? DEFAULT_WALL_HEIGHT
    for (let i = 0; i + 1 < p.length; i++) {
      const a = p[i], b = p[i + 1]
      const dx = b[0] - a[0], dz = b[1] - a[1]
      const len = Math.hypot(dx, dz)
      if (len < 0.05) continue
      const u = [dx / len, dz / len]
      const n = [-u[1], u[0]]
      const joint = joints.get(`${w.id}:${i}`) || { a: { p: 0, m: 0 }, b: { p: len, m: len } }
      // Openings stay clear of the ends, which a corner cut can pull in by up to half the wall's thickness.
      const lo = Math.max(0, Math.max(joint.a.p, joint.a.m)) + 0.05
      const hi = Math.min(len, Math.min(joint.b.p, joint.b.m)) - 0.05
      const openings = []
      ;(w.openings || []).forEach((o, oi) => {
        if ((o.seg | 0) !== i) return
        const k = openingCutout(o, len, H)
        if (!k || hi - lo <= k.half * 2) return
        openings.push({ oi, type: k.type, half: k.half, c: Math.max(lo + k.half, Math.min(hi - k.half, k.c)), flip: Boolean(o.flip) })
      })
      openings.sort((x, y) => x.c - y.c)
      // The solid stretches between the openings. Each is a quad; at the piece's ends it takes the joint's cut.
      const h = T / 2
      const at = (x, k) => [a[0] + u[0] * x + n[0] * k, a[1] + u[1] * x + n[1] * k]
      const polys = []
      let s0 = null // null: the piece's start (joint cut)
      const push = (from, to) => {
        const pA = from == null ? joint.a.p : from, mA = from == null ? joint.a.m : from
        const pB = to == null ? joint.b.p : to, mB = to == null ? joint.b.m : to
        if (Math.max(pB, mB) - Math.min(pA, mA) < 0.005) return
        polys.push([at(pA, h), at(pB, h), at(mB, -h), at(mA, -h)])
      }
      for (const o of openings) {
        push(s0, o.c - o.half)
        s0 = o.c + o.half
      }
      push(s0, null)
      out.push({ wallId: w.id, seg: i, a, b, len, u, n, T, H, polys, openings, at, lo, hi })
    }
  }
  return out
}

// Distance from point p to the segment a-b, and where along it (0-1) the nearest point is.
export function segmentDistance(p, a, b) {
  const sx = b[0] - a[0], sz = b[1] - a[1]
  const l2 = sx * sx + sz * sz
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * sx + (p[1] - a[1]) * sz) / l2))
  const qx = a[0] + sx * t, qz = a[1] + sz * t
  return { d: Math.hypot(p[0] - qx, p[1] - qz), t, q: [qx, qz] }
}

export function pointInPolygon(p, pts) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j]
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

// What drawing points can snap to: corners of the floor, walls, sub-floors and the draft, and the lines of the
// walls and the floor's edge (for a T-junction). skip({ kind, id, index }) leaves out the point being dragged.
export function snapTargets({ width, depth, floorPolygon, walls, subFloors, draftPoints, skip }) {
  const pts = []
  const segs = []
  const corners =
    floorPolygon?.length >= 3
      ? floorPolygon
      : [[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [-width / 2, depth / 2]]
  corners.forEach((p, i) => {
    pts.push(p)
    segs.push([p, corners[(i + 1) % corners.length]])
  })
  for (const w of walls) {
    const wp = w.points || []
    // A wall point being dragged snaps to neither itself nor the pieces it pulls along (a loop's ends are one).
    const dragged = (i) =>
      skip?.kind === 'wall' && skip.id === w.id &&
      (i === skip.index || (wallClosed(wp) && (i === 0 || i === wp.length - 1) && (skip.index === 0 || skip.index === wp.length - 1)))
    wp.forEach((p, i) => {
      if (!dragged(i)) pts.push(p)
      if (i > 0 && !dragged(i) && !dragged(i - 1)) segs.push([wp[i - 1], p])
    })
  }
  for (const sf of subFloors) {
    ;(sf.points || []).forEach((p, i) => {
      if (!(skip?.kind === 'subfloor' && skip.id === sf.id && skip.index === i)) pts.push(p)
    })
  }
  ;(draftPoints || []).forEach((p, i) => {
    if (!(skip?.kind === 'draft' && skip.index === i)) pts.push(p)
  })
  return { pts, segs }
}

// Drawing snap, from 2d_floorplan (editor2d.js snapPoint): first to a corner, then onto a wall line or the floor's
// edge, then to the grid, keeping a nearly straight line from the previous point straight (ortho). free (Alt)
// places exactly. Returns { p: [x, z], mark: { x, z, kind: 'point' | 'line' } | null }, inside the space.
export function snapPoint(raw, { targets, tol, grid, prev = null, ortho = false, free = false, width, depth }) {
  const halfW = width / 2, halfD = depth / 2
  const clamp = (x, z) => [Math.max(-halfW, Math.min(halfW, x)), Math.max(-halfD, Math.min(halfD, z))]
  const r2 = (v) => Number(v.toFixed(2))
  const [px, pz] = clamp(raw[0], raw[1])
  if (free || !targets) return { p: [r2(px), r2(pz)], mark: null }

  let best = null
  for (const [x, z] of targets.pts) {
    const d = Math.hypot(x - px, z - pz)
    if (d < tol && (!best || d < best.d)) best = { d, x, z }
  }
  if (best) return { p: [r2(best.x), r2(best.z)], mark: { x: best.x, z: best.z, kind: 'point' } }

  let x = Math.round(px / grid) * grid
  let z = Math.round(pz / grid) * grid
  if (ortho && prev) {
    const dx = px - prev[0], dz = pz - prev[1]
    const ang = Math.abs(Math.atan2(dz, dx)) % (Math.PI / 2)
    if (Math.min(ang, Math.PI / 2 - ang) < (4 * Math.PI) / 180 && Math.hypot(dx, dz) > 0.2) {
      if (Math.abs(dx) > Math.abs(dz)) z = prev[1]
      else x = prev[0]
    }
  }
  let near = null
  for (const [a, b] of targets.segs) {
    const s = segmentDistance([x, z], a, b)
    if (s.d < tol * 0.7 && (!near || s.d < near.d)) near = s
  }
  if (near) {
    const [cx, cz] = clamp(near.q[0], near.q[1])
    return { p: [r2(cx), r2(cz)], mark: { x: near.q[0], z: near.q[1], kind: 'line' } }
  }
  const [cx, cz] = clamp(x, z)
  return { p: [r2(cx), r2(cz)], mark: null }
}

// Moving a whole wall by (dx, dz): its points snap onto another wall's point (a corner) or line (a T) within tol.
// Returns { dx, dz, x, z, kind } for the snap, or null.
export function wallMoveSnap(pts, dx, dz, targetPts, targetSegs, tol) {
  let best = null
  for (const [px, pz] of pts) {
    const x = px + dx, z = pz + dz
    for (const [qx, qz] of targetPts) {
      const dist = Math.hypot(qx - x, qz - z)
      if (dist < tol && (!best || dist < best.dist)) best = { dist, dx: qx - px, dz: qz - pz, x: qx, z: qz, kind: 'point' }
    }
  }
  if (best) return best
  for (const [px, pz] of pts) {
    const x = px + dx, z = pz + dz
    for (const [a, b] of targetSegs) {
      const sx = b[0] - a[0], sz = b[1] - a[1]
      const l2 = sx * sx + sz * sz
      if (l2 < 1e-6) continue
      const t = ((x - a[0]) * sx + (z - a[1]) * sz) / l2
      if (t <= 0 || t >= 1) continue
      const qx = a[0] + sx * t, qz = a[1] + sz * t
      const dist = Math.hypot(qx - x, qz - z)
      if (dist < tol && (!best || dist < best.dist)) best = { dist, dx: qx - px, dz: qz - pz, x: qx, z: qz, kind: 'line' }
    }
  }
  return best
}

const MIN_OPENING = 0.5 // m: the narrowest a door or window is made to fit a short side
const OTHER_WALL_REACH = 0.5 // m: how near the pointer must be to another wall to take the opening there
const MIN_HOST_HEIGHT = 1.8 // m: lower walls (railings, fences) take no openings from other walls

// Where an opening of the given width fits on a piece, nearest to `along` (m from the piece's start): clear of the
// corners and of the other openings, narrower when no free stretch takes its full width. { c, width } or null.
function fitOnPiece(pc, width, along, skipOi, free) {
  const gaps = []
  let from = pc.lo
  for (const o of pc.openings) {
    if (o.oi === skipOi) continue
    gaps.push([from, o.c - o.half])
    from = Math.max(from, o.c + o.half)
  }
  gaps.push([from, pc.hi])
  const room = ([a, b]) => Math.floor((b - a - 0.002) * 100) / 100
  const full = gaps.filter((g) => room(g) >= width)
  const usable = full.length ? full : gaps.filter((g) => room(g) >= Math.min(MIN_OPENING, width)).sort((a, b) => room(b) - room(a)).slice(0, 1)
  let best = null
  for (const g of usable) {
    const w = Math.min(width, room(g))
    const clamp = (c) => Math.max(g[0] + w / 2, Math.min(g[1] - w / 2, c))
    const c = clamp(free ? along : Math.round(clamp(along) / 0.05) * 0.05)
    const d = Math.abs(c - along)
    if (!best || d < best.d) best = { d, c, width: w }
  }
  return best
}

// A door or window follows the pointer p onto the nearest wall side with room for it, on its own wall or on another
// one close to the pointer, in 5 cm steps (free: exact). `opening` is it as it was when the drag began, so one that
// was narrowed for a short side gets its width back on a longer one. otherWalls: false keeps it on its own wall.
// Returns { walls, wallId, oi, changed } (wallId and oi: where it is now), or null when it fits nowhere.
export function moveOpening(walls, wallId, oi, opening, p, { free = false, otherWalls = true } = {}) {
  const width = opening.width || OPENING[openingType(opening.type)].width
  let best = null
  for (const pc of wallPieces(walls)) {
    const own = pc.wallId === wallId
    const s = segmentDistance(p, pc.a, pc.b)
    if (!own && (!otherWalls || s.d > OTHER_WALL_REACH || pc.H < MIN_HOST_HEIGHT)) continue
    if (best && (s.d > best.d + 1e-6 || (s.d > best.d - 1e-6 && !own))) continue
    const fit = fitOnPiece(pc, width, s.t * pc.len, own ? oi : -1, free)
    if (!fit) continue
    const t = Number((fit.c / pc.len).toFixed(4))
    if (!openingCutout({ ...opening, t, width: fit.width }, pc.len, pc.H)) continue
    best = { d: s.d, wallId: pc.wallId, seg: pc.seg, t, width: fit.width }
  }
  if (!best) return null
  const next = { ...opening, seg: best.seg, t: best.t, width: best.width }
  if (best.wallId === wallId) {
    const cur = walls.find((w) => w.id === wallId).openings[oi]
    const changed = (cur.seg | 0) !== next.seg || Math.abs((cur.t ?? 0) - next.t) > 1e-4 || cur.width !== next.width
    return { walls: walls.map((w) => (w.id === wallId ? { ...w, openings: w.openings.map((o, i) => (i === oi ? next : o)) } : w)), wallId, oi, changed }
  }
  let nextOi = 0
  const out = walls.map((w) => {
    if (w.id === wallId) return { ...w, openings: w.openings.filter((_, i) => i !== oi) }
    if (w.id !== best.wallId) return w
    nextOi = (w.openings || []).length
    return { ...w, openings: [...(w.openings || []), next] }
  })
  return { walls: out, wallId: best.wallId, oi: nextOi, changed: true }
}

// A wall without its side `seg`, as what is left of it: nothing (it was the only side), one wall (an end side, or a
// side of a closed loop, which opens there) or two (a middle side). Doors and windows stay on their own sides; those
// on the removed side go with it. Returns [{ points, openings }].
export function removeWallSide(wall, seg) {
  const pts = wall?.points || []
  const n = pts.length - 1
  if (seg < 0 || seg >= n) return [{ points: pts, openings: wall?.openings || [] }]
  const part = (points, toSeg) => ({
    points,
    openings: (wall.openings || []).flatMap((o) => {
      const i = o.seg | 0
      const to = i === seg ? -1 : toSeg(i)
      return to >= 0 && to < points.length - 1 ? [{ ...o, seg: to }] : []
    }),
  })
  const parts = wallClosed(pts)
    ? [part([...pts.slice(seg + 1), ...pts.slice(1, seg + 1)], (i) => (i - seg - 1 + n) % n)]
    : [part(pts.slice(0, seg + 1), (i) => (i < seg ? i : -1)), part(pts.slice(seg + 1), (i) => i - seg - 1)]
  return parts.filter((x) => x.points.length >= 2)
}

// The corner angle at the last draft point, when the live segment is neither square nor straight on.
export function cornerAngle(prev, last, next) {
  if (!prev || !last || !next) return null
  const ax = prev[0] - last[0], az = prev[1] - last[1]
  const bx = next[0] - last[0], bz = next[1] - last[1]
  const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz)
  if (la < 1e-6 || lb < 0.05) return null
  const deg = (Math.acos(Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb)))) * 180) / Math.PI
  const r = Math.round(deg * 10) / 10
  return Math.abs(r - 90) < 0.5 || r > 179.5 ? null : r
}
