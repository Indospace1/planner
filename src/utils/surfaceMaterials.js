import * as THREE from 'three'

export const SURFACE_TABS = [
  { id: 'floor', label: 'Floor' },
  { id: 'wall', label: 'Wall' },
]

export const FLOOR_MATERIAL_GROUPS = [
  {
    id: 'granit-ceramic',
    label: 'Granit / Ceramic',
    materials: [
      {
        id: 'pearl',
        shortName: 'White',
        name: 'White Pearl',
        category: 'floor',
        group: 'granit-ceramic',
        pattern: 'ceramic',
        color: '#F5F4F0',
        accentColor: '#E4E2DC',
        gridColor: '#CFCBC4',
        roughness: 0.35,
        metalness: 0.04,
        tileSize: 1.2,
      },
      {
        id: 'marble',
        shortName: 'Travertine',
        name: 'Travertine Marble',
        category: 'floor',
        group: 'granit-ceramic',
        pattern: 'travertine',
        color: '#DDD5C7',
        accentColor: '#C5B9A5',
        gridColor: '#B9B0A0',
        roughness: 0.38,
        metalness: 0.04,
        tileSize: 1.5,
      },
      {
        id: 'warm-gray',
        shortName: 'Warm Gray',
        name: 'Warm Gray Granite',
        category: 'floor',
        group: 'granit-ceramic',
        pattern: 'ceramic',
        color: '#A59B8F',
        accentColor: '#8E8478',
        gridColor: '#7C7369',
        roughness: 0.55,
        metalness: 0.05,
        tileSize: 1.2,
      },
      {
        id: 'stone',
        shortName: 'Limestone',
        name: 'Limestone Terrace',
        category: 'floor',
        group: 'granit-ceramic',
        pattern: 'limestone',
        color: '#C9C2B5',
        accentColor: '#B3AA9B',
        gridColor: '#9E978B',
        roughness: 0.72,
        metalness: 0.03,
        tileSize: 1.4,
      },
      {
        id: 'terrazzo',
        shortName: 'Resort Terrazzo',
        name: 'Resort Terrazzo',
        category: 'floor',
        group: 'granit-ceramic',
        pattern: 'terrazzo',
        color: '#E3DDD2',
        accentColor: '#B59D84',
        gridColor: '#BDB5A7',
        roughness: 0.45,
        metalness: 0.04,
        tileSize: 1.2,
      },
      {
        id: 'concrete',
        shortName: 'Architect Concrete',
        name: 'Architectural Concrete',
        category: 'floor',
        group: 'granit-ceramic',
        pattern: 'concrete',
        color: '#91969D',
        accentColor: '#787D85',
        gridColor: '#70757C',
        roughness: 0.82,
        metalness: 0.03,
        tileSize: 2.0,
      },
    ],
  },
  {
    id: 'woods',
    label: 'Woods',
    materials: [
      {
        id: 'oak',
        shortName: 'Natural Oak',
        name: 'Natural Oak',
        category: 'floor',
        group: 'woods',
        pattern: 'wood',
        color: '#C7A27A',
        accentColor: '#A88159',
        gridColor: '#8C6846',
        roughness: 0.62,
        metalness: 0.03,
        tileSize: 1.8,
      },
      {
        id: 'teak',
        shortName: 'Teak',
        name: 'Natural Teak',
        category: 'floor',
        group: 'woods',
        pattern: 'wood',
        color: '#A56D3F',
        accentColor: '#84522B',
        gridColor: '#6E4524',
        roughness: 0.58,
        metalness: 0.04,
        tileSize: 1.8,
      },
      {
        id: 'walnut',
        shortName: 'Walnut',
        name: 'Warm Walnut',
        category: 'floor',
        group: 'woods',
        pattern: 'wood',
        color: '#6E4C36',
        accentColor: '#523624',
        gridColor: '#483021',
        roughness: 0.56,
        metalness: 0.04,
        tileSize: 1.8,
      },
      {
        id: 'dark-wood',
        shortName: 'Dark Wood',
        name: 'Dark Espresso Wood',
        category: 'floor',
        group: 'woods',
        pattern: 'wood',
        color: '#3E2B21',
        accentColor: '#2A1B14',
        gridColor: '#291B14',
        roughness: 0.54,
        metalness: 0.05,
        tileSize: 1.8,
      },
      {
        id: 'deck-teak',
        shortName: 'Teak Deck',
        name: 'Teak Wood Deck',
        category: 'floor',
        group: 'woods',
        pattern: 'deck',
        color: '#A97447',
        accentColor: '#7A4E2A',
        gridColor: '#6B4423',
        roughness: 0.68,
        metalness: 0.03,
        tileSize: 1.6,
      },
      {
        id: 'deck-cedar',
        shortName: 'Warm Cedar Deck',
        name: 'Warm Cedar Deck',
        category: 'floor',
        group: 'woods',
        pattern: 'deck',
        color: '#BA7A4B',
        accentColor: '#8B542E',
        gridColor: '#7A4928',
        roughness: 0.7,
        metalness: 0.02,
        tileSize: 1.6,
      },
      {
        id: 'deck-merbau',
        shortName: 'Merbau Deck',
        name: 'Merbau Hardwood Deck',
        category: 'floor',
        group: 'woods',
        pattern: 'deck',
        color: '#7B432C',
        accentColor: '#542A19',
        gridColor: '#4A2416',
        roughness: 0.64,
        metalness: 0.04,
        tileSize: 1.6,
      },
      {
        id: 'deck-weathered',
        shortName: 'Weathered Deck',
        name: 'Weathered Coastal Deck',
        category: 'floor',
        group: 'woods',
        pattern: 'deck',
        color: '#9C9489',
        accentColor: '#746D63',
        gridColor: '#696259',
        roughness: 0.78,
        metalness: 0.02,
        tileSize: 1.6,
      },
      {
        id: 'deck-wpc-brown',
        shortName: 'WPC Walnut Deck',
        name: 'WPC Walnut Deck',
        category: 'floor',
        group: 'woods',
        pattern: 'deck',
        color: '#634736',
        accentColor: '#412D21',
        gridColor: '#3B281D',
        roughness: 0.66,
        metalness: 0.04,
        tileSize: 1.6,
      },
      {
        id: 'deck-wpc-charcoal',
        shortName: 'WPC Charcoal Deck',
        name: 'WPC Charcoal Deck',
        category: 'floor',
        group: 'woods',
        pattern: 'deck',
        color: '#494C50',
        accentColor: '#2E3135',
        gridColor: '#2B2E32',
        roughness: 0.72,
        metalness: 0.05,
        tileSize: 1.6,
      },
    ],
  },
  {
    id: 'grass',
    label: 'Grass',
    materials: [
      {
        id: 'natural-lawn',
        shortName: 'Natural Lawn',
        name: 'Natural Lawn',
        category: 'floor',
        group: 'grass',
        pattern: 'grass',
        color: '#5C8A3E',
        accentColor: '#416929',
        gridColor: '#3E6428',
        roughness: 0.94,
        metalness: 0.0,
        tileSize: 1.5,
      },
      {
        id: 'synthetic-grass',
        shortName: 'Synthetic',
        name: 'Synthetic Turf',
        category: 'floor',
        group: 'grass',
        pattern: 'grass-synthetic',
        color: '#4B823B',
        accentColor: '#3B6B2E',
        gridColor: '#355E2A',
        roughness: 0.88,
        metalness: 0.02,
        tileSize: 1.2,
      },
    ],
  },
]

