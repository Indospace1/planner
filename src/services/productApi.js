import { convertSwatchUrl } from '../utils/materialUtils.js'
import { API_BASE_URL, getAuthHeaders } from './authService.js'

export const CATEGORY_GROUPS_URL = `${API_BASE_URL}/api/v1/categories/`
export const PRODUCTS_3D_URL = `${API_BASE_URL}/api/v-space/categories/`
export const PRODUCTS_3D_CONFIGURATOR_URL = `${API_BASE_URL}/api/v-space/products_3d_configurator/`

const categoryProductsCache = new Map()
const productBySkuCache = new Map()
const productBySkuInflight = new Map()
let cachedCategoryData = null

/**
 * Clears all in-memory API caches (call on sign-out or token change so
 * authenticated pricing & currency refresh cleanly).
 */
export function clearProductApiCache() {
  cachedCategoryData = null
  categoryProductsCache.clear()
  productBySkuCache.clear()
  productBySkuInflight.clear()
}

function transformOption(option) {
  if (!option || !Array.isArray(option.swatches)) {
    return undefined
  }

  return {
    ...option,
    swatches: option.swatches.map((swatch) => ({
      ...swatch,
      swatchcolor: swatch.swatchcolor
        ? convertSwatchUrl(swatch.swatchcolor)
        : '',
      texture: swatch.texture ? convertSwatchUrl(swatch.texture) : '',
    })),
  }
}

// Client price: `public_archi` in the same `price_to_currency` entry. Null when missing.
export function publicPriceOf(priceDetail) {
  const raw = priceDetail?.public_archi
  const n = raw !== null && raw !== undefined && raw !== '' ? Number(raw) : NaN
  return Number.isFinite(n) ? n : null
}

/**
 * Extracts authenticated designer/architect pricing from `price_to_currency`.
 * Uses `designer_archi_no_moq_vat_before` as the unit price, and `public_archi` as the client price.
 */
export function extractPriceInfo(priceToCurrency) {
  if (!priceToCurrency) return null
  const entry = Array.isArray(priceToCurrency)
    ? priceToCurrency[0]
    : priceToCurrency

  if (!entry || typeof entry !== 'object') return null

  const rawPrice = entry.designer_archi_no_moq_vat_before
  const numericPrice =
    rawPrice !== null && rawPrice !== undefined && rawPrice !== ''
      ? Number(rawPrice)
      : NaN

  if (!Number.isFinite(numericPrice)) return null

  return {
    unitPrice: numericPrice,
    publicUnitPrice: publicPriceOf(entry),
    currencyCode: entry.cur_code || '',
    currencySymbol: entry.cur_symbol || '',
    priceDetail: entry,
  }
}

/**
 * Fetches parent category groups and flattened child categories from
 * GET https://gopro.indospacegroup.com/api/v1/categories/
 */
export async function fetchCategoryGroups() {
  if (cachedCategoryData) return cachedCategoryData

  const res = await fetch(CATEGORY_GROUPS_URL, {
    method: 'GET',
    headers: {
      ...getAuthHeaders(),
    },
  })
  if (!res.ok) {
    throw new Error(`Category API error (${res.status}): ${await res.text()}`)
  }

  const json = await res.json()
  const rawGroups = Array.isArray(json?.data)
    ? json.data
    : Array.isArray(json)
      ? json
      : []

  const groups = []
  const categories = []

  rawGroups.forEach((group) => {
    const groupSlug = group.slug || ''
    const groupAlias = group.alias || group.name || ''
    const children = Array.isArray(group.children)
      ? group.children
      : Array.isArray(group.categories)
        ? group.categories
        : []

    groups.push({
      id: group.id,
      name: group.name || groupAlias,
      alias: groupAlias,
      slug: groupSlug,
      banner: group.banner || '',
    })

    children.forEach((icat) => {
      const image384 =
        icat.image_384 ||
        (icat.image_512 ? icat.image_512.replace('/512/', '/384/') : '') ||
        icat.image ||
        ''

      categories.push({
        id: icat.id,
        name: icat.name || icat.alias,
        alias: icat.alias || icat.name,
        slug: icat.slug || '',
        groupId: group.id,
        groupName: groupAlias,
        groupSlug,
        image: image384,
      })
    })
  })

  cachedCategoryData = { groups, categories }
  return cachedCategoryData
}

