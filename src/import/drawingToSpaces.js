import { detectRoomPolygons, pointInPolygon } from './rooms.js'
import { uid } from '../utils/spaceUtils.js'
import { EDGE_KINDS, OPENING, isSolidWall } from '../utils/zoneShell.js'

// Turns a plan built from an imported drawing ({ walls, rooms, zones } in meters, see ai.js buildPlan) into
// planner spaces: one zone named after the drawing, holding a sub-space per enclosed room and per outdoor area.
// Each sub-space is centered on its own origin, like every planner space: width × depth is its bounding box,
// and floorPolygon ([x, z] pairs around that center) is set only when the room is not a rectangle.

const r2 = (v) => Math.round(v * 100) / 100

// Outdoor surfaces the AI can name -> planner floor materials. Pools and sand have no planner material,
// so they get the closest stand-in and the import report says so.
const SURFACE_MATERIAL = {
  'teak-deck': 'deck-teak',
  'wpc-deck': 'deck-wpc-brown',
  pavers: 'stone',
  concrete: 'concrete',
  'tile-terra': 'terrazzo',
  grass: 'natural-lawn',
  mulch: 'natural-lawn',
  gravel: 'stone',
  'stone-light': 'stone',
  sand: 'terrazzo',
}
const ZONE_DEFAULT_MATERIAL = { deck: 'deck-teak', lawn: 'natural-lawn', pool: 'terrazzo', sand: 'terrazzo', path: 'stone' }
const STAND_INS = { pool: 'pool shown as a terrazzo floor', sand: 'sand shown as terrazzo' }

// Indoor floor guessed from the room name; every room can be changed afterwards.
function roomMaterial(name) {
  const n = name.toLowerCase()
  if (/bath|wc|toilet|shower|powder|ensuite|en-suite/.test(n)) return 'marble'
  if (/bed|master|guest|suite|nursery/.test(n)) return 'oak'
  if (/kitchen|pantry|laundry|utility|scullery/.test(n)) return 'stone'
  if (/garage|storage|store|plant|service/.test(n)) return 'concrete'
  return 'pearl'
}

// Outlines are traced on a 5 cm grid, which leaves little steps where walls meet. A step shorter than minEdge is
// removed by moving the wall after it into line, then repeated corners are merged. Only axis-aligned outlines.
function cleanOutline(points, minEdge = 0.15) {
  let pts = points.map((p) => ({ ...p }))
  const same = (a, b) => Math.abs(a - b) < 1e-6
  for (let pass = 0; pass < 50 && pts.length > 4; pass++) {
    let changed = false
    for (let i = 0; i < pts.length && pts.length > 4; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], c = pts[(i + 2) % pts.length]
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      if (len >= minEdge || len === 0) continue
      if (same(a.y, b.y) && same(b.x, c.x)) { b.x = a.x; c.x = a.x; changed = true }        // short horizontal step
      else if (same(a.x, b.x) && same(b.y, c.y)) { b.y = a.y; c.y = a.y; changed = true }   // short vertical step
    }
    // Merge repeated points, then drop corners that sit on a straight line.
    pts = pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]; return !(same(p.x, q.x) && same(p.y, q.y)) })
    pts = pts.filter((p, i) => {
      const prev = pts[(i - 1 + pts.length) % pts.length], next = pts[(i + 1) % pts.length]
      return !((same(prev.x, p.x) && same(p.x, next.x)) || (same(prev.y, p.y) && same(p.y, next.y)))
    })
    if (!changed) break
  }
  return pts.length >= 3 ? pts : points
}

function boxOf(points) {
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, d: y1 - y0 }
}

