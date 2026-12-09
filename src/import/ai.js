// Ported from 2d_floorplan (src/ai.js). Used by Import Drawing to turn a plan image/PDF into spaces.
import { detectWalls } from './underlay.js';
import { ZONE_TYPES, WALL_KINDS, MIN_ZONE, isSolidWall } from './planKinds.js';
import { getAuthHeaders } from '../services/authService.js';

const SEND_MAX = 1568;

async function post(payload) {
  const res = await fetch('/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json', ...getAuthHeaders() }, body: JSON.stringify(payload) });
  // The server holds the reply open with leading spaces while Gemini works, then sends the JSON; an error after
  // that point comes back as 200 with { error, status } in the body.
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) {
    console.error('Analysis failed', body?.status ?? res.status, body);
    throw new Error(body?.error || "The floor plan couldn't be read. Try a clearer image, or a PNG instead of a PDF.");
  }
  return body;
}

const ZONE_OVERLAY_COLOR = {
  deck: 'rgba(180,115,50,0.35)',
  lawn: 'rgba(46,160,67,0.32)',
  pool: 'rgba(14,165,233,0.42)',
  sand: 'rgba(217,180,100,0.38)',
  path: 'rgba(120,130,145,0.35)',
};
const WALL_OVERLAY_COLOR = {
  solid: 'rgba(255,0,0,0.67)',
  railing: 'rgba(168,85,247,0.85)',
  glass: 'rgba(6,182,212,0.85)',
  fence: 'rgba(146,64,14,0.85)',
};

// Draws a first-pass analysis over the plan so the model can check it against the drawing.
function drawOverlay(base, a) {
  const c = document.createElement('canvas');
  c.width = base.width; c.height = base.height;
  const g = c.getContext('2d');
  g.drawImage(base, 0, 0);
  for (const z of a.zones ?? []) {
    const x0 = Math.min(z.x1, z.x2), y0 = Math.min(z.y1, z.y2);
    const w = Math.abs(z.x2 - z.x1), h = Math.abs(z.y2 - z.y1);
    if (w < 4 || h < 4) continue;
    g.fillStyle = ZONE_OVERLAY_COLOR[z.type] ?? 'rgba(100,116,139,0.3)';
    g.fillRect(x0, y0, w, h);
    g.strokeStyle = 'rgba(15,23,42,0.75)';
    g.lineWidth = 2;
    g.setLineDash([6, 4]);
    g.strokeRect(x0, y0, w, h);
    g.setLineDash([]);
    g.font = 'bold 14px sans-serif';
    g.fillStyle = '#0f172a';
    g.fillText(`${z.type}: ${z.name || ''}`, x0 + 6, y0 + 18);
  }
  g.lineCap = 'butt';
  for (const w of a.walls ?? []) {
    const kind = WALL_KINDS[w.kind] ? w.kind : 'solid';
    g.strokeStyle = WALL_OVERLAY_COLOR[kind];
    g.lineWidth = Math.max(2, w.thickness_px || 4);
    g.setLineDash(kind === 'solid' ? [] : [8, 5]);
    g.beginPath(); g.moveTo(w.x1, w.y1); g.lineTo(w.x2, w.y2); g.stroke();
  }
  g.setLineDash([]);
  g.lineWidth = 3;
  for (const o of a.openings ?? []) {
    g.strokeStyle = o.type === 'window' ? 'rgba(0,160,255,0.9)' : 'rgba(255,140,0,0.9)';
    g.beginPath(); g.arc(o.x, o.y, o.width_px / 2, 0, Math.PI * 2); g.stroke();
  }
  g.strokeStyle = 'rgba(0,200,0,1)';
  for (const d of a.dimensions ?? []) { g.beginPath(); g.moveTo(d.p1.x, d.p1.y); g.lineTo(d.p2.x, d.p2.y); g.stroke(); }
  return c;
}

const jpeg = c => c.toDataURL('image/jpeg', 0.9).split(',')[1];

