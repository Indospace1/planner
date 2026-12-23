import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/**
 * Converts a swatch asset URL to its 128px thumbnail variant.
 * e.g. /swatch_option/HT02/HT02.jpg -> /swatch_option/HT02/128/HT02.jpg
 */
export function convertSwatchUrl(url) {
  if (!url || typeof url !== 'string') return ''
  if (!url.includes('/swatch_option/')) return url
  if (/\/swatch_option\/[^/]+\/\d+\//.test(url)) return url
  return url.replace(/\/swatch_option\/([^/]+)\//, '/swatch_option/$1/128/')
}

/**
 * Converts a 128px swatch texture URL to its 512px 3D-ready texture variant.
 */
export function convertSwatchTextureUrl(url) {
  if (!url || typeof url !== 'string') return ''
  if (/\/128(?=\/)/.test(url)) {
    return url.replace(/\/128(?=\/)/, '/512')
  }
  if (url.includes('/swatch_option/') && !/\/swatch_option\/[^/]+\/\d+\//.test(url)) {
    return url.replace(/\/swatch_option\/([^/]+)\//, '/swatch_option/$1/512/')
  }
  return url
}

/**
 * Parses hex (#RGB, #RGBA, #RRGGBB, #RRGGBBAA) or rgb()/rgba() strings into normalized [0..1] RGBA.
 */
export function hexToRGBA(value) {
  if (!value || typeof value !== 'string') {
    return { r: 1, g: 1, b: 1, a: 1 }
  }

  const input = value.trim()
  const hex = input.replace(/^#/, '')

  if (/^[0-9a-f]{3,4}$/i.test(hex)) {
    const expanded = hex
      .split('')
      .map((channel) => channel + channel)
      .join('')
    return hexToRGBA(`#${expanded}`)
  }

  if (/^[0-9a-f]{6,8}$/i.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16) / 255,
      g: parseInt(hex.slice(2, 4), 16) / 255,
      b: parseInt(hex.slice(4, 6), 16) / 255,
      a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
    }
  }

  const rgb = input.match(
    /^rgba?\(\s*([\d.]+)%?\s*,\s*([\d.]+)%?\s*,\s*([\d.]+)%?(?:\s*,\s*([\d.]+))?\s*\)$/i
  )
  if (rgb) {
    const channels = [rgb[1], rgb[2], rgb[3]].map((channel) => {
      const numeric = Number(channel)
      return input.includes('%') ? numeric / 100 : numeric / 255
    })
    return {
      r: Math.min(1, Math.max(0, channels[0] ?? 1)),
      g: Math.min(1, Math.max(0, channels[1] ?? 1)),
      b: Math.min(1, Math.max(0, channels[2] ?? 1)),
      a: Math.min(1, Math.max(0, Number(rgb[4] ?? 1))),
    }
  }

  console.warn(`Unsupported swatch color format: ${value}`)
  return { r: 1, g: 1, b: 1, a: 1 }
}

/**
 * Returns whether a string looks like an HTTP(S) image URL.
 */
export function isImageUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim())
}

/**
 * Returns the best preview image URL or CSS background color for a swatch button in the UI.
 */
export function getSwatchDisplay(swatch) {
  if (!swatch) return { imageUrl: null, color: '#cbd5e1' }
  if (isImageUrl(swatch.texture)) {
    return { imageUrl: convertSwatchUrl(swatch.texture), color: swatch.hsl || '#ffffff' }
  }
  if (isImageUrl(swatch.swatchcolor)) {
    return { imageUrl: convertSwatchUrl(swatch.swatchcolor), color: swatch.hsl || '#ffffff' }
  }
  const color =
    swatch.hsl && swatch.hsl !== '#ffffff'
      ? swatch.hsl
      : swatch.swatchcolor || swatch.hsl || '#cbd5e1'
  return { imageUrl: null, color }
}

// ── Three.js Texture & Material Caches ──

const textureLoader = new THREE.TextureLoader()
textureLoader.setCrossOrigin('anonymous')