// underlay: { src, w, h } = the original drawing and its size in meters (its top-left is the plan's origin).
export function drawingToSpaces(plan, { name = 'Imported floor plan', underlay = null } = {}) {
  const rooms = plan.rooms || []
  const polys = detectRoomPolygons({ walls: plan.walls || [] })
  const used = new Set()
  const names = new Map() // name -> times used, so two "Bedroom"s become "Bedroom" and "Bedroom 2"
  const unique = (n) => {
    const k = (names.get(n) || 0) + 1
    names.set(n, k)
    return k === 1 ? n : `${n} ${k}`
  }

  let unnamed = 0
  const roomSpaces = polys.map((poly) => {
    const labels = rooms.filter((r) => !used.has(r) && pointInPolygon(r, poly.points))
    labels.forEach((r) => used.add(r))
    const label = labels.map((r) => r.name).filter(Boolean).join(' / ') || `Room ${++unnamed}`
    const outline = cleanOutline(poly.points)
    const { cx, cy, w, d } = boxOf(outline)
    return {
      id: uid('sub'),
      name: unique(label),
      width: r2(w),
      depth: r2(d),
      multiplier: 1,
      floorMaterial: roomMaterial(label),
      floorPolygon: outline.length === 4 ? null : outline.map((p) => [r2(p.x - cx), r2(p.y - cy)]),
      planX: r2(cx), // center in the drawing, for the zone's full floor plan view
      planZ: r2(cy),
      items: [],
    }
  })

  const standIns = new Set()
  const zoneSpaces = (plan.zones || []).map((z) => {
    // A pool's surface is its edge (coping); the pool itself is the floor here.
    const material = (z.type === 'pool' ? null : SURFACE_MATERIAL[z.surface]) || ZONE_DEFAULT_MATERIAL[z.type] || 'stone'
    if (STAND_INS[z.type]) standIns.add(STAND_INS[z.type])
    const hw = r2(z.w / 2), hd = r2(z.d / 2)
    return {
      id: uid('sub'),
      name: unique(z.name || 'Outdoor area'),
      width: r2(z.w),
      depth: r2(z.d),
      multiplier: 1,
      floorMaterial: material,
      floorPolygon: null,
      planX: r2(z.x), // zone x / y are its center in the drawing
      planZ: r2(z.y),
      items: [],
      // A raised deck keeps its height as a deck covering the whole area; products placed on it sit on top.
      ...(z.elevation > 0.05 && {
        subFloors: [{
          id: uid('subfloor'),
          name: `${z.name || 'Deck'} (raised)`,
          points: [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]],
          material,
          elevation: r2(z.elevation),
        }],
      }),
    }
  })

  let subSpaces = [...roomSpaces, ...zoneSpaces]
  let fallback = false
  if (!subSpaces.length) {
    // Nothing enclosed and no outdoor areas: one space the size of everything drawn, so the import is not empty.
    const pts = (plan.walls || []).flatMap((w) => [w.a, w.b])
    if (!pts.length) return { error: 'No walls, rooms or outdoor areas were found in this drawing.' }
    const { cx, cy, w, d } = boxOf(pts)
    if (w < 0.5 || d < 0.5) return { error: 'The walls found in this drawing do not enclose any area.' }
    fallback = true
    subSpaces = [{ id: uid('sub'), name: 'Floor plan', width: r2(w), depth: r2(d), multiplier: 1, floorMaterial: 'pearl', floorPolygon: null, planX: r2(cx), planZ: r2(cy), items: [] }]
  }

  const named = rooms.filter((r) => r.name).length
  const missed = rooms.filter((r) => r.name && !used.has(r)).map((r) => r.name)
  const report = [
    fallback
      ? 'No enclosed rooms were found, so the whole drawing became one space. Add rooms with + Space, or try a clearer drawing.'
      : `${roomSpaces.length} rooms${zoneSpaces.length ? ` and ${zoneSpaces.length} outdoor areas` : ''} found.`,
    named && !fallback ? `${named - missed.length} of ${named} named rooms were enclosed by walls.` : '',
    missed.length ? `Not enclosed (walls open in the drawing), so not added: ${missed.join(', ')}.` : '',
    unnamed ? `${unnamed} enclosed areas had no name and were called Room 1, Room 2, …` : '',
    standIns.size ? `No water or sand material in the planner: ${[...standIns].join(', ')}.` : '',
    (plan.walls || []).length
      ? 'Walls, doors and windows show in the zone\'s full floor plan (click the zone name). Each space is its floor area.'
      : '',
  ].filter(Boolean)

  // Walls and openings in drawing meters (same frame as planX / planZ), for the zone's full floor plan view.
  // A wall is { a, b, thickness, kind? }; an opening is { wall: index, t: 0-1 along it, width, type: door|window }.
  const shell = (plan.walls || []).length
    ? {
        wallHeight: r2(plan.wallHeight || 2.7),
        walls: plan.walls.map((w) => ({ a: { ...w.a }, b: { ...w.b }, thickness: w.thickness || 0.15, ...(w.kind && { kind: w.kind }) })),
        openings: (plan.openings || []).map((o) => ({ wall: o.wall, t: o.t, width: o.width, type: o.type === 'window' ? 'window' : 'door' })),
      }
    : null

  return {
    space: {
      id: uid('space'),
      name,
      hasSubSpaces: true,
      subSpaces,
      ...(shell && { shell }),
      ...(underlay && { underlay: { src: underlay.src, x: 0, y: 0, w: r2(underlay.w), h: r2(underlay.h) } }),
    },
    report,
  }
}