// Pass 1 reads the plan; pass 2 shows Claude its own result drawn over the plan and asks for corrections
// (this catches the closet and bath partitions a single pass tends to drop). Scale measurements from
// both passes are pooled, which keeps the fixture-based scale steady. onProgress(text) reports the stage.
export async function analyzePlan(canvas, onProgress = () => {}) {
  // Small scans are upscaled so tiny text stays legible.
  const k = SEND_MAX / Math.max(canvas.width, canvas.height);
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * k);
  c.height = Math.round(canvas.height * k);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  const base = { image: jpeg(c), mediaType: 'image/jpeg', width: c.width, height: c.height };

  onProgress('AI is reading the drawing (pass 1 of 2)…');
  const first = await post(base);
  try {
    onProgress('AI is checking its result against the drawing (pass 2 of 2)…');
    const second = await post({ ...base, overlay: jpeg(drawOverlay(c, first)), previous: first });
    second.reference_objects = [...(first.reference_objects ?? []), ...(second.reference_objects ?? [])];
    second.dimensions = [...(first.dimensions ?? []), ...(second.dimensions ?? [])];
    return { analysis: second, sentWidth: c.width, passes: 2 };
  } catch (err) {
    return { analysis: first, sentWidth: c.width, passes: 1, reviewError: err.message };
  }
}

const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const median = a => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = v => Math.round(v * 100) / 100;

// Meters per image pixel from the printed dimensions Claude read. Null when none are usable.
export function scaleFromDimensions(dimensions) {
  const per = dimensions
    .filter(d => d.meters > 0 && dist(d.p1, d.p2) > 20)
    .map(d => ({ d, mpp: d.meters / dist(d.p1, d.p2) }));
  if (!per.length) return null;
  const med = median(per.map(p => p.mpp));
  const agree = per.filter(p => Math.abs(p.mpp - med) / med < 0.2);
  const mpp = median(agree.map(p => p.mpp));
  const spread = agree.length > 1 ? (Math.max(...agree.map(p => p.mpp)) - Math.min(...agree.map(p => p.mpp))) / mpp : 0;
  return { mpp, used: agree.length, total: per.length, spread };
}

// Typical real sizes (meters) of the fixtures Claude is asked to measure.
const REF_M = { bed_length: 2.03, bathtub_length: 1.52, toilet_length: 0.7, counter_depth: 0.61, cooktop_width: 0.76, refrigerator_width: 0.91, door_leaf: 0.91 };

// Median meters per pixel over the measured fixtures; needs a few so one odd item cannot swing it.
export function scaleFromObjects(objs) {
  const m = (objs ?? []).filter(o => REF_M[o.kind] && dist(o.p1, o.p2) > 15).map(o => REF_M[o.kind] / dist(o.p1, o.p2));
  if (m.length < 3) return null;
  const mpp = median(m);
  const spread = (median(m.map(v => Math.abs(v - mpp))) / mpp);
  return { mpp, n: m.length, spread };
}

const DOOR_M = 0.9; // typical interior door leaf (3 ft)
const close = (a, b, tol) => Math.abs(a - b) / Math.min(a, b) < tol;

// Picks meters per sent-pixel from three independent sources and says how far to trust it:
// clearly read printed dimensions, standard door width, and Claude's own size estimate.
export function chooseScale(analysis) {
  const dims = (analysis.dimensions ?? []).filter(d => (d.confidence ?? 'high') === 'high');
  const fromDims = scaleFromDimensions(dims);
  const doors = (analysis.openings ?? []).filter(o => o.type === 'door' && o.width_px > 5);
  const fromDoors = doors.length >= 2 ? DOOR_M / median(doors.map(o => o.width_px)) : null;
  const xs = [...(analysis.walls ?? []).flatMap(w => [w.x1, w.x2]), ...(analysis.zones ?? []).flatMap(z => [z.x1, z.x2])];
  const ys = [...(analysis.walls ?? []).flatMap(w => [w.y1, w.y2]), ...(analysis.zones ?? []).flatMap(z => [z.y1, z.y2])];
  const se = analysis.size_estimate;
  const fromEstimate = se && xs.length && se.width_m > 0 && se.depth_m > 0
    ? Math.sqrt((se.width_m * se.depth_m) / ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)))) : null;

  // Trust order: clearly read dimensions, then measured fixtures, then Claude's size estimate, then door width.
  // Each lower source only stands in when the one above is missing or contradicted.
  const fromObjects = scaleFromObjects(analysis.reference_objects);
  const trusted = fromDims && fromDims.used >= 2;
  const lower = fromObjects ? { mpp: fromObjects.mpp, name: `${fromObjects.n} measured fixtures (beds, tub, toilets, counters)` }
    : fromEstimate ? { mpp: fromEstimate, name: 'Gemini size estimate' }
    : fromDoors ? { mpp: fromDoors, name: 'standard door width' } : null;

  if (trusted && (!lower || close(fromDims.mpp, lower.mpp, 0.4))) {
    return { mpp: fromDims.mpp, source: `${fromDims.used} of ${fromDims.total} printed dimensions` + (fromDims.used > 1 ? ` (agree within ${Math.round(fromDims.spread * 100)}%)` : ''), approximate: false, warn: '' };
  }
  if (lower) {
    const why = trusted ? 'printed dimensions contradict the furniture sizes' : 'no reliably readable dimensions';
    return { mpp: lower.mpp, source: lower.name, approximate: true, warn: `Scale is approximate, about ±15% (${why}). Verify with Set scale and re-run if the size looks wrong.` };
  }
  if (fromDims) return { mpp: fromDims.mpp, source: 'a single printed dimension', approximate: true, warn: 'Scale rests on one dimension; verify it.' };
  return null;
}

