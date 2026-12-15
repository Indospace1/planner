import {
  getItemFinishSummary,
  getResolvedSwatchesForItem,
  getSwatchDisplay,
} from './materialUtils.js'
import { publicPriceOf } from '../services/productApi.js'

let nextIdCounter = 1

export function uid(prefix = 'item') {
  nextIdCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${nextIdCounter}`
}

/**
 * Computes polygon area in square meters using the Shoelace formula.
 */
export function computePolygonArea(points) {
  if (!points || points.length < 3) return 0
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, z1] = points[i]
    const [x2, z2] = points[(i + 1) % points.length]
    sum += x1 * z2 - x2 * z1
  }
  return Math.abs(sum) / 2
}

/**
 * Ray-casting check for whether a 2D point (x, z) lies inside a polygon.
 */
export function isPointInPolygon(x, z, points) {
  if (!Array.isArray(points) || points.length < 3) return false
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i]
    const [xj, zj] = points[j]
    const intersect =
      zi > z !== zj > z &&
      x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/**
 * Returns the highest sub-floor/deck elevation (in meters) at world coordinate (x, z),
 * or 0 if the point is on the main space floor.
 */
export function getSurfaceElevationAt(x, z, subFloors = []) {
  if (!Array.isArray(subFloors) || subFloors.length === 0) return 0
  let maxElevation = 0
  for (const sf of subFloors) {
    if (isPointInPolygon(x, z, sf?.points)) {
      const elev = Number(sf?.elevation)
      if (Number.isFinite(elev) && elev > maxElevation) {
        maxElevation = elev
      }
    }
  }
  return Number(maxElevation.toFixed(3))
}

/**
 * Computes the complete Project Fulfillment / Wishlist BOQ across all spaces & sub-spaces,
 * accounting for space unit multipliers (e.g. VIP Room x 20) and live API swatches.
 */
export function computeProjectFulfillment(project, productsOrMap) {
  if (!project) {
    return { rows: [], spaceGroups: [], totalUnits: 0, totalValue: 0, spaceCount: 0 }
  }

  const productMap = Array.isArray(productsOrMap)
    ? Object.fromEntries(productsOrMap.map((p) => [p.id, p]))
    : productsOrMap || {}

  const grouped = new Map()
  const spaceGroups = []
  let spaceCount = 0

  const processLeafSpace = (leaf, parentLabel) => {
    spaceCount += 1
    const multiplier = leaf.multiplier || 1
    const label = parentLabel ? `${parentLabel} › ${leaf.name}` : leaf.name

    const localCounts = new Map()
    for (const item of leaf.items || []) {
      const product = productMap[item.productId]
      const resolvedSwatches = getResolvedSwatchesForItem(item, product)
      const finishLabel = getItemFinishSummary(item, product)
      const key = `${item.productId}::${finishLabel}`
      if (!localCounts.has(key)) {
        const primarySwatch =
          resolvedSwatches?.option2 ||
          resolvedSwatches?.option1 ||
          (resolvedSwatches ? Object.values(resolvedSwatches)[0] : null) ||
          null
        const preview = primarySwatch
          ? getSwatchDisplay(primarySwatch)
          : { imageUrl: null, color: item.color || product?.defaultColor || '#C8B8A2' }

        localCounts.set(key, {
          count: 0,
          productId: item.productId,
          finishLabel,
          color: preview.color,
          swatchImage: preview.imageUrl,
          swatches: resolvedSwatches || null,
        })
      }
      localCounts.get(key).count += 1
    }

    const spaceItems = []
    let spaceUnits = 0
    let spaceSubtotal = 0

    for (const [key, info] of localCounts.entries()) {
      const product = productMap[info.productId]
      if (!product) continue
      const unitPrice = product.unitPrice ?? 0
      const totalQty = info.count * multiplier
      const itemSubtotal = totalQty * unitPrice

      spaceUnits += totalQty
      spaceSubtotal += itemSubtotal

      // Client price (public_archi) for the client BOQ; null when the API has none.
      const publicUnitPrice = product.publicUnitPrice ?? publicPriceOf(product.priceDetail)

      spaceItems.push({
        key: `${leaf.id}::${key}`,
        productId: info.productId,
        productName: product.name,
        sku: product.sku || product.id,
        category: product.category || 'Catalog 3D',
        glbUrl: product.glbUrl,
        featuredImage: product.featuredImage || '',
        color: info.color,
        swatchImage: info.swatchImage,
        finishLabel: info.finishLabel,
        swatches: info.swatches,
        perSpaceQty: info.count,
        multiplier,
        totalQuantity: totalQty,
        unitPrice,
        subtotal: itemSubtotal,
        publicUnitPrice,
      })

      if (!grouped.has(key)) {
        grouped.set(key, {
          key,
          productId: info.productId,
          productName: product.name,
          sku: product.sku || product.id,
          category: product.category || 'Catalog 3D',
          glbUrl: product.glbUrl,
          featuredImage: product.featuredImage || '',
          color: info.color,
          swatchImage: info.swatchImage,
          finishLabel: info.finishLabel,
          swatches: info.swatches,
          unitPrice,
          totalQuantity: 0,
          subtotal: 0,
          breakdown: [],
        })
      }

      const entry = grouped.get(key)
      entry.totalQuantity += totalQty
      entry.subtotal = entry.totalQuantity * unitPrice
      entry.breakdown.push({
        spaceId: leaf.id,
        spaceLabel: label,
        perSpaceQty: info.count,
        multiplier,
        totalQty,
      })
    }

    spaceItems.sort((a, b) => b.subtotal - a.subtotal)

    spaceGroups.push({
      spaceId: leaf.id,
      spaceName: leaf.name,
      parentName: parentLabel || null,
      spaceLabel: label,
      width: leaf.width,
      depth: leaf.depth,
      multiplier,
      totalUnits: spaceUnits,
      subtotal: spaceSubtotal,
      items: spaceItems,
    })
  }

  for (const space of project.spaces) {
    if (space.hasSubSpaces) {
      for (const sub of space.subSpaces) {
        processLeafSpace(sub, space.name)
      }
    } else {
      processLeafSpace(space, null)
    }
  }

  const rows = Array.from(grouped.values()).sort((a, b) => b.subtotal - a.subtotal)
  const totalUnits = rows.reduce((sum, r) => sum + r.totalQuantity, 0)
  const totalValue = rows.reduce((sum, r) => sum + r.subtotal, 0)

  return { rows, spaceGroups, totalUnits, totalValue, spaceCount }
}

/**
 * Serializes the current planner state (projects, spaces, floor polygons,
 * item coordinates, and resolved swatches) into an independent JSON file payload.
 */
export function buildPlannerFilePayload({
  projects = [],
  selectedProjectId = null,
  selectedSpaceId = null,
  productsMap = {},
  floorMaterials = null,
}) {
  const serializeItem = (item) => {
    const product = productsMap[item.productId]
    const resolvedSwatches = getResolvedSwatchesForItem(item, product)
    return {
      instanceId: item.instanceId || uid('furn'),
      productId: item.productId,
      x: Number(item.x) || 0,
      y: Number(item.y) || 0,
      z: Number(item.z) || 0,
      ...(Number(item.lift) > 0 ? { lift: Number(item.lift) } : {}),
      rotation: Number(item.rotation) || 0,
      color: item.color || product?.defaultColor || '#C8B8A2',
      swatches: resolvedSwatches ? { ...resolvedSwatches } : null,
    }
  }

  const serializeSpace = (space) => {
    if (space.hasSubSpaces) {
      return {
        ...space,
        subSpaces: (space.subSpaces || []).map(serializeSpace),
      }
    }
    return {
      ...space,
      items: (space.items || []).map(serializeItem),
    }
  }

  return {
    format: 'tricov-space-planner',
    version: '1.0',
    savedAt: new Date().toISOString(),
    selectedProjectId,
    selectedSpaceId,
    ...(Array.isArray(floorMaterials) ? { floorMaterials } : {}),
    projects: projects.map((proj) => ({
      ...proj,
      spaces: (proj.spaces || []).map(serializeSpace),
    })),
  }
}

/**
 * Parses and validates an independent planner JSON file (including mockData.json format
 * or single-project exports), normalizing projects, spaces, items, and attached swatches.
 */
export function parsePlannerFilePayload(rawJson) {
  if (!rawJson || typeof rawJson !== 'object') {
    throw new Error('Invalid planner file: expected a JSON object.')
  }

  let rawProjects = null
  if (Array.isArray(rawJson.projects)) {
    rawProjects = rawJson.projects
  } else if (Array.isArray(rawJson.spaces)) {
    rawProjects = [rawJson]
  }

  if (!rawProjects || rawProjects.length === 0) {
    throw new Error(
      'Invalid planner file: no projects found. Expected a "projects" array.'
    )
  }

  const normalizeItem = (item, idx, spaceId) => {
    if (!item || !item.productId) return null
    return {
      instanceId: item.instanceId || `${spaceId}-item-${idx + 1}`,
      productId: String(item.productId),
      x: Number.isFinite(Number(item.x)) ? Number(item.x) : 0,
      y: Number.isFinite(Number(item.y)) ? Number(item.y) : 0,
      z: Number.isFinite(Number(item.z)) ? Number(item.z) : 0,
      ...(Number(item.lift) > 0 ? { lift: Number(item.lift) } : {}),
      rotation: Number.isFinite(Number(item.rotation))
        ? Number(item.rotation)
        : 0,
      color: item.color || '#C8B8A2',
      swatches:
        item.swatches && typeof item.swatches === 'object'
          ? item.swatches
          : null,
    }
  }

  const normalizeSpace = (space, idx) => {
    const id = space?.id || uid(`space-${idx}`)
    if (space?.hasSubSpaces) {
      return {
        ...space,
        id,
        name: space.name || `Space Group ${idx + 1}`,
        hasSubSpaces: true,
        subSpaces: (space.subSpaces || []).map((sub, subIdx) =>
          normalizeSpace({ ...sub, hasSubSpaces: false }, subIdx)
        ),
      }
    }
    return {
      ...space,
      id,
      name: space?.name || `Space ${idx + 1}`,
      hasSubSpaces: false,
      width: Number(space?.width) > 0 ? Number(space.width) : 12,
      depth: Number(space?.depth) > 0 ? Number(space.depth) : 10,
      multiplier: Math.max(1, parseInt(space?.multiplier, 10) || 1),
      floorMaterial: space?.floorMaterial || 'pearl',
      wallMaterial: space?.wallMaterial || null,
      floorPolygon: Array.isArray(space?.floorPolygon)
        ? space.floorPolygon
        : null,
      subFloors: Array.isArray(space?.subFloors) ? space.subFloors : [],
      walls: Array.isArray(space?.walls) ? space.walls : [],
      items: (space?.items || [])
        .map((it, itemIdx) => normalizeItem(it, itemIdx, id))
        .filter(Boolean),
      subSpaces: [],
    }
  }

  const projects = rawProjects.map((proj, idx) => ({
    ...proj,
    id: proj?.id || uid(`proj-${idx}`),
    name: proj?.name || `Imported Project ${idx + 1}`,
    client: proj?.client || '',
    location: proj?.location || '',
    status: proj?.status || 'In Design',
    spaces: (proj?.spaces || []).map(normalizeSpace),
  }))

  return {
    projects,
    selectedProjectId: rawJson.selectedProjectId || projects[0]?.id || null,
    selectedSpaceId: rawJson.selectedSpaceId || null,
  }
}

// Throw pillows can be raised off the floor (item.lift, meters above the surface) to sit on sofas.
export const isPillowProduct = (product) =>
  Boolean(product) && (/pillow/i.test(product.name || '') || /^PIL-/i.test(product.sku || product.id || ''))