/**
 * Fetches 3D planner-ready products for a given category slug with pagination:
 * GET https://gopro.indospacegroup.com/api/v-space/categories/<slug>/?limit=10&pagination=1[&search=]
 * No slug lists the whole Triconville 3D catalog; search filters by name or SKU on the server.
 */
export async function fetchProductsByCategory(
  categorySlug,
  { page = 1, limit = 10, search = '' } = {}
) {
  const safeSlug = String(categorySlug || '').trim()
  const q = String(search || '').trim()
  const cacheKey = `${safeSlug}::${page}::${limit}::${q}`
  if (categoryProductsCache.has(cacheKey)) {
    return categoryProductsCache.get(cacheKey)
  }

  const base = safeSlug
    ? `${PRODUCTS_3D_URL}${encodeURIComponent(safeSlug)}/`
    : PRODUCTS_3D_URL
  const url = `${base}?limit=${encodeURIComponent(limit)}&pagination=${encodeURIComponent(page)}${q ? `&search=${encodeURIComponent(q)}` : ''}`

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      ...getAuthHeaders(),
    },
  })
  if (!res.ok) {
    throw new Error(`Products 3D API error (${res.status}): ${await res.text()}`)
  }

  const json = await res.json()
  const payload = json?.data || {}
  const results = Array.isArray(payload.results) ? payload.results : []

  const items = results.map((item) => {
    const priceInfo = extractPriceInfo(item.price_to_currency)
    return {
      id: item.sku,
      apiId: item.id,
      sku: item.sku,
      name: item.name,
      glbUrl: item.file_3d_glb || '',
      featuredImage: item.featured_image_384 || item.featured_image || '',
      categorySlug: safeSlug,
      plannerData: item.planner_data || null,
      configuratorData: item.configurator_data || null,
      unitPrice: priceInfo ? priceInfo.unitPrice : null,
      publicUnitPrice: priceInfo ? priceInfo.publicUnitPrice : null,
      currencyCode: priceInfo?.currencyCode || '',
      currencySymbol: priceInfo?.currencySymbol || '',
      priceDetail: priceInfo?.priceDetail || null,
      hasAuthPrice: Boolean(priceInfo),
    }
  })

  const response = {
    items,
    pageNow: payload.page_now || page,
    maxPage: payload.max_page || 1,
    minPage: payload.min_page || 1,
    recordCount: payload.record_count ?? items.length,
    alias: payload.alias || '',
    slug: payload.slug || safeSlug,
  }

  categoryProductsCache.set(cacheKey, response)
  return response
}

/**
 * Searches the whole catalog. The API has no global search (no slug returns the category tree),
 * so this queries every top-level group in parallel and merges the results, de-duplicated by SKU.
 * Each item gets `categorySlug` set to the group it came from.
 */
export async function searchProductsAllGroups(
  groupSlugs,
  { page = 1, limit = 10, search = '' } = {}
) {
  const results = await Promise.allSettled(
    groupSlugs.map((slug) => fetchProductsByCategory(slug, { page, limit, search }))
  )
  const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value)
  if (!ok.length) {
    throw results.find((r) => r.status === 'rejected')?.reason || new Error('Search failed')
  }

  const seen = new Set()
  const items = []
  let maxPage = 1
  let recordCount = 0
  ok.forEach((res) => {
    recordCount += res.recordCount || 0
    maxPage = Math.max(maxPage, res.maxPage || 1)
    // A group past its last page can echo earlier results; skip it.
    if (page > (res.maxPage || 1)) return
    res.items.forEach((item) => {
      if (seen.has(item.sku)) return
      seen.add(item.sku)
      items.push(item)
    })
  })

  return { items, pageNow: page, maxPage, minPage: 1, recordCount }
}