export const WALL_MATERIAL_GROUPS = [
  {
    id: 'partition-walls',
    label: 'Partition Walls',
    materials: [
      {
        id: 'wall-wpc-teak',
        shortName: 'WPC Teak',
        name: 'WPC Teak Partition',
        category: 'wall',
        group: 'partition-walls',
        pattern: 'wpc-wall',
        color: '#9C6B43',
        accentColor: '#6B4527',
        roughness: 0.64,
        metalness: 0.04,
        opacity: 1,
        transparent: false,
      },
      {
        id: 'wall-wpc-charcoal',
        shortName: 'WPC Charcoal',
        name: 'WPC Charcoal Partition',
        category: 'wall',
        group: 'partition-walls',
        pattern: 'wpc-wall',
        color: '#3F4247',
        accentColor: '#23262A',
        roughness: 0.68,
        metalness: 0.06,
        opacity: 1,
        transparent: false,
      },
      {
        id: 'wall-plaster-white',
        shortName: 'White Wall',
        name: 'White Plaster Wall',
        category: 'wall',
        group: 'partition-walls',
        pattern: 'plaster-wall',
        color: '#F1EFEA',
        accentColor: '#DFDCD5',
        roughness: 0.88,
        metalness: 0.01,
        opacity: 1,
        transparent: false,
      },
      {
        id: 'wall-plaster-warm',
        shortName: 'Warm Wall',
        name: 'Warm Concrete Wall',
        category: 'wall',
        group: 'partition-walls',
        pattern: 'plaster-wall',
        color: '#C9C2B8',
        accentColor: '#AFA79C',
        roughness: 0.86,
        metalness: 0.02,
        opacity: 1,
        transparent: false,
      },
      {
        id: 'wall-wood-oak',
        shortName: 'Oak Wood',
        name: 'Oak Wood Partition',
        category: 'wall',
        group: 'partition-walls',
        pattern: 'wood-wall',
        color: '#C29A6F',
        accentColor: '#98724B',
        roughness: 0.6,
        metalness: 0.03,
        opacity: 1,
        transparent: false,
      },
      {
        id: 'wall-wood-walnut',
        shortName: 'Walnut Wood',
        name: 'Walnut Wood Partition',
        category: 'wall',
        group: 'partition-walls',
        pattern: 'wood-wall',
        color: '#634330',
        accentColor: '#432B1D',
        roughness: 0.58,
        metalness: 0.04,
        opacity: 1,
        transparent: false,
      },
    ],
  },
  {
    id: 'curtain-walls',
    label: 'Curtain Walls',
    materials: [
      {
        id: 'curtain-clear',
        shortName: 'Clear Glass',
        name: 'Clear Glass Curtain Wall',
        category: 'wall',
        group: 'curtain-walls',
        pattern: 'curtain-wall',
        color: '#C7E2F0',
        accentColor: '#334155',
        frameColor: '#334155',
        roughness: 0.12,
        metalness: 0.15,
        opacity: 0.36,
        transparent: true,
      },
      {
        id: 'curtain-tinted',
        shortName: 'Smoked Glass',
        name: 'Smoked Glass Curtain Wall',
        category: 'wall',
        group: 'curtain-walls',
        pattern: 'curtain-wall',
        color: '#4B5E70',
        accentColor: '#1E293B',
        frameColor: '#1E293B',
        roughness: 0.14,
        metalness: 0.22,
        opacity: 0.5,
        transparent: true,
      },
      {
        id: 'curtain-frosted',
        shortName: 'Frosted Glass',
        name: 'Frosted Glass Curtain Wall',
        category: 'wall',
        group: 'curtain-walls',
        pattern: 'curtain-wall',
        color: '#DCE7EE',
        accentColor: '#64748B',
        frameColor: '#64748B',
        roughness: 0.42,
        metalness: 0.08,
        opacity: 0.62,
        transparent: true,
      },
      {
        id: 'curtain-bronze',
        shortName: 'Bronze Mullion',
        name: 'Bronze Mullion Curtain Wall',
        category: 'wall',
        group: 'curtain-walls',
        pattern: 'curtain-wall',
        color: '#A59584',
        accentColor: '#4A392C',
        frameColor: '#4A392C',
        roughness: 0.18,
        metalness: 0.25,
        opacity: 0.44,
        transparent: true,
      },
    ],
  },
]