// Maps resolved URL -> { texture: THREE.Texture, loaded: boolean, listeners: Set<Function> }
const textureCache = new Map()

function configureLoadedTexture(tex) {
  tex.colorSpace = THREE.SRGBColorSpace
  tex.flipY = false
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.needsUpdate = true
}

/**
 * Loads and caches a Three.js Texture for glTF PBR baseColorMap application.
 * Registers all concurrent onLoad callbacks so multiple materials/instances
 * sharing an in-flight texture all receive updates once loaded.
 */
export function loadCachedTexture(rawUrl, onLoadCallback) {
  const url = convertSwatchTextureUrl(rawUrl)
  if (!url) return null

  const existing = textureCache.get(url)
  if (existing) {
    if (onLoadCallback) {
      if (existing.loaded) {
        onLoadCallback(existing.texture)
      } else {
        existing.listeners.add(onLoadCallback)
      }
    }
    return existing.texture
  }

  const entry = {
    texture: null,
    loaded: false,
    listeners: new Set(),
  }
  if (onLoadCallback) {
    entry.listeners.add(onLoadCallback)
  }

  const notifyLoaded = (loaded) => {
    configureLoadedTexture(loaded)
    entry.texture = loaded
    entry.loaded = true
    entry.listeners.forEach((cb) => {
      try {
        cb(loaded)
      } catch (err) {
        console.warn('[MaterialUtils] Texture callback error:', err)
      }
    })
    entry.listeners.clear()
  }

  const tex = textureLoader.load(
    url,
    (loaded) => {
      notifyLoaded(loaded)
    },
    undefined,
    (err) => {
      // Fallback to rawUrl (e.g. 128px) if 512px variant is unavailable on CDN
      if (rawUrl && rawUrl !== url) {
        console.warn('[MaterialUtils] 512px texture failed, falling back to original URL:', rawUrl)
        textureLoader.load(
          rawUrl,
          (fallbackLoaded) => {
            tex.image = fallbackLoaded.image
            notifyLoaded(tex)
          },
          undefined,
          (fallbackErr) => {
            console.warn('[MaterialUtils] Failed to load fallback swatch texture:', rawUrl, fallbackErr)
          }
        )
        return
      }
      console.warn('[MaterialUtils] Failed to load swatch texture:', url, err)
    }
  )

  configureLoadedTexture(tex)
  entry.texture = tex
  textureCache.set(url, entry)
  return tex
}

/**
 * Applies optional PBR material properties (metallic, roughness, emissive) onto a Three.js Material.
 */
export function applyThreeMaterialProperties(material, properties) {
  if (!material || !properties) return

  if (properties.metallic !== undefined && properties.metallic !== null && 'metalness' in material) {
    const val = Number(properties.metallic)
    if (Number.isFinite(val)) material.metalness = val
  }
  if (properties.roughness !== undefined && properties.roughness !== null && 'roughness' in material) {
    const val = Number(properties.roughness)
    if (Number.isFinite(val)) material.roughness = val
  }
  if (
    Array.isArray(properties.emissive) &&
    properties.emissive.length >= 3 &&
    material.emissive
  ) {
    material.emissive.setRGB(
      Number(properties.emissive[0]) || 0,
      Number(properties.emissive[1]) || 0,
      Number(properties.emissive[2]) || 0
    )
  }
}

/**
 * Applies a color swatch (ApplyColor) directly onto a Three.js Material,
 * matching model-viewer's pbrMetallicRoughness.setBaseColorFactor + material_properties.
 */
const WOOD_FINISH = /teak|oak|wood|walnut|acacia|mahogany|bamboo/i

