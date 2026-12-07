// Ported from 2d_floorplan (src/underlay.js). Used by Import Drawing to turn a plan image/PDF into spaces.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_SIDE = 3000;

// Returns a canvas holding the first page of a PDF or an image file.
export async function loadUnderlay(file) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  return isPdf ? loadPdf(file) : loadImage(file);
}

async function loadImage(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

async function loadPdf(file) {
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const page = await pdf.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(base.width, base.height) });
  const c = document.createElement('canvas');
  c.width = Math.round(viewport.width);
  c.height = Math.round(viewport.height);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport }).promise;
  return c;
}

// Finds thick dark straight runs (walls) in an underlay; ignores thin lines and text.
// u = { canvas, x, y, mpp } with plan position of the top-left corner and meters per pixel.
// Returns wall objects in plan coordinates. Axis-aligned walls only.
export function detectWalls(u, { minLen = 0.6, minThick = 0.07, maxThick = 0.5, maxWalls = 400 } = {}) {
  const { canvas, mpp } = u;
  // Work at ~1 px per 2 cm, no coarser than the source image.
  const k = Math.min(1, 0.02 / mpp);
  const w = Math.max(1, Math.round(canvas.width * k));
  const h = Math.max(1, Math.round(canvas.height * k));
  const small = document.createElement('canvas');
  small.width = w; small.height = h;
  small.getContext('2d').drawImage(canvas, 0, 0, w, h);
  const data = small.getContext('2d').getImageData(0, 0, w, h).data;
  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const lum = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    dark[i] = lum < 110 ? 1 : 0;
  }
  const m = mpp / k; // meters per working pixel

  const find = (get, len, lines) => {
    const out = [];
    let active = [];
    for (let line = 0; line <= lines; line++) {
      const runs = [];
      if (line < lines) {
        let s = -1;
        for (let i = 0; i <= len; i++) {
          const on = i < len && get(line, i);
          if (on && s < 0) s = i;
          else if (!on && s >= 0) { if ((i - s) * m >= minLen) runs.push([s, i]); s = -1; }
        }
      }
      const next = [];
      for (const r of runs) {
        const hit = active.find(a => !a.used && Math.min(a.e, r[1]) - Math.max(a.s, r[0]) > 0.8 * Math.min(a.e - a.s, r[1] - r[0]));
        if (hit) { hit.used = true; hit.e = Math.max(hit.e, r[1]); hit.s = Math.min(hit.s, r[0]); hit.l1 = line; next.push(hit); }
        else next.push({ s: r[0], e: r[1], l0: line, l1: line, used: false });
      }
      for (const a of active) {
        if (!a.used || !next.includes(a)) {
          const t = (a.l1 - a.l0 + 1) * m;
          if (t >= minThick && t <= maxThick) out.push(a);
        }
      }
      active = next;
      active.forEach(a => { a.used = false; });
    }
    return out;
  };

  const snap = v => Math.round(v / 0.05) * 0.05;
  const toPlanX = px => u.x + (px / k) * mpp;
  const toPlanY = py => u.y + (py / k) * mpp;
  const walls = [];
  for (const a of find((y, x) => dark[y * w + x], w, h)) {
    const y = snap(toPlanY((a.l0 + a.l1 + 1) / 2));
    walls.push({ a: { x: snap(toPlanX(a.s)), y }, b: { x: snap(toPlanX(a.e)), y }, thickness: Math.round((a.l1 - a.l0 + 1) * m * 100) / 100 });
  }
  for (const a of find((x, y) => dark[y * w + x], h, w)) {
    const x = snap(toPlanX((a.l0 + a.l1 + 1) / 2));
    walls.push({ a: { x, y: snap(toPlanY(a.s)) }, b: { x, y: snap(toPlanY(a.e)) }, thickness: Math.round((a.l1 - a.l0 + 1) * m * 100) / 100 });
  }
  return walls.slice(0, maxWalls);
}
