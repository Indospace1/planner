import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

// Weave shell, used by the "fastest" quality: a wicker/rope weave (hundreds of thousands of thin strand triangles)
// is replaced by a closed surface wrapped around it (meshoptimizer remesh, Shell mode), and the strands come back
// as a painted-on basket weave: a colour texture plus a normal map, box-projected onto the shell.
// TIMO-01: 441k weave triangles -> 15k, no see-through holes.
//
// The weave keeps its own material (same index in the glTF material list), because the planner's swatch picker
// finds materials by that index (option.texture_idx). Picking a wicker swatch then paints the swatch image onto
// the shell, through the same box UVs.

export const WEAVE_NAME = /wicker|weave|woven|rope|rattan|webbing|cord|cane|strap|rush|seagrass/i;

const TILE_METRES = 0.04;   // one repeat of the painted weave on the shell (about 4 strands)
const PATTERN_PX = 128;     // size of the generated weave textures

const SHELL_ERROR = 0.003;  // most the shell's own simplify may move its surface, relative to its size
const SMOOTH_PASSES = 6;    // Taubin passes: remove the remesh voxel steps without shrinking the shell

// Taubin smoothing (a shrink step then an inflate step per pass), in place.
function smooth(pos, idx, passes) {
  const count = pos.length / 3;
  const neighbours = Array.from({ length: count }, () => new Set());
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    neighbours[a].add(b).add(c); neighbours[b].add(a).add(c); neighbours[c].add(a).add(b);
  }
  const lists = neighbours.map((s) => [...s]);
  const next = new Float32Array(pos.length);
  for (let pass = 0; pass < passes * 2; pass++) {
    const factor = pass % 2 === 0 ? 0.5 : -0.53;
    for (let v = 0; v < count; v++) {
      const n = lists[v];
      for (let k = 0; k < 3; k++) {
        let avg = 0;
        for (const u of n) avg += pos[u * 3 + k];
        avg = n.length ? avg / n.length : pos[v * 3 + k];
        next[v * 3 + k] = pos[v * 3 + k] + factor * (avg - pos[v * 3 + k]);
      }
    }
    pos.set(next);
  }
}

// Closed surface around the strands, welded, smoothed and cut to targetTris. -> { positions, indices }
function shellGeometry(positions, indices, resolution, targetTris, error) {
  const soup = MeshoptSimplifier.remesh(indices, positions, 3, resolution, ['Shell']);
  const lookup = new Map();
  const verts = [];
  const tri = new Uint32Array(soup.length / 3);
  for (let v = 0; v < tri.length; v++) {
    const key = `${soup[v * 3]},${soup[v * 3 + 1]},${soup[v * 3 + 2]}`;
    let i = lookup.get(key);
    if (i === undefined) {
      i = verts.length / 3;
      lookup.set(key, i);
      verts.push(soup[v * 3], soup[v * 3 + 1], soup[v * 3 + 2]);
    }
    tri[v] = i;
  }
  let pos = new Float32Array(verts);
  let idx = tri;
  smooth(pos, idx, SMOOTH_PASSES);
  if (idx.length / 3 > targetTris) {
    [idx] = MeshoptSimplifier.simplify(idx, pos, 3, Math.max(3, Math.floor(targetTris) * 3), error, []);
  }
  // Drop vertices the simplified surface no longer uses.
  const remap = new Int32Array(pos.length / 3).fill(-1);
  const kept = [];
  const out = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) {
    let r = remap[idx[i]];
    if (r < 0) {
      r = remap[idx[i]] = kept.length / 3;
      kept.push(pos[idx[i] * 3], pos[idx[i] * 3 + 1], pos[idx[i] * 3 + 2]);
    }
    out[i] = r;
  }
  return { positions: new Float32Array(kept), indices: out };
}

// Smooth vertex normals, weighted by face area.
function vertexNormals(positions, indices) {
  const n = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
    const e1 = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]];
    const e2 = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]];
    const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) n[v + k] += fn[k];
  }
  for (let v = 0; v < n.length; v += 3) {
    const l = Math.hypot(n[v], n[v + 1], n[v + 2]) || 1;
    n[v] /= l; n[v + 1] /= l; n[v + 2] /= l;
  }
  return n;
}

// Box projection: each vertex takes the two axes facing its normal, in TILE_METRES repeats.
function boxUVs(positions, normals, scale = 1) {
  const uv = new Float32Array((positions.length / 3) * 2);
  for (let v = 0, t = 0; v < positions.length; v += 3, t += 2) {
    const [ax, ay, az] = [Math.abs(normals[v]), Math.abs(normals[v + 1]), Math.abs(normals[v + 2])];
    const [u, w] = ax >= ay && ax >= az ? [positions[v + 2], positions[v + 1]]
      : ay >= az ? [positions[v], positions[v + 2]]
        : [positions[v], positions[v + 1]];
    uv[t] = (u * scale) / TILE_METRES;
    uv[t + 1] = (w * scale) / TILE_METRES;
  }
  return uv;
}

