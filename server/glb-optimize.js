import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, weld, simplify, simplifyPrimitive, prune, sparse, textureCompress, draco } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { WEAVE_NAME, shellWeaves } from './glb-weave-shell.js';

let ioPromise = null;

function getIO() {
  if (!ioPromise) {
    ioPromise = Promise.all([
      draco3d.createDecoderModule(),
      draco3d.createEncoderModule(),
      MeshoptSimplifier.ready,
    ]).then(([decoder, encoder]) =>
      new NodeIO()
        .registerExtensions(ALL_EXTENSIONS)
        .registerDependencies({
          'draco3d.decoder': decoder,
          'draco3d.encoder': encoder,
        })
    );
  }
  return ioPromise;
}

// Only use the fast image-only path when a Draco GLB's geometry is already compact (<= 1.5 MB) and within the
// triangle budget. Heavy GLBs (e.g. high-poly wicker/rope weaves) fall through to simplify + Draco recompression.
const FAST_PATH_MAX_GEOM_BYTES = 1.5 * 1024 * 1024;

// Triangles a product aims for. Rendering cost scales with triangles, so dense weaves (1M+) are cut towards this;
// models already under it keep every triangle. A target, not a cap: simplify stops at SIMPLIFY_ERROR first.
export const TRIANGLE_BUDGET = 200_000;
// Largest shape change simplify may make, relative to the model's size (0.0005 of a 2.2 m sofa is ~1 mm).
// Weave strands are only a few mm thick: at 0.01 (2 cm) they collapsed into spikes and the Timo backrest went
// see-through; at 0.001 it was still patchy. 0.0005 looked the same as the original (Timo 3-seater weave
// 1.22M -> ~720k triangles, 17 MB -> 6.5 MB). lockBorder keeps open edges in place so the weave does not tear.
const SIMPLIFY_ERROR = 0.0005;
// Parts under this many triangles (frames, legs, cushions) keep every triangle: they cost little, and cutting them
// makes round tubes faceted. The budget left after them goes to the heavy parts (the weave). Measured on Timo:
// the weave is 95%+ of the triangles, and the aluminium frame had been cut from 43k to 4k.
const LIGHT_PART_TRIANGLES = 50_000;
// Material effects removed to keep shading cheap. Sheen stays: dark metal finishes (Timo aluminium Coat_Bronze,
// metallic 1, near-black base) get their colour from it, and without it the frame rendered black.
const STRIP_EXTENSIONS = new Set(['KHR_materials_anisotropy', 'KHR_materials_specular']);

// Triangle count read from the glTF JSON (accessor counts are stored even for Draco-compressed meshes).
function countTrianglesInJson(json) {
  let tris = 0;
  for (const mesh of json.meshes || []) {
    for (const prim of mesh.primitives || []) {
      const acc = json.accessors?.[prim.indices ?? prim.attributes?.POSITION];
      if (acc && (prim.mode === undefined || prim.mode === 4)) tris += acc.count / 3;
    }
  }
  return tris;
}

