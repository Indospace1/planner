// Ported from 2d_floorplan (src/zones.js, constants only). Used by Import Drawing to turn a plan image/PDF into spaces.

// Outdoor zone types the AI can return, with the dev floor material each one becomes.
export const ZONE_TYPES = {
  deck: { name: 'Terrace / Deck' },
  lawn: { name: 'Lawn / Garden' },
  pool: { name: 'Pool' },
  sand: { name: 'Beach / Sand' },
  path: { name: 'Path' },
};
export const MIN_ZONE = 0.4;   // m; smaller outdoor boxes are dropped

// Non-solid walls are low outdoor edges: they do not enclose rooms.
export const WALL_KINDS = {
  solid: { name: 'Wall' },
  railing: { name: 'Railing' },
  glass: { name: 'Glass balustrade' },
  fence: { name: 'Fence' },
};
export const isSolidWall = w => !w.kind || w.kind === 'solid';