export function ApplyColor(material, swatch, materialProperties) {
  if (!material || !swatch) return

  const colorStr =
    (!isImageUrl(swatch.hsl) && swatch.hsl) ||
    (!isImageUrl(swatch.swatchcolor) && swatch.swatchcolor) ||
    '#ffffff'
  const rgba = hexToRGBA(colorStr)

  if (material.color) {
    // Wood finishes are a tint over the model's baked grain (Weathered Grey Teak T2 = #90B2FC on natural teak).
    // The configurator multiplies the grain by the tint at face value; converting it from sRGB first makes it
    // far bluer. Other colors are sRGB hex and are converted to the linear working space.
    const tint = Boolean(material.map) && WOOD_FINISH.test(swatch.name || '')
    material.color.setRGB(rgba.r, rgba.g, rgba.b, tint ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace)
  }
  if (rgba.a < 1) {
    material.opacity = rgba.a
    material.transparent = true
  }
  if (materialProperties) {
    applyThreeMaterialProperties(material, materialProperties)
  }
  material.needsUpdate = true
}

/**
 * Applies a texture swatch (ApplyTexture) directly onto a Three.js Material,
 * matching model-viewer's baseColorTexture.setTexture + material_properties.
 */
export function ApplyTexture(material, swatch, materialProperties, { origMap = null, onTextureReady } = {}) {
  if (!material || !swatch) return

  if (material.color) {
    material.color.setRGB(1, 1, 1)
  }

  const rawTexUrl = isImageUrl(swatch.texture)
    ? swatch.texture
    : isImageUrl(swatch.swatchcolor)
      ? swatch.swatchcolor
      : swatch.texture

  const hasCustomUvTransform =
    origMap &&
    (origMap.repeat.x !== 1 ||
      origMap.repeat.y !== 1 ||
      origMap.offset.x !== 0 ||
      origMap.offset.y !== 0 ||
      origMap.rotation !== 0)

  if (rawTexUrl) {
    const applyLoadedMap = (loadedTex) => {
      if (hasCustomUvTransform) {
        const uvClone = loadedTex.clone()
        uvClone.repeat.copy(origMap.repeat)
        uvClone.offset.copy(origMap.offset)
        uvClone.rotation = origMap.rotation
        uvClone.center.copy(origMap.center)
        uvClone.needsUpdate = true
        material.map = uvClone
      } else {
        material.map = loadedTex
      }
      material.needsUpdate = true
      if (onTextureReady) onTextureReady()
    }

    const tex = loadCachedTexture(rawTexUrl, applyLoadedMap)
    if (tex && !hasCustomUvTransform) {
      material.map = tex
    } else if (tex && hasCustomUvTransform) {
      const uvClone = tex.clone()
      uvClone.repeat.copy(origMap.repeat)
      uvClone.offset.copy(origMap.offset)
      uvClone.rotation = origMap.rotation
      uvClone.center.copy(origMap.center)
      material.map = uvClone
    }
  }

  if (materialProperties) {
    applyThreeMaterialProperties(material, materialProperties)
  }
  material.needsUpdate = true
}

// ── Reflections for metal finishes ──
// A fully metallic material shows only what it reflects. The planner scene has no environment, so aluminium and
// steel finishes (material_properties.metallic = 1) rendered almost black whatever their color. Metallic
// materials get a neutral studio reflection instead (three.js RoomEnvironment, built locally, no download).
// One per renderer, because the texture lives on that renderer's GPU context.
const metalEnvByRenderer = new WeakMap()
// Reflection strength for metal finishes. Tuned so powder-coated aluminium (metallic 1, roughness 1 in the PIM)
// matches the brightness of the triconville.com configurator, e.g. Bronze Aluminium F24 as a satin dark taupe.
const METAL_ENV_INTENSITY = 2.5

export function getMetalEnvMap(gl) {
  if (!gl) return null
  let env = metalEnvByRenderer.get(gl)
  if (!env) {
    const pmrem = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    env = pmrem.fromScene(room, 0.04).texture
    room.dispose?.()
    pmrem.dispose()
    metalEnvByRenderer.set(gl, env)
  }
  return env
}

