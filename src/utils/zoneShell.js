// Walls, doors and windows of an imported floor plan (zone.shell), shared by the zone's 2D and 3D floor plans.
// Adapted from 2d_floorplan (model.js OPENING, view3d.js buildWall). Coordinates are drawing meters:
// plan x -> world x, plan y -> world z.

export const OPENING = {
  door: { sill: 0, height: 2.05, width: 0.9 },
  window: { sill: 0.9, height: 1.2, width: 1.2 },
}

// Low outdoor edges (they do not enclose rooms).
export const EDGE_KINDS = {
  railing: { height: 1.0, thickness: 0.05, color: '#4b5563' },
  glass: { height: 1.05, thickness: 0.03, color: '#bfe3f2', glass: true },
  fence: { height: 1.2, thickness: 0.05, color: '#8b6b4a' },
}

export const isSolidWall = (w) => !w.kind || w.kind === 'solid'
export const wallLength = (w) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y)

// The openings on wall wi, as positions along it: { oi, c (center, m from a), half, sill, top, type }.
// height caps the top, so a lowered wall still shows its doors cut to fit.
export function wallCutouts(shell, wi, height) {
  const w = shell.walls[wi]
  const len = wallLength(w)
  const out = []
  ;(shell.openings || []).forEach((o, oi) => {
    if (o.wall !== wi) return
    const spec = OPENING[o.type] || OPENING.door
    const half = Math.min(o.width || spec.width, len - 0.1) / 2
    if (half <= 0.05) return
    const c = Math.min(Math.max(o.t * len, half + 0.05), len - half - 0.05)
    const sill = spec.sill
    const top = Math.min(sill + spec.height, height - 0.05)
    if (top <= sill) return
    out.push({ oi, c, half, sill, top, type: o.type })
  })
  return out.sort((p, q) => p.c - q.c)
}

// Bounding box of the walls, or null.
export function shellBounds(shell) {
  if (!shell?.walls?.length) return null
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
  for (const w of shell.walls) {
    for (const p of [w.a, w.b]) {
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x)
      z0 = Math.min(z0, p.y); z1 = Math.max(z1, p.y)
    }
  }
  return { x0, z0, x1, z1 }
}