// ── One direct space ──
// The same drawing as a single space (no sub-spaces): the floor is the box around everything drawn, the walls
// become the room's own walls (centered like every space), and rooms or outdoor areas whose finish differs from
// the main floor become sub-floors so they still show. Room walls have no openings, so doors are left as gaps and
// each window keeps a low wall under its sill.

const WALL_FINISH = { solid: 'wall-plaster-white', railing: 'wall-wpc-charcoal', fence: 'wall-wpc-teak', glass: 'curtain-clear' }

// A wall (drawing meters) cut at its openings: [{ a, b, height }] pieces, a and b in meters along the wall.
function wallPieces(w, wi, openings, height) {
  const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
  const cuts = openings
    .filter((o) => o.wall === wi)
    .map((o) => {
      const spec = OPENING[o.type] || OPENING.door
      const half = Math.min(o.width || spec.width, len - 0.1) / 2
      const c = Math.min(Math.max(o.t * len, half + 0.05), len - half - 0.05)
      return { from: c - half, to: c + half, type: o.type, sill: spec.sill }
    })
    .filter((c) => c.to - c.from > 0.1)
    .sort((p, q) => p.from - q.from)
  const out = []
  let at = 0
  cuts.forEach((c) => {
    if (c.from > at + 0.02) out.push({ a: at, b: c.from, height })
    if (c.type === 'window' && c.sill > 0.1) out.push({ a: c.from, b: c.to, height: c.sill, window: true })
    at = Math.max(at, c.to)
  })
  if (len > at + 0.02) out.push({ a: at, b: len, height })
  return out
}

