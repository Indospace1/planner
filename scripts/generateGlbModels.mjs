/**
 * Generates spec-compliant glTF 2.0 binary (.glb) furniture models into public/models/.
 * Each model separates its recolorable upholstery/top ("PrimaryMaterial") from its
 * structural frame/legs ("FrameMaterial") and optional neutral detail ("DetailMaterial")
 * so the React Three Fiber space planner can dynamically change furniture colors.
 */
import fs from 'node:fs'
import path from 'node:path'

const OUT_DIR = path.resolve(process.cwd(), 'public/models')
fs.mkdirSync(OUT_DIR, { recursive: true })

// Geometry helpers: return { positions: number[], normals: number[], indices: number[] }
function createBox(w, h, d, cx = 0, cy = 0, cz = 0, rotX = 0) {
  const hw = w / 2
  const hh = h / 2
  const hd = d / 2
  const faces = [
    // +Z
    { n: [0, 0, 1], v: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]] },
    // -Z
    { n: [0, 0, -1], v: [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]] },
    // +X
    { n: [1, 0, 0], v: [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]] },
    // -X
    { n: [-1, 0, 0], v: [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]] },
    // +Y
    { n: [0, 1, 0], v: [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]] },
    // -Y
    { n: [0, -1, 0], v: [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]] },
  ]

  const positions = []
  const normals = []
  const indices = []
  const cos = Math.cos(rotX)
  const sin = Math.sin(rotX)

  let offset = 0
  for (const f of faces) {
    const [nx, ny, nz] = f.n
    const rny = ny * cos - nz * sin
    const rnz = ny * sin + nz * cos
    for (const [x, y, z] of f.v) {
      const ry = y * cos - z * sin
      const rz = y * sin + z * cos
      positions.push(x + cx, ry + cy, rz + cz)
      normals.push(nx, rny, rnz)
    }
    indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3)
    offset += 4
  }
  return { positions, normals, indices }
}

function createCylinder(radiusTop, radiusBottom, height, radialSegments = 16, cx = 0, cy = 0, cz = 0) {
  const positions = []
  const normals = []
  const indices = []
  const hh = height / 2

  // Side surface
  const slope = (radiusBottom - radiusTop) / height
  for (let i = 0; i <= radialSegments; i++) {
    const theta = (i / radialSegments) * Math.PI * 2
    const cos = Math.cos(theta)
    const sin = Math.sin(theta)
    const len = Math.hypot(cos, slope, sin)
    const nx = cos / len
    const ny = slope / len
    const nz = sin / len

    // Top ring
    positions.push(cx + radiusTop * cos, cy + hh, cz + radiusTop * sin)
    normals.push(nx, ny, nz)
    // Bottom ring
    positions.push(cx + radiusBottom * cos, cy - hh, cz + radiusBottom * sin)
    normals.push(nx, ny, nz)
  }

  for (let i = 0; i < radialSegments; i++) {
    const a = i * 2
    const b = a + 1
    const c = a + 2
    const d = a + 3
    indices.push(a, b, c, b, d, c)
  }

  // Top cap
  if (radiusTop > 0.0001) {
    const centerIdx = positions.length / 3
    positions.push(cx, cy + hh, cz)
    normals.push(0, 1, 0)
    for (let i = 0; i <= radialSegments; i++) {
      const theta = (i / radialSegments) * Math.PI * 2
      positions.push(cx + radiusTop * Math.cos(theta), cy + hh, cz + radiusTop * Math.sin(theta))
      normals.push(0, 1, 0)
    }
    for (let i = 0; i < radialSegments; i++) {
      indices.push(centerIdx, centerIdx + 1 + i + 1, centerIdx + 1 + i)
    }
  }

  // Bottom cap
  if (radiusBottom > 0.0001) {
    const centerIdx = positions.length / 3
    positions.push(cx, cy - hh, cz)
    normals.push(0, -1, 0)
    for (let i = 0; i <= radialSegments; i++) {
      const theta = (i / radialSegments) * Math.PI * 2
      positions.push(cx + radiusBottom * Math.cos(theta), cy - hh, cz + radiusBottom * Math.sin(theta))
      normals.push(0, -1, 0)
    }
    for (let i = 0; i < radialSegments; i++) {
      indices.push(centerIdx, centerIdx + 1 + i, centerIdx + 1 + i + 1)
    }
  }

  return { positions, normals, indices }
}