export const ALL_FLOOR_MATERIALS = FLOOR_MATERIAL_GROUPS.flatMap((g) => g.materials)
export const ALL_WALL_MATERIALS = WALL_MATERIAL_GROUPS.flatMap((g) => g.materials)

// Legacy IDs from older saved planner JSON files
const LEGACY_FLOOR_MAP = {
  white: 'pearl',
  sand: 'terrazzo',
  carpet: 'warm-gray',
}

export function findFloorMaterial(id, extraMaterials = null) {
  if (!id) return ALL_FLOOR_MATERIALS[0]
  const resolvedId = LEGACY_FLOOR_MAP[id] || id
  const match = ALL_FLOOR_MATERIALS.find((m) => m.id === resolvedId)
  if (match) return match
  if (Array.isArray(extraMaterials)) {
    const legacy = extraMaterials.find((m) => m.id === id)
    if (legacy) return legacy
  }
  return ALL_FLOOR_MATERIALS[0]
}

export function findWallMaterial(id) {
  if (!id || id === 'none') return null
  return ALL_WALL_MATERIALS.find((m) => m.id === id) || null
}

/**
 * Returns a rich CSS style object for circular swatch dots in the UI.
 */
export function getMaterialSwatchStyle(mat) {
  if (!mat) return { backgroundColor: '#cbd5e1' }

  switch (mat.pattern) {
    case 'terrazzo':
      return {
        backgroundColor: mat.color,
        backgroundImage: `radial-gradient(${mat.accentColor} 18%, transparent 20%), radial-gradient(#8A7967 16%, transparent 18%), radial-gradient(#F8F5EE 16%, transparent 18%)`,
        backgroundSize: '7px 7px',
        backgroundPosition: '0 0, 3px 4px, 5px 1px',
      }
    case 'grass':
    case 'grass-synthetic':
      return {
        backgroundColor: mat.color,
        backgroundImage: `radial-gradient(${mat.accentColor} 28%, transparent 32%), radial-gradient(#79AD52 20%, transparent 25%)`,
        backgroundSize: '5px 5px',
        backgroundPosition: '0 0, 2.5px 2.5px',
      }
    case 'deck':
    case 'wpc-wall':
    case 'wood-wall':
      return {
        backgroundColor: mat.color,
        backgroundImage: `repeating-linear-gradient(90deg, ${mat.color} 0px, ${mat.color} 2.5px, ${mat.accentColor} 2.5px, ${mat.accentColor} 3.5px)`,
      }
    case 'wood':
      return {
        backgroundColor: mat.color,
        backgroundImage: `repeating-linear-gradient(135deg, ${mat.color} 0px, ${mat.color} 3px, ${mat.accentColor} 3px, ${mat.accentColor} 4px)`,
      }
    case 'curtain-wall':
      return {
        backgroundColor: mat.color,
        backgroundImage: `linear-gradient(135deg, rgba(255,255,255,0.65) 0%, ${mat.color} 55%, ${mat.accentColor} 100%)`,
      }
    default:
      return {
        backgroundColor: mat.color,
      }
  }
}

