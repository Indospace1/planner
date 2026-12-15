import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, weld, simplify, prune, sparse, textureCompress, draco } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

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

// Most triangles a product keeps. Rendering cost scales with triangles, so dense weaves (1M+) are cut to this;
// models already under it keep every triangle. Measured: Icon Swivel Lounge Chair 1.85M -> ~200k, 12 MB -> 2.3 MB.
export const TRIANGLE_BUDGET = 200_000;
// Largest shape change simplify may make, relative to the model's size. Loose enough to reach the budget on weaves;
// lockBorder keeps open edges in place so the weave does not tear.
const SIMPLIFY_ERROR = 0.01;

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
async function optimizeDracoGlbImagesOnly(buf, texSize) {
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
  if (countTrianglesInJson(json) > TRIANGLE_BUDGET) return null;

  // Strip heavy shader extensions while keeping KHR_draco_mesh_compression and KHR_texture_transform intact
  const stripExts = new Set(['KHR_materials_anisotropy', 'KHR_materials_specular', 'KHR_materials_sheen']);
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

// Shrinks a GLB buffer for fast Three.js loading and rendering:
// 1. If the GLB already has compact KHR_draco_mesh_compression (<= 1.5 MB geometry, <= TRIANGLE_BUDGET): keeps
//    Draco geometry untouched and only shrinks embedded textures to WebP (~80ms).
// 2. Otherwise (uncompressed models or heavy models including wicker/rope): runs full gltf-transform, simplifying
//    down to TRIANGLE_BUDGET when over it, + WebP texture compression + Draco recompression.
export async function optimizeGlb(inputBuffer, { texSize = 1024 } = {}) {
  const buf = Buffer.isBuffer(inputBuffer) ? inputBuffer : Buffer.from(inputBuffer);
  const fastOut = await optimizeDracoGlbImagesOnly(buf, texSize);
  if (fastOut) return fastOut;

  const io = await getIO();
  const doc = await io.readBinary(new Uint8Array(buf));

  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (ext.extensionName === 'KHR_materials_anisotropy' || ext.extensionName === 'KHR_materials_specular' || ext.extensionName === 'KHR_materials_sheen') {
      ext.dispose();
    }
  }

  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue; // TRIANGLES
      const idx = prim.getIndices();
      tris += (idx ? idx.getCount() : prim.getAttribute('POSITION')?.getCount() || 0) / 3;
    }
  }
  const ratio = tris > TRIANGLE_BUDGET ? TRIANGLE_BUDGET / tris : 1;

  // Keep PropertyType.MATERIAL out of dedup/prune so GLB material array indices (option.texture_idx) never shift
  const transforms = [
    dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }),
    weld(),
    ...(ratio < 1 ? [simplify({ simplifier: MeshoptSimplifier, ratio, error: SIMPLIFY_ERROR, lockBorder: true })] : []),
    prune({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.NODE, PropertyType.SKIN, PropertyType.TEXTURE] }),
    sparse(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texSize, texSize], quality: 82 }),
    draco({ method: 'edgebreaker', encodeSpeed: 6, decodeSpeed: 7, quantizePosition: 14, quantizeTexcoord: 12 }),
  ];

  await doc.transform(...transforms);

  return Buffer.from(await io.writeBinary(doc));
}