function mergeGeometries(geos) {
  const positions = []
  const normals = []
  const indices = []
  let vertexOffset = 0

  for (const g of geos) {
    positions.push(...g.positions)
    normals.push(...g.normals)
    for (const idx of g.indices) {
      indices.push(idx + vertexOffset)
    }
    vertexOffset += g.positions.length / 3
  }
  return { positions, normals, indices }
}

function buildGlb(parts) {
  // parts: Array<{ name, materialName, baseColorFactor: [r,g,b,a], roughness, metallic, geometry }>
  const bufferChunks = []
  const bufferViews = []
  const accessors = []
  const materials = []
  const meshes = []
  const nodes = []
  let byteOffset = 0

  function appendBuffer(typedArray, target) {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength)
    const pad = (4 - (raw.length % 4)) % 4
    const padded = pad ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw
    const viewIndex = bufferViews.length
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: raw.length,
      ...(target ? { target } : {}),
    })
    bufferChunks.push(padded)
    byteOffset += padded.length
    return viewIndex
  }

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    const posArr = new Float32Array(part.geometry.positions)
    const normArr = new Float32Array(part.geometry.normals)
    const idxArr = new Uint16Array(part.geometry.indices)

    // Compute min/max for POSITION
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let v = 0; v < posArr.length; v += 3) {
      for (let k = 0; k < 3; k++) {
        if (posArr[v + k] < min[k]) min[k] = posArr[v + k]
        if (posArr[v + k] > max[k]) max[k] = posArr[v + k]
      }
    }

    const posView = appendBuffer(posArr, 34962) // ARRAY_BUFFER
    const normView = appendBuffer(normArr, 34962)
    const idxView = appendBuffer(idxArr, 34963) // ELEMENT_ARRAY_BUFFER

    const posAccessor = accessors.length
    accessors.push({
      bufferView: posView,
      componentType: 5126, // FLOAT
      count: posArr.length / 3,
      type: 'VEC3',
      min,
      max,
    })

    const normAccessor = accessors.length
    accessors.push({
      bufferView: normView,
      componentType: 5126,
      count: normArr.length / 3,
      type: 'VEC3',
    })

    const idxAccessor = accessors.length
    accessors.push({
      bufferView: idxView,
      componentType: 5123, // UNSIGNED_SHORT
      count: idxArr.length,
      type: 'SCALAR',
    })

    const matIdx = materials.length
    materials.push({
      name: part.materialName,
      pbrMetallicRoughness: {
        baseColorFactor: part.baseColorFactor,
        metallicFactor: part.metallic ?? 0.05,
        roughnessFactor: part.roughness ?? 0.72,
      },
    })

    const meshIdx = meshes.length
    meshes.push({
      name: part.name,
      primitives: [
        {
          attributes: {
            POSITION: posAccessor,
            NORMAL: normAccessor,
          },
          indices: idxAccessor,
          material: matIdx,
        },
      ],
    })

    nodes.push({
      name: part.name,
      mesh: meshIdx,
    })
  }

  const binBuffer = Buffer.concat(bufferChunks)
  const gltf = {
    asset: { version: '2.0', generator: 'TCV Space Planner Procedural GLB Builder' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, idx) => idx) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBuffer.length }],
  }

  const jsonStr = JSON.stringify(gltf)
  let jsonBuf = Buffer.from(jsonStr, 'utf8')
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4
  if (jsonPad) {
    jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)])
  }

  const totalLength = 12 + 8 + jsonBuf.length + 8 + binBuffer.length
  const header = Buffer.alloc(12)
  header.write('glTF', 0)
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(totalLength, 8)

  const jsonHeader = Buffer.alloc(8)
  jsonHeader.writeUInt32LE(jsonBuf.length, 0)
  jsonHeader.writeUInt32LE(0x4e4f534a, 4) // JSON

  const binHeader = Buffer.alloc(8)
  binHeader.writeUInt32LE(binBuffer.length, 0)
  binHeader.writeUInt32LE(0x004e4942, 4) // BIN

  return Buffer.concat([header, jsonHeader, jsonBuf, binHeader, binBuffer])
}