// Fast path for compact GLBs that ALREADY have KHR_draco_mesh_compression from the upstream 3D pipeline:
// Keeps Draco geometry bufferViews untouched (~80ms), strips heavy shader extensions, and compresses embedded textures to WebP.
async function optimizeDracoGlbImagesOnly(buf, texSize, triangleBudget) {
  if (buf.length < 28 || buf.readUInt32LE(0) !== 0x46546c67) return null; // 'glTF'
  const jsonChunkLen = buf.readUInt32LE(12);
  const jsonChunkType = buf.readUInt32LE(16);
  if (jsonChunkType !== 0x4e4f534a) return null; // 'JSON'
  const binChunkOffset = 20 + jsonChunkLen;
  if (binChunkOffset + 8 > buf.length) return null;
  const binChunkLen = buf.readUInt32LE(binChunkOffset);
  const binChunk = buf.subarray(binChunkOffset + 8, binChunkOffset + 8 + binChunkLen);

  const json = JSON.parse(buf.subarray(20, 20 + jsonChunkLen).toString('utf8'));
  if (!(json.extensionsUsed || []).includes('KHR_draco_mesh_compression')) return null;

  const images = json.images || [];
  const bufferViews = json.bufferViews || [];
  const imgBvSet = new Set(images.map(i => i.bufferView).filter(i => i != null));
  const geomBytes = bufferViews.reduce((s, bv, idx) => s + (imgBvSet.has(idx) ? 0 : (bv.byteLength || 0)), 0);
  if (geomBytes > FAST_PATH_MAX_GEOM_BYTES) return null;
  if (countTrianglesInJson(json) > triangleBudget) return null;

  // Strip heavy shader extensions while keeping KHR_draco_mesh_compression and KHR_texture_transform intact
  const stripExts = STRIP_EXTENSIONS;
  if (Array.isArray(json.extensionsUsed)) {
    json.extensionsUsed = json.extensionsUsed.filter(e => !stripExts.has(e));
  }
  if (Array.isArray(json.extensionsRequired)) {
    json.extensionsRequired = json.extensionsRequired.filter(e => !stripExts.has(e));
  }
  for (const m of json.materials || []) {
    if (m.extensions) {
      for (const k of stripExts) delete m.extensions[k];
      if (!Object.keys(m.extensions).length) delete m.extensions;
    }
  }

  if (!images.length || !bufferViews.length) return buf;

  // Compress each image bufferView in parallel via native C++ sharp
  const imgByBv = new Map();
  await Promise.all(images.map(async img => {
    const bvIdx = img.bufferView;
    if (bvIdx == null || !bufferViews[bvIdx]) return;
    const bv = bufferViews[bvIdx];
    const rawSlice = binChunk.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    try {
      const webp = await sharp(rawSlice)
        .resize(texSize, texSize, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      if (webp.length < rawSlice.length) {
        imgByBv.set(bvIdx, webp);
        img.mimeType = 'image/webp';
      }
    } catch { /* keep original image slice */ }
  }));

  if (!imgByBv.size) return buf;

  // Rebuild binary chunk in bufferView order, preserving 4-byte alignment
  const chunks = [];
  let offset = 0;
  for (let i = 0; i < bufferViews.length; i++) {
    const bv = bufferViews[i];
    const data = imgByBv.get(i) ?? binChunk.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    bv.byteOffset = offset;
    bv.byteLength = data.length;
    chunks.push(data);
    offset += data.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) {
      chunks.push(Buffer.alloc(pad));
      offset += pad;
    }
  }
  if (json.buffers?.[0]) json.buffers[0].byteLength = offset;

  const jsonBytes = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const jsonPaddedLen = jsonBytes.length + jsonPad;
  const totalLen = 12 + 8 + jsonPaddedLen + 8 + offset;

  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);          // version 2
  header.writeUInt32LE(totalLen, 8);
  header.writeUInt32LE(jsonPaddedLen, 12);
  header.writeUInt32LE(0x4e4f534a, 16); // 'JSON'

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(offset, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([
    header,
    jsonBytes,
    jsonPad ? Buffer.alloc(jsonPad, 0x20) : Buffer.alloc(0),
    binHeader,
    ...chunks,
  ]);
}