// Average colour of the weave's own texture (times its colour factor), so the painted weave keeps its tone.
async function weaveColour(material) {
  const factor = material.getBaseColorFactor();
  const image = material.getBaseColorTexture()?.getImage();
  let rgb = [0.62, 0.5, 0.36];
  if (image) {
    try {
      const { channels } = await sharp(image).stats();
      rgb = channels.slice(0, 3).map((c) => c.mean / 255);
    } catch { /* keep the default rattan tone */ }
  }
  return rgb.map((c, k) => Math.min(1, c * factor[k]));
}

// Basket weave height field: 2 x 2 cells per tile, strands alternately horizontal and vertical, 3 strands per cell.
function weaveHeight(x, y) {
  const cell = PATTERN_PX / 2;
  const horizontal = ((Math.floor(x / cell) + Math.floor(y / cell)) & 1) === 0;
  const across = (horizontal ? y : x) % cell;
  const along = (horizontal ? x : y) % cell;
  const strand = (across / cell) * 3 % 1;                  // 0..1 across one strand
  const round = Math.sin(Math.PI * strand) ** 0.6;           // rounded strand profile, dark gaps between strands
  const dip = 0.85 + 0.15 * Math.sin((Math.PI * along) / cell); // strands dip where they pass under the other way
  return round * dip;
}

async function weaveTextures(rgb) {
  const N = PATTERN_PX;
  const h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) h[y * N + x] = weaveHeight(x, y);
  const colour = Buffer.alloc(N * N * 3);
  const normal = Buffer.alloc(N * N * 3);
  const at = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 3;
    const shade = 0.45 + 0.7 * h[y * N + x];
    for (let k = 0; k < 3; k++) colour[i + k] = Math.round(255 * Math.min(1, rgb[k] * shade));
    const dx = (at(x + 1, y) - at(x - 1, y)) * 2.5;
    const dy = (at(x, y + 1) - at(x, y - 1)) * 2.5;
    const l = Math.hypot(dx, dy, 1);
    normal[i] = Math.round(255 * (0.5 - (dx / l) * 0.5));
    normal[i + 1] = Math.round(255 * (0.5 + (dy / l) * 0.5));
    normal[i + 2] = Math.round(255 * (0.5 + (1 / l) * 0.5));
  }
  const png = (buf) => sharp(buf, { raw: { width: N, height: N, channels: 3 } }).png().toBuffer();
  return { colour: await png(colour), normal: await png(normal) };
}

// Metres per model unit for a primitive, from the first node that shows its mesh (models drawn in cm are often scaled).
function worldScale(prim) {
  const mesh = prim.listParents().find((p) => p.propertyType === 'Mesh');
  const node = mesh?.listParents().find((p) => p.propertyType === 'Node');
  if (!node) return 1;
  const m = node.getWorldMatrix();
  return Math.hypot(m[0], m[1], m[2]) || 1;
}

// Replaces each weave primitive in doc with a shell. -> number of weave triangles before and after.
export async function shellWeaves(doc, weavePrims, { resolution = 64, targetTris = 10_000, error = 0.01 } = {}) {
  await MeshoptSimplifier.ready;
  const buffer = doc.getRoot().listBuffers()[0];
  const done = new Set();
  let before = 0;
  let after = 0;
  for (const prim of weavePrims) {
    const position = prim.getAttribute('POSITION');
    if (!position) continue;
    const positions = new Float32Array(position.getArray());
    const indices = prim.getIndices() ? new Uint32Array(prim.getIndices().getArray()) : Uint32Array.from({ length: position.getCount() }, (_, i) => i);
    before += indices.length / 3;

    // The shell is cut gently: a large error lets the simplifier dent the surface.
    const shell = shellGeometry(positions, indices, resolution, targetTris / Math.max(1, weavePrims.length), Math.min(error, SHELL_ERROR));
    if (!shell.indices.length) { after += indices.length / 3; continue; }   // remesh found no surface: keep the weave
    const normals = vertexNormals(shell.positions, shell.indices);

    for (const semantic of prim.listSemantics()) prim.setAttribute(semantic, null);
    prim.listTargets().forEach((t) => prim.removeTarget(t));
    prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(shell.positions).setBuffer(buffer));
    prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normals).setBuffer(buffer));
    prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(boxUVs(shell.positions, normals, worldScale(prim))).setBuffer(buffer));
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(shell.indices).setBuffer(buffer));
    after += shell.indices.length / 3;

    const material = prim.getMaterial();
    if (!material || done.has(material)) continue;
    done.add(material);
    const { colour, normal } = await weaveTextures(await weaveColour(material));
    const colourTex = doc.createTexture(`${material.getName()} weave`).setImage(colour).setMimeType('image/png');
    const normalTex = doc.createTexture(`${material.getName()} weave normal`).setImage(normal).setMimeType('image/png');
    material
      .setBaseColorTexture(colourTex).setBaseColorFactor([1, 1, 1, 1])
      .setNormalTexture(normalTex).setNormalScale(1)
      .setMetallicFactor(0).setRoughnessFactor(0.85).setMetallicRoughnessTexture(null)
      .setDoubleSided(true);
    // A UV transform tuned for the original strand UVs would distort the box-projected weave.
    for (const info of [material.getBaseColorTextureInfo(), material.getNormalTextureInfo()]) {
      info?.setTexCoord(0);
      info?.setExtension('KHR_texture_transform', null);
    }
  }
  return { before, after };
}