function segDist(p, w) {
  const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - w.a.x) * dx + (p.y - w.a.y) * dy) / l2)) : 0;
  return { t, d: Math.hypot(p.x - (w.a.x + t * dx), p.y - (w.a.y + t * dy)) };
}

// Turns Claude's analysis (image pixels) into plan data in meters.
// `underlay` is { canvas, x, y, mpp }; its mpp is set from the dimensions before wall snapping.
// Returns { plan, mpp, report } or { error } when no scale can be established.
export function buildPlan(analysis, sentWidth, underlay, { wallHeight = 2.7 } = {}) {
  const scale = chooseScale(analysis);
  if (!scale) return { error: 'No usable scale: no readable dimensions and no doors to size from. Use "Set scale" with a known distance, then try again.' };
  const S = scale.mpp;                                 // meters per sent pixel
  underlay.x = 0; underlay.y = 0;
  underlay.mpp = S * (sentWidth / underlay.canvas.width);

  const toM = p => ({ x: p.x * S, y: p.y * S });
  let walls = (analysis.walls ?? []).map(w => {
    let a = toM({ x: w.x1, y: w.y1 }), b = toM({ x: w.x2, y: w.y2 });
    const ang = Math.abs(Math.atan2(b.y - a.y, b.x - a.x)) % (Math.PI / 2);
    const nearAxis = Math.min(ang, Math.PI / 2 - ang) < (3 * Math.PI) / 180;
    if (nearAxis) {
      if (Math.abs(b.x - a.x) > Math.abs(b.y - a.y)) a.y = b.y = (a.y + b.y) / 2;
      else a.x = b.x = (a.x + b.x) / 2;
    }
    const kind = WALL_KINDS[w.kind] ? w.kind : 'solid';
    const thickness = kind === 'solid'
      ? Math.min(Math.max(w.thickness_px * S, 0.08), 0.4)
      : 0.06;
    return { a, b, thickness, ...(kind !== 'solid' && { kind }) };
  }).filter(w => dist(w.a, w.b) > 0.1);

  // Snap each solid wall's offset and thickness to a pixel-detected wall when one sits on top of it.
  let snapped = 0;
  const detected = detectWalls(underlay);
  for (const w of walls) {
    if (!isSolidWall(w)) continue;
    const horiz = Math.abs(w.b.x - w.a.x) >= Math.abs(w.b.y - w.a.y);
    if (w.a.x !== w.b.x && w.a.y !== w.b.y) continue;
    const [lo, hi] = horiz ? [Math.min(w.a.x, w.b.x), Math.max(w.a.x, w.b.x)] : [Math.min(w.a.y, w.b.y), Math.max(w.a.y, w.b.y)];
    let best = null;
    for (const d of detected) {
      const dh = d.a.y === d.b.y;
      if (dh !== horiz) continue;
      const off = horiz ? Math.abs(d.a.y - w.a.y) : Math.abs(d.a.x - w.a.x);
      const [dlo, dhi] = horiz ? [Math.min(d.a.x, d.b.x), Math.max(d.a.x, d.b.x)] : [Math.min(d.a.y, d.b.y), Math.max(d.a.y, d.b.y)];
      const overlap = Math.min(hi, dhi) - Math.max(lo, dlo);
      if (off < 0.25 && overlap > 0.4 * (hi - lo) && (!best || off < best.off)) best = { d, off };
    }
    if (best) {
      if (horiz) w.a.y = w.b.y = best.d.a.y; else w.a.x = w.b.x = best.d.a.x;
      w.thickness = Math.min(Math.max(best.d.thickness, 0.08), 0.4);
      snapped++;
    }
  }

  // Close corners per axis: a vertical wall fixes x, a horizontal wall fixes y, so walls stay straight.
  const orient = w => (w.a.y === w.b.y ? 'h' : w.a.x === w.b.x ? 'v' : 'd');
  const ends = walls.flatMap(w => [{ p: w.a, o: orient(w) }, { p: w.b, o: orient(w) }]);
  const mean = (arr, k) => arr.reduce((t, e) => t + e.p[k], 0) / arr.length;
  const done = new Set();
  for (const e of ends) {
    if (done.has(e)) continue;
    const group = ends.filter(q => dist(e.p, q.p) < 0.25);
    group.forEach(q => done.add(q));
    if (group.length < 2) continue;
    const vs = group.filter(q => q.o === 'v'), hs = group.filter(q => q.o === 'h');
    const x = mean(vs.length ? vs : group, 'x'), y = mean(hs.length ? hs : group, 'y');
    group.forEach(q => { q.p.x = x; q.p.y = y; });
  }
  // T-junctions: pull a loose wall end onto the perpendicular wall it almost touches.
  for (const e of ends) {
    if (e.o === 'd' || ends.some(q => q !== e && dist(e.p, q.p) < 1e-6)) continue;
    for (const w of walls) {
      const o = orient(w);
      if (o === 'd' || o === e.o) continue;
      const [lo, hi] = o === 'h' ? [Math.min(w.a.x, w.b.x), Math.max(w.a.x, w.b.x)] : [Math.min(w.a.y, w.b.y), Math.max(w.a.y, w.b.y)];
      const along = o === 'h' ? e.p.x : e.p.y, across = o === 'h' ? e.p.y - w.a.y : e.p.x - w.a.x;
      if (along > lo - 0.1 && along < hi + 0.1 && Math.abs(across) < 0.35) {
        if (o === 'h') e.p.y = w.a.y; else e.p.x = w.a.x;
        break;
      }
    }
  }
  walls = walls.filter(w => dist(w.a, w.b) > 0.1).map(w => ({
    a: { x: r2(w.a.x), y: r2(w.a.y) }, b: { x: r2(w.b.x), y: r2(w.b.y) }, thickness: r2(w.thickness),
    ...(w.kind && w.kind !== 'solid' && { kind: w.kind }),
  }));

  const openings = [];
  for (const o of analysis.openings ?? []) {
    const c = toM({ x: o.x, y: o.y });
    let best = null;
    walls.forEach((w, i) => {
      if (!isSolidWall(w)) return;
      const r = segDist(c, w);
      if (r.d < 0.5 && (!best || r.d < best.d)) best = { i, ...r };
    });
    if (!best) continue;
    openings.push({ wall: best.i, t: Math.round(best.t * 1000) / 1000, width: r2(Math.min(Math.max(o.width_px * S, 0.5), 3)), type: o.type });
  }

  const rooms = (analysis.rooms ?? []).map(r => ({ name: r.name, ...Object.fromEntries(Object.entries(toM(r)).map(([k, v]) => [k, r2(v)])) }));

  const zones = (analysis.zones ?? []).map(z => {
    const p1 = toM({ x: z.x1, y: z.y1 }), p2 = toM({ x: z.x2, y: z.y2 });
    const w = Math.abs(p2.x - p1.x), d = Math.abs(p2.y - p1.y);
    if (w < MIN_ZONE || d < MIN_ZONE) return null;
    const type = ZONE_TYPES[z.type] ? z.type : 'deck';
    return {
      type,
      name: z.name || ZONE_TYPES[type].name,
      x: r2((p1.x + p2.x) / 2),
      y: r2((p1.y + p2.y) / 2),
      w: r2(w),
      d: r2(d),
      surface: z.surface,
      elevation: Math.min(Math.max(+z.elevation_m || 0, 0), 3),
    };
  }).filter(Boolean);

  const xs = [...walls.flatMap(w => [w.a.x, w.b.x]), ...zones.flatMap(z => [z.x - z.w / 2, z.x + z.w / 2])];
  const ys = [...walls.flatMap(w => [w.a.y, w.b.y]), ...zones.flatMap(z => [z.y - z.d / 2, z.y + z.d / 2])];
  const bounds = xs.length ? [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] : [0, 0];
  const edgeCount = walls.filter(w => !isSolidWall(w)).length;
  const report = [
    `Scale from ${scale.source}: ${r2(scale.mpp * 100)} cm/px (sent image)`,
    scale.warn,
    `${walls.length - edgeCount} walls${edgeCount ? `, ${edgeCount} railings/fences` : ''}, ${openings.length} openings, ${rooms.length} rooms${zones.length ? `, ${zones.length} outdoor zones` : ''}; overall ${r2(bounds[0])} x ${r2(bounds[1])} m`,
    `${snapped} walls aligned to the drawing`,
    analysis.notes ? `Notes: ${analysis.notes}` : '',
  ].filter(Boolean);

  return { plan: { wallHeight, walls, openings, rooms, zones }, mpp: underlay.mpp, report };
}