// High quality (the original optimizer, unchanged):
// 1. If the GLB already has compact KHR_draco_mesh_compression (<= 1.5 MB geometry, <= TRIANGLE_BUDGET): keeps
//    Draco geometry untouched and only shrinks embedded textures to WebP (~80ms).
// 2. Otherwise (uncompressed models or heavy models including wicker/rope): runs full gltf-transform, simplifying
//    down to TRIANGLE_BUDGET when over it, + WebP texture compression + Draco recompression.
async function optimizeHighQuality(inputBuffer, {
  texSize = 1024,
  simplifyError = SIMPLIFY_ERROR,
  triangleBudget = TRIANGLE_BUDGET,
  lightPartTriangles = LIGHT_PART_TRIANGLES,
} = {}) {
  const buf = Buffer.isBuffer(inputBuffer) ? inputBuffer : Buffer.from(inputBuffer);
  const fastOut = await optimizeDracoGlbImagesOnly(buf, texSize, triangleBudget);
  if (fastOut) return fastOut;

  const io = await getIO();
  const doc = await io.readBinary(new Uint8Array(buf));

  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (STRIP_EXTENSIONS.has(ext.extensionName)) {
      ext.dispose();
    }
  }

  // Keep PropertyType.MATERIAL out of dedup/prune so GLB material array indices (option.texture_idx) never shift
  await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld());

  const prims = [];
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue; // TRIANGLES
      const idx = prim.getIndices();
      prims.push({ prim, tris: (idx ? idx.getCount() : prim.getAttribute('POSITION')?.getCount() || 0) / 3 });
    }
  }
  const tris = prims.reduce((s, p) => s + p.tris, 0);
  if (tris > triangleBudget) {
    const heavy = prims.filter((p) => p.tris >= lightPartTriangles);
    const heavyTris = heavy.reduce((s, p) => s + p.tris, 0);
    const room = triangleBudget - (tris - heavyTris);
    if (heavy.length && room > 0) {
      // Cut only the heavy parts, to fit what the light parts leave of the budget.
      const ratio = room / heavyTris;
      const done = new Set();
      for (const { prim } of heavy) {
        if (done.has(prim)) continue;
        done.add(prim);
        simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: simplifyError, lockBorder: true });
      }
    } else {
      // Many light parts and nothing heavy: cut everything evenly, as before.
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: triangleBudget / tris, error: simplifyError, lockBorder: true }));
    }
  }

  const transforms = [
    prune({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.NODE, PropertyType.SKIN, PropertyType.TEXTURE] }),
    sparse(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texSize, texSize], quality: 82 }),
    draco({ method: 'edgebreaker', encodeSpeed: 6, decodeSpeed: 7, quantizePosition: 14, quantizeTexcoord: 12 }),
  ];

  await doc.transform(...transforms);

  return Buffer.from(await io.writeBinary(doc));
}

// ── Quality levels ──
// high:    the optimizer above. Looks the same as the original.
// medium:  weave cut first (shape may move ~4 mm) and drawn double-sided so small gaps don't show as holes;
//          other parts share what is left of the budget but keep at least half their triangles.
// fastest: weave replaced by a shell with a painted-on weave (glb-weave-shell.js); other parts keep at least
//          a quarter of their triangles. For old PCs and big rooms.
// After optimizing, a file over maxBytes is redone once per step with half the texture size (down to 128 px).
// The budget is a target: parts are never cut below their minimum to reach it (the report says when it's missed).
const MB = 1024 * 1024;
const MIN_PART_TRIANGLES = 2_000;   // no part is cut below this (round tubes and cushions turn faceted)
export const QUALITY = {
  high: { triangleBudget: TRIANGLE_BUDGET, simplifyError: SIMPLIFY_ERROR, texSize: 1024, lightPartTriangles: LIGHT_PART_TRIANGLES },
  medium: { triangleBudget: 80_000, simplifyError: 0.002, texSize: 512, weave: 'simplify', weaveShare: 0.7, minKeep: 0.5, maxBytes: 2 * MB },
  fastest: { triangleBudget: 20_000, simplifyError: 0.01, texSize: 256, weave: 'shell', weaveShare: 0.75, minKeep: 0.25, shellResolution: 128, maxBytes: 1 * MB },
};

const triangleCount = (prim) => (prim.getIndices() ? prim.getIndices().getCount() : prim.getAttribute('POSITION')?.getCount() || 0) / 3;

function isWeave(mesh, prim) {
  const nodes = mesh.listParents().filter((p) => p.propertyType === 'Node').map((n) => n.getName());
  return WEAVE_NAME.test([mesh.getName(), prim.getMaterial()?.getName() || '', ...nodes].join(' '));
}

