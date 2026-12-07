// Ported from 2d_floorplan (src/rooms.js, room detection only). Used by Import Drawing to turn a plan image/PDF into spaces.
import { isSolidWall } from './planKinds.js';

const CELL = 0.05;
const MIN_AREA = 0.6; // m², ignore slivers between walls

export function pointInPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distToSegment(px, py, w) {
  const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - w.a.x) * dx + (py - w.a.y) * dy) / l2)) : 0;
  return Math.hypot(px - (w.a.x + t * dx), py - (w.a.y + t * dy));
}

// Enclosed free spaces between walls, as polygons in plan meters.
// Walls are rasterized, the outside is flooded from the border, and every remaining pocket is a room.
// Railings, glass balustrades and fences are outdoor edges: they do not enclose rooms.
export function detectRoomPolygons(plan) {
  const walls = plan.walls.filter(isSolidWall);
  if (!walls.length) return [];
  const pad = 0.5;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of walls) {
    minX = Math.min(minX, w.a.x, w.b.x); maxX = Math.max(maxX, w.a.x, w.b.x);
    minY = Math.min(minY, w.a.y, w.b.y); maxY = Math.max(maxY, w.a.y, w.b.y);
  }
  minX -= pad; minY -= pad; maxX += pad; maxY += pad;
  const W = Math.ceil((maxX - minX) / CELL) + 1, H = Math.ceil((maxY - minY) / CELL) + 1;
  if (W * H > 4_000_000) return [];

  const solid = new Uint8Array(W * H);
  for (const w of walls) {
    const half = w.thickness / 2 + 0.012; // tiny overlap closes corners that miss by a hair
    const x0 = Math.max(0, Math.floor((Math.min(w.a.x, w.b.x) - half - minX) / CELL)), x1 = Math.min(W - 1, Math.ceil((Math.max(w.a.x, w.b.x) + half - minX) / CELL));
    const y0 = Math.max(0, Math.floor((Math.min(w.a.y, w.b.y) - half - minY) / CELL)), y1 = Math.min(H - 1, Math.ceil((Math.max(w.a.y, w.b.y) + half - minY) / CELL));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (distToSegment(minX + (x + 0.5) * CELL, minY + (y + 0.5) * CELL, w) <= half) solid[y * W + x] = 1;
    }
  }

  const label = new Int32Array(W * H); // 0 unvisited, -1 solid, >0 component id
  for (let i = 0; i < solid.length; i++) if (solid[i]) label[i] = -1;
  const stack = new Int32Array(W * H);
  const flood = (start, id) => {
    let sp = 0, count = 0;
    stack[sp++] = start; label[start] = id;
    while (sp) {
      const c = stack[--sp]; count++;
      const x = c % W, y = (c / W) | 0;
      if (x > 0 && label[c - 1] === 0) { label[c - 1] = id; stack[sp++] = c - 1; }
      if (x < W - 1 && label[c + 1] === 0) { label[c + 1] = id; stack[sp++] = c + 1; }
      if (y > 0 && label[c - W] === 0) { label[c - W] = id; stack[sp++] = c - W; }
      if (y < H - 1 && label[c + W] === 0) { label[c + W] = id; stack[sp++] = c + W; }
    }
    return count;
  };
  flood(0, 1); // the outside: the padded border is always free

  const keep = new Set(); // pocket ids big enough to be rooms
  let nextId = 2;
  for (let i = 0; i < label.length; i++) {
    if (label[i] !== 0) continue;
    const id = nextId++;
    if (flood(i, id) * CELL * CELL >= MIN_AREA) keep.add(id);
  }
  const pockets = new Map(); // id -> cell indices
  for (let i = 0; i < label.length; i++) {
    const id = label[i];
    if (keep.has(id)) (pockets.get(id) ?? pockets.set(id, []).get(id)).push(i);
  }

  const polys = [];
  for (const [id, list] of pockets) {
    const ring = traceOuter(list, id, label, W, H);
    if (!ring) continue;
    const pts = simplify(ring).map(([vx, vy]) => ({ x: round(minX + vx * CELL), y: round(minY + vy * CELL) }));
    if (pts.length < 3) continue;
    let sx = 0, sy = 0;
    for (const c of list) { sx += c % W; sy += (c / W) | 0; }
    const cx = minX + (sx / list.length + 0.5) * CELL, cy = minY + (sy / list.length + 0.5) * CELL;
    // Label point: the free cell of this room nearest its centroid (centroids of L-shapes can fall outside).
    let best = list[0], bd = Infinity;
    for (const c of list) {
      const d = Math.hypot(minX + ((c % W) + 0.5) * CELL - cx, minY + (((c / W) | 0) + 0.5) * CELL - cy);
      if (d < bd) { bd = d; best = c; }
    }
    polys.push({
      points: pts,
      area: round(list.length * CELL * CELL),
      cx: round(minX + ((best % W) + 0.5) * CELL),
      cy: round(minY + (((best / W) | 0) + 0.5) * CELL),
    });
  }
  return polys.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
}

const round = v => Math.round(v * 1000) / 1000;

// Boundary of a pocket: directed cell edges chained into loops; the largest loop is the outline.
function traceOuter(list, id, label, W, H) {
  const edges = new Map();
  const add = (x1, y1, x2, y2) => {
    const k = y1 * (W + 1) + x1;
    (edges.get(k) ?? edges.set(k, []).get(k)).push([x2, y2]);
  };
  for (const c of list) {
    const x = c % W, y = (c / W) | 0;
    if (y === 0 || label[c - W] !== id) add(x, y, x + 1, y);
    if (x === W - 1 || label[c + 1] !== id) add(x + 1, y, x + 1, y + 1);
    if (y === H - 1 || label[c + W] !== id) add(x + 1, y + 1, x, y + 1);
    if (x === 0 || label[c - 1] !== id) add(x, y + 1, x, y);
  }
  let best = null, bestArea = 0;
  while (edges.size) {
    const [startKey] = edges.keys();
    let cx = startKey % (W + 1), cy = (startKey / (W + 1)) | 0;
    const sx = cx, sy = cy, ring = [];
    for (let guard = 0; guard < 4_000_000; guard++) {
      ring.push([cx, cy]);
      const k = cy * (W + 1) + cx, outs = edges.get(k);
      if (!outs) break;
      const [nx, ny] = outs.pop();
      if (!outs.length) edges.delete(k);
      cx = nx; cy = ny;
      if (cx === sx && cy === sy) break;
    }
    let area = 0;
    for (let i = 0; i < ring.length; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length]; area += x1 * y2 - x2 * y1; }
    if (Math.abs(area) > bestArea) { bestArea = Math.abs(area); best = ring; }
  }
  return best;
}

function simplify(ring) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[(i + ring.length - 1) % ring.length], c = ring[i], n = ring[(i + 1) % ring.length];
    if ((c[0] - p[0]) * (n[1] - c[1]) - (c[1] - p[1]) * (n[0] - c[0]) !== 0) out.push(c);
  }
  return out;
}