export function drawingToDirectSpace(plan, { name = 'Imported floor plan', underlay = null } = {}) {
  const walls = plan.walls || []
  const zones = plan.zones || []
  const pts = [
    ...walls.flatMap((w) => [w.a, w.b]),
    ...zones.flatMap((z) => [{ x: z.x - z.w / 2, y: z.y - z.d / 2 }, { x: z.x + z.w / 2, y: z.y + z.d / 2 }]),
  ]
  if (!pts.length) return { error: 'No walls or outdoor areas were found in this drawing.' }
  const box = boxOf(pts)
  if (box.w < 0.5 || box.d < 0.5) return { error: 'The walls found in this drawing do not enclose any area.' }
  const { cx, cy } = box
  const local = (p) => [r2(p.x - cx), r2(p.y - cy)]

  // Rooms, as in the sub-space import, to pick the main floor finish and to name the sub-floors.
  const rooms = plan.rooms || []
  const used = new Set()
  const roomAreas = detectRoomPolygons({ walls }).map((poly) => {
    const labels = rooms.filter((r) => !used.has(r) && pointInPolygon(r, poly.points))
    labels.forEach((r) => used.add(r))
    const label = labels.map((r) => r.name).filter(Boolean).join(' / ') || 'Room'
    const outline = cleanOutline(poly.points)
    const b = boxOf(outline)
    return { name: label, material: roomMaterial(label), outline, area: b.w * b.d }
  })
  const byMaterial = new Map()
  roomAreas.forEach((r) => byMaterial.set(r.material, (byMaterial.get(r.material) || 0) + r.area))
  const floorMaterial = [...byMaterial.entries()].sort((p, q) => q[1] - p[1])[0]?.[0] || (zones.length && !walls.length ? 'stone' : 'pearl')

  const subFloors = []
  roomAreas.forEach((r) => {
    if (r.material === floorMaterial) return
    subFloors.push({ id: uid('subfloor'), name: r.name, points: r.outline.map(local), material: r.material, elevation: 0.01 })
  })
  const standIns = new Set()
  zones.forEach((z) => {
    const material = (z.type === 'pool' ? null : SURFACE_MATERIAL[z.surface]) || ZONE_DEFAULT_MATERIAL[z.type] || 'stone'
    if (STAND_INS[z.type]) standIns.add(STAND_INS[z.type])
    const x0 = z.x - z.w / 2, x1 = z.x + z.w / 2, y0 = z.y - z.d / 2, y1 = z.y + z.d / 2
    subFloors.push({
      id: uid('subfloor'),
      name: z.name || 'Outdoor area',
      points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }].map(local),
      material,
      elevation: r2(Math.max(z.elevation || 0, 0.02)),
    })
  })

  const wallHeight = r2(plan.wallHeight || 2.7)
  const openings = plan.openings || []
  const spaceWalls = []
  walls.forEach((w, wi) => {
    const kind = isSolidWall(w) ? 'solid' : w.kind
    const edge = EDGE_KINDS[kind]
    const height = edge ? edge.height : wallHeight
    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)
    if (len < 0.05) return
    const ux = (w.b.x - w.a.x) / len, uy = (w.b.y - w.a.y) / len
    const at = (m) => ({ x: w.a.x + ux * m, y: w.a.y + uy * m })
    const pieces = edge ? [{ a: 0, b: len, height }] : wallPieces(w, wi, openings, height)
    pieces.forEach((piece) => {
      spaceWalls.push({
        id: uid('wall'),
        name: `${piece.window ? 'Under window' : edge ? kind[0].toUpperCase() + kind.slice(1) : 'Wall'} ${spaceWalls.length + 1}`,
        points: [local(at(piece.a)), local(at(piece.b))],
        material: WALL_FINISH[kind] || WALL_FINISH.solid,
        height: r2(piece.height),
        thickness: r2(edge ? Math.max(edge.thickness, 0.05) : w.thickness || 0.15),
      })
    })
  })

  const doors = openings.filter((o) => o.type !== 'window').length
  const windows = openings.length - doors
  const report = [
    `One space of ${r2(box.w)} × ${r2(box.d)} m (the box around everything drawn).`,
    walls.length
      ? `${spaceWalls.length} wall pieces${doors ? `; ${doors === 1 ? '1 door' : `${doors} doors`} left open` : ''}${
          windows ? `; ${windows === 1 ? '1 window' : `${windows} windows`} as a low wall under the sill` : ''
        }.`
      : '',
    subFloors.length ? `${subFloors.length} ${subFloors.length === 1 ? 'room or outdoor area' : 'rooms or outdoor areas'} with their own finish became sub-floors.` : '',
    standIns.size ? `No water or sand material in the planner: ${[...standIns].join(', ')}.` : '',
  ].filter(Boolean)

  return {
    space: {
      id: uid('space'),
      name,
      hasSubSpaces: false,
      width: r2(box.w),
      depth: r2(box.d),
      multiplier: 1,
      floorMaterial,
      floorPolygon: null,
      items: [],
      walls: spaceWalls,
      subFloors,
      subSpaces: [],
      // The drawing, moved so the space's center is the origin like everything else in it.
      ...(underlay && { underlay: { src: underlay.src, x: r2(-cx), y: r2(-cy), w: r2(underlay.w), h: r2(underlay.h) } }),
    },
    report,
    areas: roomAreas.map((r) => r.name).concat(zones.map((z) => z.name || 'Outdoor area')),
  }
}