async function optimizeForQuality(buf, q, texSize, report) {
  const io = await getIO();
  const doc = await io.readBinary(new Uint8Array(buf));
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (STRIP_EXTENSIONS.has(ext.extensionName)) ext.dispose();
  }
  // Materials stay out of dedup/prune so their indices (option.texture_idx) never shift.
  await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld());

  const weave = [];
  const solid = [];
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue; // TRIANGLES
      (isWeave(mesh, prim) ? weave : solid).push(prim);
    }
  }
  const sum = (prims) => prims.reduce((s, p) => s + triangleCount(p), 0);
  report.trianglesBefore = sum(weave) + sum(solid);
  report.weaveBefore = sum(weave);

  // 1. Weave first: it is most of the triangles in wicker and rope furniture.
  const weaveTarget = q.triangleBudget * q.weaveShare;
  if (weave.length && q.weave === 'shell') {
    await shellWeaves(doc, weave, { resolution: q.shellResolution, targetTris: weaveTarget, error: q.simplifyError });
    report.weaveShell = true;
  } else if (weave.length) {
    const ratio = weaveTarget / report.weaveBefore;
    if (ratio < 1) {
      for (const prim of weave) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: q.simplifyError, lockBorder: true });
    }
    for (const prim of weave) prim.getMaterial()?.setDoubleSided(true);
  }
  report.weaveAfter = sum(weave);

  // 2. Other parts share what the weave left, each keeping at least minKeep (and MIN_PART_TRIANGLES).
  const solidTris = sum(solid);
  const room = q.triangleBudget - report.weaveAfter;
  if (solidTris > room) {
    const ratio = Math.max(q.minKeep, room / solidTris);
    for (const prim of solid) {
      const tris = triangleCount(prim);
      const partRatio = Math.max(ratio, MIN_PART_TRIANGLES / tris);
      if (partRatio < 1) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: partRatio, error: q.simplifyError, lockBorder: true });
    }
  }
  report.trianglesAfter = report.weaveAfter + sum(solid);

  await doc.transform(
    prune({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.NODE, PropertyType.SKIN, PropertyType.TEXTURE] }),
    sparse(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texSize, texSize], quality: 82 }),
    draco({ method: 'edgebreaker', encodeSpeed: 6, decodeSpeed: 7, quantizePosition: 14, quantizeTexcoord: 12 }),
  );
  return Buffer.from(await io.writeBinary(doc));
}

// Shrinks a GLB buffer for fast Three.js loading and rendering, at a quality level ('high' when not given).
// onReport (optional) receives { quality, bytes, texSize, trianglesBefore, trianglesAfter, weaveBefore,
// weaveAfter, weaveShell, overBudget }.
export async function optimizeGlb(inputBuffer, { quality = 'high', onReport, ...options } = {}) {
  const buf = Buffer.isBuffer(inputBuffer) ? inputBuffer : Buffer.from(inputBuffer);
  const q = QUALITY[quality];
  if (!q) throw new Error(`Unknown quality "${quality}"`);
  if (quality === 'high') {
    const out = await optimizeHighQuality(buf, options);
    onReport?.({ quality, bytes: out.length, texSize: options.texSize ?? q.texSize });
    return out;
  }

  // Compact models that are already under budget only need smaller textures.
  const fast = await optimizeDracoGlbImagesOnly(buf, q.texSize, q.triangleBudget);
  if (fast && fast.length <= q.maxBytes) {
    onReport?.({ quality, bytes: fast.length, texSize: q.texSize, imagesOnly: true, overBudget: false });
    return fast;
  }

  let texSize = q.texSize;
  for (;;) {
    const report = { quality, texSize };
    const out = await optimizeForQuality(buf, q, texSize, report);
    if (out.length <= q.maxBytes || texSize <= 128) {
      report.bytes = out.length;
      report.overBudget = out.length > q.maxBytes || report.trianglesAfter > q.triangleBudget * 1.25;
      onReport?.(report);
      return out;
    }
    texSize /= 2;
  }
}