// ── Procedural Three.js Canvas Texture Generator ──

const surfaceTextureCache = new Map()

function seededRandom(seed) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

function hashString(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h) + 1
}

function drawSurfaceCanvas(mat) {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const rand = seededRandom(hashString(mat.id || 'default'))

  ctx.fillStyle = mat.color || '#DDD5C7'
  ctx.fillRect(0, 0, size, size)

  const accent = mat.accentColor || '#B5ACA0'

  switch (mat.pattern) {
    case 'ceramic': {
      // Subtle micro-grain
      for (let i = 0; i < 450; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'
        ctx.fillRect(rand() * size, rand() * size, 2, 2)
      }
      // Clean ceramic tile grout lines (2x2 tiles per repeat)
      ctx.strokeStyle = 'rgba(0,0,0,0.11)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(size, 0)
      ctx.moveTo(0, size / 2)
      ctx.lineTo(size, size / 2)
      ctx.moveTo(0, 0)
      ctx.lineTo(0, size)
      ctx.moveTo(size / 2, 0)
      ctx.lineTo(size / 2, size)
      ctx.stroke()
      break
    }

    case 'travertine': {
      // Soft horizontal travertine stone veins
      for (let y = 0; y < size; y += 3) {
        const alpha = 0.03 + rand() * 0.08
        ctx.fillStyle = rand() > 0.45 ? accent : '#EFEAE0'
        ctx.globalAlpha = alpha
        ctx.fillRect(0, y, size, 1 + rand() * 3)
      }
      ctx.globalAlpha = 1
      ctx.strokeStyle = 'rgba(90,78,62,0.14)'
      ctx.lineWidth = 1.5
      ctx.strokeRect(1, 1, size - 2, size / 2 - 1)
      ctx.strokeRect(1, size / 2, size - 2, size / 2 - 1)
      break
    }

    case 'limestone': {
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(60,55,48,0.06)'
        const r = 1 + rand() * 2.5
        ctx.fillRect(rand() * size, rand() * size, r, r)
      }
      ctx.strokeStyle = 'rgba(70,65,58,0.14)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(size, 0)
      ctx.moveTo(0, size / 2)
      ctx.lineTo(size, size / 2)
      ctx.moveTo(size / 2, 0)
      ctx.lineTo(size / 2, size / 2)
      ctx.moveTo(0, size / 2)
      ctx.lineTo(0, size)
      ctx.stroke()
      break
    }

    case 'terrazzo': {
      const chipColors = ['#9D856B', '#C6B8A3', '#6F6A64', '#F5F2EB', '#B89172', '#7E8382']
      for (let i = 0; i < 240; i++) {
        const x = rand() * size
        const y = rand() * size
        const w = 2 + rand() * 7
        const h = 2 + rand() * 6
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(rand() * Math.PI)
        ctx.fillStyle = chipColors[Math.floor(rand() * chipColors.length)]
        ctx.globalAlpha = 0.65 + rand() * 0.3
        ctx.beginPath()
        ctx.moveTo(-w / 2, -h / 3)
        ctx.lineTo(w / 2, -h / 2)
        ctx.lineTo(w / 3, h / 2)
        ctx.lineTo(-w / 2, h / 3)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }
      ctx.globalAlpha = 1
      break
    }

    case 'concrete': {
      for (let i = 0; i < 40; i++) {
        const x = rand() * size
        const y = rand() * size
        const rad = 18 + rand() * 44
        const grad = ctx.createRadialGradient(x, y, 2, x, y, rad)
        grad.addColorStop(0, rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(25,28,32,0.08)')
        grad.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = grad
        ctx.fillRect(0, 0, size, size)
      }
      for (let i = 0; i < 700; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)'
        ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5)
      }
      break
    }

    case 'wood': {
      const planks = 6
      const plankH = size / planks
      for (let p = 0; p < planks; p++) {
        const y0 = p * plankH
        // Subtle tone variation per plank
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)'
        ctx.fillRect(0, y0, size, plankH)
        // Fine wood grain lines
        for (let g = 0; g < 18; g++) {
          ctx.fillStyle = rand() > 0.4 ? accent : 'rgba(255,255,255,0.08)'
          ctx.globalAlpha = 0.08 + rand() * 0.14
          ctx.fillRect(0, y0 + rand() * plankH, size, 1 + rand() * 1.5)
        }
        ctx.globalAlpha = 1
        // Plank horizontal seam
        ctx.fillStyle = 'rgba(25,15,8,0.25)'
        ctx.fillRect(0, y0, size, 1.5)
        // Staggered vertical end joint
        const jointX = ((p * 97 + 40) % size)
        ctx.fillRect(jointX, y0, 1.5, plankH)
      }
      break
    }

    case 'deck': {
      const boards = 8
      const boardH = size / boards
      for (let b = 0; b < boards; b++) {
        const y0 = b * boardH
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)'
        ctx.fillRect(0, y0, size, boardH - 3)
        // Subtle deck wood grain
        for (let g = 0; g < 14; g++) {
          ctx.fillStyle = accent
          ctx.globalAlpha = 0.12 + rand() * 0.16
          ctx.fillRect(0, y0 + rand() * (boardH - 4), size, 1.2)
        }
        ctx.globalAlpha = 1
        // Dark outdoor deck gap between slats
        ctx.fillStyle = 'rgba(18,12,8,0.68)'
        ctx.fillRect(0, y0 + boardH - 3.5, size, 3.5)
        // Subtle bevel highlight
        ctx.fillStyle = 'rgba(255,255,255,0.12)'
        ctx.fillRect(0, y0, size, 1)
      }
      break
    }

    case 'grass':
    case 'grass-synthetic': {
      const isSynth = mat.pattern === 'grass-synthetic'
      const count = isSynth ? 1600 : 2200
      for (let i = 0; i < count; i++) {
        const x = rand() * size
        const y = rand() * size
        const len = isSynth ? 3 + rand() * 3 : 4 + rand() * 6
        const angle = (rand() - 0.5) * 0.8
        ctx.strokeStyle =
          rand() > 0.65
            ? '#74A64B'
            : rand() > 0.3
              ? accent
              : '#365824'
        ctx.globalAlpha = isSynth ? 0.35 : 0.48
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x + Math.sin(angle) * len, y - Math.cos(angle) * len)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
      break
    }

    case 'wpc-wall': {
      // Vertical fluted WPC slats
      const slats = 16
      const slatW = size / slats
      for (let s = 0; s < slats; s++) {
        const x0 = s * slatW
        const grad = ctx.createLinearGradient(x0, 0, x0 + slatW, 0)
        grad.addColorStop(0, 'rgba(0,0,0,0.45)')
        grad.addColorStop(0.18, mat.color)
        grad.addColorStop(0.65, mat.color)
        grad.addColorStop(0.85, accent)
        grad.addColorStop(1, 'rgba(0,0,0,0.52)')
        ctx.fillStyle = grad
        ctx.fillRect(x0, 0, slatW, size)
      }
      break
    }

    case 'wood-wall': {
      // Vertical timber paneling with warm grain
      const planks = 8
      const plankW = size / planks
      for (let p = 0; p < planks; p++) {
        const x0 = p * plankW
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)'
        ctx.fillRect(x0, 0, plankW, size)
        for (let g = 0; g < 14; g++) {
          ctx.fillStyle = accent
          ctx.globalAlpha = 0.1 + rand() * 0.15
          ctx.fillRect(x0 + rand() * plankW, 0, 1.2, size)
        }
        ctx.globalAlpha = 1
        ctx.fillStyle = 'rgba(20,12,6,0.34)'
        ctx.fillRect(x0, 0, 2, size)
      }
      break
    }

    case 'plaster-wall': {
      for (let i = 0; i < 650; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'
        ctx.fillRect(rand() * size, rand() * size, 2, 2)
      }
      break
    }

    case 'curtain-wall': {
      // Glass pane with crisp architectural aluminum mullions & transoms
      const grad = ctx.createLinearGradient(0, 0, size, size)
      grad.addColorStop(0, 'rgba(255,255,255,0.32)')
      grad.addColorStop(0.45, mat.color)
      grad.addColorStop(1, 'rgba(255,255,255,0.18)')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, size, size)

      // Aluminum mullions
      ctx.fillStyle = mat.frameColor || '#334155'
      ctx.fillRect(0, 0, 10, size)
      ctx.fillRect(size - 4, 0, 4, size)
      ctx.fillRect(0, 0, size, 10)
      ctx.fillRect(0, size / 2 - 4, size, 8)
      ctx.fillRect(0, size - 10, size, 10)
      break
    }

    default:
      break
  }

  return canvas
}

// The cached 256 px tile of a material (one tile = mat.tileSize meters), for 2D plan pattern fills.
export function getSurfaceCanvas(mat) {
  if (!mat || typeof document === 'undefined') return null
  const baseKey = `${mat.id}::${mat.pattern || 'solid'}`
  let baseCanvas = surfaceTextureCache.get(baseKey)
  if (!baseCanvas) {
    baseCanvas = drawSurfaceCanvas(mat)
    surfaceTextureCache.set(baseKey, baseCanvas)
  }
  return baseCanvas
}

/**
 * Returns a cached procedural Three.js CanvasTexture configured for repeating across a surface.
 */
export function getSurfaceTexture(mat, repeatX = 4, repeatY = 4) {
  if (!mat || typeof document === 'undefined') return null

  const tex = new THREE.CanvasTexture(getSurfaceCanvas(mat))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(Math.max(1, repeatX), Math.max(1, repeatY))
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}