const DARK_WOOD = [0.22, 0.15, 0.1, 1.0]
const WARM_OAK = [0.58, 0.42, 0.26, 1.0]
const DARK_METAL = [0.16, 0.17, 0.2, 1.0]
const CRISP_WHITE = [0.95, 0.94, 0.91, 1.0]

const MODELS = {
  'coffee-table.glb': [
    {
      name: 'primary_body',
      materialName: 'PrimaryMaterial',
      baseColorFactor: [0.78, 0.72, 0.64, 1.0],
      roughness: 0.45,
      metallic: 0.05,
      geometry: mergeGeometries([
        createBox(1.2, 0.06, 0.7, 0, 0.39, 0),
      ]),
    },
    {
      name: 'accent_frame',
      materialName: 'FrameMaterial',
      baseColorFactor: DARK_METAL,
      roughness: 0.4,
      metallic: 0.6,
      geometry: mergeGeometries([
        createBox(0.05, 0.36, 0.05, -0.52, 0.18, -0.27),
        createBox(0.05, 0.36, 0.05, 0.52, 0.18, -0.27),
        createBox(0.05, 0.36, 0.05, -0.52, 0.18, 0.27),
        createBox(0.05, 0.36, 0.05, 0.52, 0.18, 0.27),
        createBox(1.04, 0.03, 0.54, 0, 0.14, 0),
      ]),
    },
  ],

  'sofa-3-seater.glb': [
    {
      name: 'primary_body',
      materialName: 'PrimaryMaterial',
      baseColorFactor: [0.32, 0.41, 0.49, 1.0],
      roughness: 0.85,
      metallic: 0.0,
      geometry: mergeGeometries([
        // Seat deck + 3 seat cushions
        createBox(2.2, 0.2, 0.88, 0, 0.24, 0),
        createBox(0.62, 0.14, 0.72, -0.64, 0.38, 0.06),
        createBox(0.62, 0.14, 0.72, 0, 0.38, 0.06),
        createBox(0.62, 0.14, 0.72, 0.64, 0.38, 0.06),
        // Backrest + 3 back cushions
        createBox(2.2, 0.54, 0.18, 0, 0.55, -0.35),
        createBox(0.6, 0.36, 0.14, -0.64, 0.6, -0.22),
        createBox(0.6, 0.36, 0.14, 0, 0.6, -0.22),
        createBox(0.6, 0.36, 0.14, 0.64, 0.6, -0.22),
        // Left & right arms
        createBox(0.18, 0.44, 0.88, -1.01, 0.44, 0),
        createBox(0.18, 0.44, 0.88, 1.01, 0.44, 0),
      ]),
    },
    {
      name: 'accent_frame',
      materialName: 'FrameMaterial',
      baseColorFactor: DARK_WOOD,
      roughness: 0.55,
      metallic: 0.05,
      geometry: mergeGeometries([
        createBox(0.06, 0.14, 0.06, -0.98, 0.07, -0.34),
        createBox(0.06, 0.14, 0.06, 0.98, 0.07, -0.34),
        createBox(0.06, 0.14, 0.06, -0.98, 0.07, 0.34),
        createBox(0.06, 0.14, 0.06, 0.98, 0.07, 0.34),
      ]),
    },
  ],

  'sofa-single-seater.glb': [
    {
      name: 'primary_body',
      materialName: 'PrimaryMaterial',
      baseColorFactor: [0.65, 0.46, 0.34, 1.0],
      roughness: 0.85,
      metallic: 0.0,
      geometry: mergeGeometries([
        createBox(0.94, 0.2, 0.86, 0, 0.24, 0),
        createBox(0.64, 0.14, 0.68, 0, 0.38, 0.06),
        createBox(0.94, 0.54, 0.18, 0, 0.55, -0.34),
        createBox(0.62, 0.34, 0.14, 0, 0.6, -0.21),
        createBox(0.16, 0.44, 0.86, -0.39, 0.44, 0),
        createBox(0.16, 0.44, 0.86, 0.39, 0.44, 0),
      ]),
    },
    {
      name: 'accent_frame',
      materialName: 'FrameMaterial',
      baseColorFactor: DARK_WOOD,
      roughness: 0.55,
      metallic: 0.05,
      geometry: mergeGeometries([
        createBox(0.06, 0.14, 0.06, -0.38, 0.07, -0.34),
        createBox(0.06, 0.14, 0.06, 0.38, 0.07, -0.34),
        createBox(0.06, 0.14, 0.06, -0.38, 0.07, 0.34),
        createBox(0.06, 0.14, 0.06, 0.38, 0.07, 0.34),
      ]),
    },
  ],

  'dining-chair.glb': [
    {
      name: 'primary_body',
      materialName: 'PrimaryMaterial',
      baseColorFactor: [0.76, 0.68, 0.58, 1.0],
      roughness: 0.8,
      metallic: 0.0,
      geometry: mergeGeometries([
        createBox(0.46, 0.07, 0.46, 0, 0.45, 0.02),
        createBox(0.44, 0.34, 0.06, 0, 0.68, -0.19),
      ]),
    },
    {
      name: 'accent_frame',
      materialName: 'FrameMaterial',
      baseColorFactor: DARK_WOOD,
      roughness: 0.55,
      metallic: 0.05,
      geometry: mergeGeometries([
        createBox(0.04, 0.44, 0.04, -0.2, 0.22, 0.2),
        createBox(0.04, 0.44, 0.04, 0.2, 0.22, 0.2),
        createBox(0.04, 0.82, 0.04, -0.2, 0.41, -0.2),
        createBox(0.04, 0.82, 0.04, 0.2, 0.41, -0.2),
      ]),
    },
  ],

  'round-dining-table.glb': [
    {
      name: 'primary_body',
      materialName: 'PrimaryMaterial',
      baseColorFactor: [0.85, 0.82, 0.77, 1.0],
      roughness: 0.35,
      metallic: 0.05,
      geometry: mergeGeometries([
        createCylinder(0.75, 0.75, 0.06, 20, 0, 0.72, 0),
      ]),
    },
    {
      name: 'accent_frame',
      materialName: 'FrameMaterial',
      baseColorFactor: DARK_METAL,
      roughness: 0.4,
      metallic: 0.55,
      geometry: mergeGeometries([
        createCylinder(0.11, 0.14, 0.66, 14, 0, 0.36, 0),
        createCylinder(0.42, 0.45, 0.04, 16, 0, 0.02, 0),
      ]),
    },
  ],

  'dining-table.glb': [
    {
      name: 'primary_body',
      materialName: 'PrimaryMaterial',
      baseColorFactor: [0.64, 0.48, 0.33, 1.0],
      roughness: 0.5,
      metallic: 0.05,
      geometry: mergeGeometries([
        createBox(1.8, 0.06, 0.95, 0, 0.72, 0),
      ]),
    },
    {
      name: 'accent_frame',
      materialName: 'FrameMaterial',
      baseColorFactor: DARK_METAL,
      roughness: 0.45,
      metallic: 0.5,
      geometry: mergeGeometries([
        createBox(0.06, 0.69, 0.06, -0.8, 0.345, -0.38),
        createBox(0.06, 0.69, 0.06, 0.8, 0.345, -0.38),
        createBox(0.06, 0.69, 0.06, -0.8, 0.345, 0.38),
        createBox(0.06, 0.69, 0.06, 0.8, 0.345, 0.38),
      ]),
    },
  ],

  'king-bed.glb': [
    {
      name: 'primary_body',
      materialName: 'PrimaryMaterial',
      baseColorFactor: [0.29, 0.36, 0.44, 1.0],
      roughness: 0.85,
      metallic: 0.0,
      geometry: mergeGeometries([
        // Upholstered headboard
        createBox(2.08, 1.15, 0.14, 0, 0.575, -0.98),
        // Bed frame surround
        createBox(2.04, 0.24, 2.04, 0, 0.2, 0.02),
        // Decorative throw runner across foot of bed
        createBox(1.94, 0.05, 0.55, 0, 0.56, 0.62),
      ]),
    },
    {
      name: 'secondary_detail',
      materialName: 'DetailMaterial',
      baseColorFactor: CRISP_WHITE,
      roughness: 0.9,
      metallic: 0.0,
      geometry: mergeGeometries([
        // Mattress
        createBox(1.9, 0.24, 1.9, 0, 0.44, 0.02),
        // Two pillows
        createBox(0.72, 0.14, 0.42, -0.46, 0.61, -0.68),
        createBox(0.72, 0.14, 0.42, 0.46, 0.61, -0.68),
      ]),
    },
    {
      name: 'accent_frame',
      materialName: 'FrameMaterial',
      baseColorFactor: DARK_WOOD,
      roughness: 0.55,
      metallic: 0.05,
      geometry: mergeGeometries([
        createBox(0.08, 0.1, 0.08, -0.92, 0.05, -0.9),
        createBox(0.08, 0.1, 0.08, 0.92, 0.05, -0.9),
        createBox(0.08, 0.1, 0.08, -0.92, 0.05, 0.94),
        createBox(0.08, 0.1, 0.08, 0.92, 0.05, 0.94),
      ]),
    },
  ],

  'side-table.glb': [
    {
      name: 'primary_body',
      materialName: 'PrimaryMaterial',
      baseColorFactor: [0.82, 0.77, 0.68, 1.0],
      roughness: 0.4,
      metallic: 0.05,
      geometry: mergeGeometries([
        createCylinder(0.28, 0.28, 0.05, 16, 0, 0.54, 0),
      ]),
    },
    {
      name: 'accent_frame',
      materialName: 'FrameMaterial',
      baseColorFactor: DARK_METAL,
      roughness: 0.35,
      metallic: 0.65,
      geometry: mergeGeometries([
        createCylinder(0.04, 0.05, 0.5, 10, 0, 0.27, 0),
        createCylinder(0.2, 0.22, 0.03, 14, 0, 0.015, 0),
      ]),
    },
  ],

  'parasol.glb': [
    {
      name: 'primary_body',
      materialName: 'PrimaryMaterial',
      baseColorFactor: [0.91, 0.85, 0.74, 1.0],
      roughness: 0.85,
      metallic: 0.0,
      geometry: mergeGeometries([
        createCylinder(0.08, 1.45, 0.42, 8, 0, 2.38, 0),
      ]),
    },
    {
      name: 'accent_frame',
      materialName: 'FrameMaterial',
      baseColorFactor: WARM_OAK,
      roughness: 0.6,
      metallic: 0.1,
      geometry: mergeGeometries([
        createCylinder(0.035, 0.035, 2.35, 10, 0, 1.18, 0),
        createCylinder(0.32, 0.36, 0.08, 12, 0, 0.04, 0),
      ]),
    },
  ],

  'lounger-chair.glb': [
    {
      name: 'primary_body',
      materialName: 'PrimaryMaterial',
      baseColorFactor: [0.88, 0.84, 0.78, 1.0],
      roughness: 0.85,
      metallic: 0.0,
      geometry: mergeGeometries([
        // Flat cushion
        createBox(0.68, 0.09, 1.25, 0, 0.35, 0.28),
        // Reclined backrest cushion
        createBox(0.68, 0.09, 0.68, 0, 0.54, -0.58, 0.58),
      ]),
    },
    {
      name: 'accent_frame',
      materialName: 'FrameMaterial',
      baseColorFactor: WARM_OAK,
      roughness: 0.6,
      metallic: 0.05,
      geometry: mergeGeometries([
        createBox(0.74, 0.07, 1.9, 0, 0.27, 0),
        createBox(0.06, 0.24, 0.06, -0.32, 0.12, -0.82),
        createBox(0.06, 0.24, 0.06, 0.32, 0.12, -0.82),
        createBox(0.06, 0.24, 0.06, -0.32, 0.12, 0.82),
        createBox(0.06, 0.24, 0.06, 0.32, 0.12, 0.82),
      ]),
    },
  ],
}

for (const [filename, parts] of Object.entries(MODELS)) {
  const buf = buildGlb(parts)
  const outPath = path.join(OUT_DIR, filename)
  fs.writeFileSync(outPath, buf)
  console.log(`Generated ${filename} (${buf.length} bytes)`)
}