// Gives every metallic material under `root` the renderer's reflection map. Non-metal materials are left alone.
// Sheen is switched off on them: many GLBs (Timo Alu, Dune, Alpine) have a strong cream sheen on the frame, which
// the reflection map lights up until every aluminium finish looks cream instead of its swatch color.
export function applyMetalReflections(root, gl) {
  const env = getMetalEnvMap(gl)
  if (!root || !env) return
  root.traverse((obj) => {
    if (!obj.isMesh) return
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const m of mats) {
      if (m && m.metalness > 0.01 && m.sheen > 0) m.sheen = 0 // three.js rebuilds the shader by itself
      if (m && m.metalness > 0.01 && (m.envMap !== env || m.envMapIntensity !== METAL_ENV_INTENSITY)) {
        m.envMap = env
        m.envMapIntensity = METAL_ENV_INTENSITY
        m.needsUpdate = true
      }
    }
  })
}

// ── Solid parts exported as glass ──
// Some GLBs mark bolts, rubber feet and paint as see-through glass (KHR_materials_transmission). One such
// material on screen makes three.js draw the whole scene an extra time, with its own set of shaders. Those parts
// are solid, so the effect is switched off; any other material, such as real glass, keeps it.
const SOLID_PART = /bolt|shoe|coat/i

export function makeSolidPartsOpaque(root) {
  root?.traverse((obj) => {
    if (!obj.isMesh) return
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const m of mats) {
      if (m?.transmission > 0 && SOLID_PART.test(m.name)) m.transmission = 0
    }
  })
}

// ── Black stone tops ──
// C5 Saint Matt Black and C1 Marquina Marble are so dark that, with nothing to reflect, they show as a flat black
// shape. A faint grey sheen and brighter veins stand in for the reflection. A real reflection map looked similar
// but added shaders, about 1 s more loading on a full showroom floor; these are plain values, so they add none.
const BLACK_STONE = /(stone|ceramic).*black/i
const BLACK_STONE_SHEEN = 0.028
const BLACK_STONE_VEINS = 2.5

function liftBlackStone(mat) {
  mat.color?.setScalar(BLACK_STONE_VEINS)
  mat.emissive?.setScalar(BLACK_STONE_SHEEN)
}

// API flags arrive as booleans, numbers or strings ("false", "0", "yes").
const toBool = (v) =>
  typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : ['true', '1', 'yes', 'y'].includes(String(v ?? '').trim().toLowerCase())

const configuredMaterialCache = new Map()

/**
 * Returns a cached clone of `origMat` configured with either ApplyColor (isTexture=false)
 * or ApplyTexture (isTexture=true) and optional `material_properties`.
 */
export function getConfiguredMaterial(
  cacheScope,
  origMat,
  { swatch, isTexture, materialProperties, onTextureReady }
) {
  if (!origMat) return origMat

  const swatchKey = swatch
    ? `${swatch.code || ''}::${swatch.hsl || ''}::${swatch.texture || ''}::${swatch.swatchcolor || ''}`
    : 'default'
  const propKey = materialProperties ? JSON.stringify(materialProperties) : ''
  const key = `${cacheScope}::${origMat.uuid}::${isTexture ? 'tex' : 'col'}::${swatchKey}::${propKey}`

  if (configuredMaterialCache.has(key)) {
    const cachedMat = configuredMaterialCache.get(key)
    // If texture is still loading on a cache hit, subscribe to onTextureReady so the canvas redraws
    if (isTexture && onTextureReady && swatch) {
      const rawTexUrl = isImageUrl(swatch.texture)
        ? swatch.texture
        : isImageUrl(swatch.swatchcolor)
          ? swatch.swatchcolor
          : swatch.texture
      const url = convertSwatchTextureUrl(rawTexUrl)
      const texEntry = url ? textureCache.get(url) : null
      if (texEntry && !texEntry.loaded) {
        texEntry.listeners.add(() => {
          cachedMat.needsUpdate = true
          onTextureReady()
        })
      }
    }
    return cachedMat
  }

  const mat = origMat.clone()

  if (isTexture) {
    ApplyTexture(mat, swatch, materialProperties, {
      origMap: origMat.map || null,
      onTextureReady,
    })
    if (BLACK_STONE.test(swatch?.name || '')) liftBlackStone(mat)
  } else if (swatch) {
    ApplyColor(mat, swatch, materialProperties)
  }

  mat.needsUpdate = true
  configuredMaterialCache.set(key, mat)
  return mat
}