/**
 * Fetches full 3D configurator product details & authenticated pricing by SKU:
 * GET https://gopro.indospacegroup.com/api/v-space/products_3d_configurator/<sku>/
 */
export async function fetchProductBySku(sku, fallbackMeta = null) {
  if (!sku) return null

  if (productBySkuCache.has(sku)) {
    return productBySkuCache.get(sku)
  }

  if (productBySkuInflight.has(sku)) {
    return productBySkuInflight.get(sku)
  }

  const promise = (async () => {
    try {
      const url = `${PRODUCTS_3D_CONFIGURATOR_URL}${encodeURIComponent(sku)}/`

      const res = await fetch(url, {
        method: 'GET',
        headers: {
          ...getAuthHeaders(),
        },
      })
      if (!res.ok) {
        throw new Error(`Configurator API error: ${res.status}`)
      }

      const json = await res.json()
      const rawData = json?.data
      const item = Array.isArray(rawData)
        ? rawData[0]
        : rawData && typeof rawData === 'object'
          ? rawData
          : null

      if (!item) {
        return null
      }

      const cfg = item.configurator_data || {}
      const rawVariants = cfg.variants || {}
      const transformedVariants = {}
      Object.keys(rawVariants).forEach((key) => {
        const transformed = transformOption(rawVariants[key])
        if (transformed) {
          transformedVariants[key] = transformed
        }
      })

      const option1 = transformedVariants.option1
      const hasVariants = Object.keys(transformedVariants).length > 0
      const priceInfo = extractPriceInfo(item.price_to_currency)

      const resolvedUnitPrice = priceInfo
        ? priceInfo.unitPrice
        : fallbackMeta?.unitPrice ?? 0

      const product = {
        id: item.sku,
        apiId: item.id,
        sku: item.sku,
        name: item.name || fallbackMeta?.name || item.sku,
        glbUrl: item.file_3d_glb || fallbackMeta?.glbUrl || '',
        url: item.file_3d_glb || fallbackMeta?.glbUrl || '',
        featuredImage:
          item.featured_image_384 ||
          item.featured_image ||
          fallbackMeta?.featuredImage ||
          '',
        category: fallbackMeta?.category || 'Catalog 3D',
        dimensions: fallbackMeta?.dimensions || {
          width: 1.2,
          depth: 0.9,
          height: 0.85,
        },
        defaultColor:
          option1?.swatches?.[0]?.hsl ||
          fallbackMeta?.defaultColor ||
          '#C8B8A2',
        unitPrice: resolvedUnitPrice,
        publicUnitPrice: priceInfo
          ? priceInfo.publicUnitPrice
          : publicPriceOf(fallbackMeta?.priceDetail) ?? fallbackMeta?.publicUnitPrice ?? null,
        currencyCode: priceInfo?.currencyCode || fallbackMeta?.currencyCode || '',
        currencySymbol:
          priceInfo?.currencySymbol || fallbackMeta?.currencySymbol || '',
        priceDetail: priceInfo?.priceDetail || fallbackMeta?.priceDetail || null,
        hasAuthPrice: Boolean(priceInfo || fallbackMeta?.hasAuthPrice),
        description:
          fallbackMeta?.description ||
          `${item.name} (${item.sku}) real-time 3D GLB architectural asset.`,
        variants: hasVariants ? transformedVariants : null,
        shadows: cfg.shadows || { intensity: 1, softness: 1 },
        isConfiguratorLoaded: true,
      }

      productBySkuCache.set(sku, product)
      return product
    } finally {
      productBySkuInflight.delete(sku)
    }
  })()

  productBySkuInflight.set(sku, promise)
  return promise
}