/**
 * Resolves all active variant swatch options (using selected swatches with fallback
 * to each option's default swatch[0], mirroring useSwatchStore.initializeSwatches)
 * and applies ApplyTexture / ApplyColor onto every matching glTF material index in `scene`.
 */
export function applySwatchesToScene(
  scene,
  materialIndexMap,
  variants,
  itemSwatches,
  { cacheScope = '', onTextureReady } = {}
) {
  if (!scene || !materialIndexMap) return

  const overridesByIdx = new Map()

  if (variants && typeof variants === 'object') {
    Object.keys(variants).forEach((optKey) => {
      const option = variants[optKey]
      if (!option || !Array.isArray(option.swatches) || option.swatches.length === 0) {
        return
      }
      const texIdx = Number(option.texture_idx)
      if (!Number.isInteger(texIdx) || texIdx < 0) return

      const chosenSwatch = itemSwatches?.[optKey] || option.swatches[0]
      if (!chosenSwatch) return

      overridesByIdx.set(texIdx, {
        swatch: chosenSwatch,
        isTexture: toBool(option.isTexture ?? option.is_texture),
        materialProperties: option.material_properties,
        onTextureReady,
      })
    })
  }

  scene.traverse((obj) => {
    if (!obj.isMesh) return
    const orig = obj.userData.__origMaterial
    if (!orig) return

    const mapOne = (origMat) => {
      const idx = materialIndexMap.get(origMat)
      if (idx !== undefined && overridesByIdx.has(idx)) {
        return getConfiguredMaterial(cacheScope, origMat, overridesByIdx.get(idx))
      }
      return origMat
    }

    if (Array.isArray(orig)) {
      obj.material = orig.map(mapOne)
    } else {
      obj.material = mapOne(orig)
    }
  })
}

/**
 * Returns the effective swatch map for a placed item: defaults from `product.variants`
 * merged with any explicit overrides in `item.swatches`.
 */
export function getResolvedSwatchesForItem(item, product) {
  const defaults = getDefaultSwatchesForProduct(product)
  const explicit = item?.swatches && typeof item.swatches === 'object' ? item.swatches : null

  if (!defaults && !explicit) return null
  return {
    ...(defaults || {}),
    ...(explicit || {}),
  }
}

/**
 * Builds a concise human-readable finish summary for an item's selected or default swatches.
 */
export function getItemFinishSummary(item, product) {
  const swatches = getResolvedSwatchesForItem(item, product)
  if (swatches && typeof swatches === 'object') {
    const parts = []
    const keys = product?.variants
      ? Object.keys(product.variants).filter((k) => k !== 'optionHide')
      : Object.keys(swatches).filter((k) => k !== 'optionHide')
    for (const key of keys) {
      const sw = swatches[key]
      if (sw) {
        parts.push(sw.code ? `${sw.code} (${sw.name})` : sw.name)
      }
    }
    if (parts.length > 0) {
      return parts.join(' · ')
    }
  }
  if (item?.color) return item.color.toUpperCase()
  if (product?.defaultColor) return product.defaultColor.toUpperCase()
  return 'Default Finish'
}

/**
 * Returns default swatch selections for all configurable options in a product's API variants.
 */
export function getDefaultSwatchesForProduct(product) {
  const variants = product?.variants
  if (!variants || typeof variants !== 'object') return null
  const result = {}
  let hasAny = false

  Object.keys(variants).forEach((key) => {
    if (key === 'optionHide') return
    const opt = variants[key]
    if (opt?.swatches?.length > 0) {
      result[key] = opt.swatches[0]
      hasAny = true
    }
  })

  return hasAny ? result : null
}
