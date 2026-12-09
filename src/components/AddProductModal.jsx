import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Box,
  Check,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { endTask, startTask } from '../services/modelLoader'
import {
  fetchCategoryGroups,
  fetchProductBySku,
  fetchProductsByCategory,
} from '../services/productApi'
import { formatCurrency } from '../services/authService'

const DEFAULT_CATEGORY_SLUG = 'furniture-cg42'
const DEFAULT_CATEGORY_NAME = 'Furniture'
const PAGE_LIMIT = 10

export default function AddProductModal({
  isOpen,
  activeSpaceName,
  currency,
  onAddProduct,
  onClose,
}) {
  const [groups, setGroups] = useState([])
  const [categories, setCategories] = useState([])
  const [loadingCategories, setLoadingCategories] = useState(false)
  const [categoryError, setCategoryError] = useState(null)

  const [selectedCategorySlug, setSelectedCategorySlug] = useState(
    DEFAULT_CATEGORY_SLUG
  )
  const [selectedCategoryName, setSelectedCategoryName] = useState(
    DEFAULT_CATEGORY_NAME
  )

  const [categoryProducts, setCategoryProducts] = useState([])
  const [pageNow, setPageNow] = useState(0)
  const [maxPage, setMaxPage] = useState(1)
  const [recordCount, setRecordCount] = useState(0)
  const [loadingProducts, setLoadingProducts] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [productsError, setProductsError] = useState(null)

  const [search, setSearch] = useState('')
  const [quantities, setQuantities] = useState({})
  const [addingSku, setAddingSku] = useState(null)
  const [recentlyAddedSku, setRecentlyAddedSku] = useState(null)
  const [addError, setAddError] = useState(null)

  const scrollContainerRef = useRef(null)
  const loadMoreSentinelRef = useRef(null)
  const requestIdRef = useRef(0)
  const loadingMoreRef = useRef(false)

  const loadCategories = async () => {
    setLoadingCategories(true)
    setCategoryError(null)
    try {
      const { groups: grpList, categories: catList } = await fetchCategoryGroups()
      setGroups(grpList)
      setCategories(catList)
    } catch (err) {
      console.error(err)
      console.error(err)
      setCategoryError("Categories couldn't load. Check your connection, then try again.")
    } finally {
      setLoadingCategories(false)
    }
  }

  const loadCategoryProducts = useCallback(
    async (slug, name, page = 1, { append = false } = {}) => {
      const reqId = ++requestIdRef.current

      if (!append) {
        setSelectedCategorySlug(slug)
        setSelectedCategoryName(name)
        setSearch('')
        setAddError(null)
        setProductsError(null)
        setCategoryProducts([])
        setPageNow(0)
        setMaxPage(1)
        setRecordCount(0)
        setLoadingProducts(true)
        loadingMoreRef.current = false
        setLoadingMore(false)
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0
        }
      } else {
        if (loadingMoreRef.current) return
        loadingMoreRef.current = true
        setLoadingMore(true)
      }

      try {
        const res = await fetchProductsByCategory(slug, {
          page,
          limit: PAGE_LIMIT,
        })
        if (reqId !== requestIdRef.current) return

        setCategoryProducts((prev) => {
          if (!append) return res.items
          const seen = new Set(prev.map((p) => p.sku))
          const uniqueNew = res.items.filter((p) => !seen.has(p.sku))
          return [...prev, ...uniqueNew]
        })
        setPageNow(res.pageNow)
        setMaxPage(res.maxPage)
        setRecordCount(res.recordCount)
      } catch (err) {
        if (reqId !== requestIdRef.current) return
        console.error(err)
        if (!append) {
          console.error(err)
          setProductsError("Products couldn't load. Check your connection, then try again.")
          setCategoryProducts([])
          setPageNow(0)
          setMaxPage(1)
          setRecordCount(0)
        }
      } finally {
        if (reqId === requestIdRef.current) {
          setLoadingProducts(false)
          loadingMoreRef.current = false
          setLoadingMore(false)
        }
      }
    },
    []
  )

  useEffect(() => {
    if (!isOpen) return
    if (categories.length === 0 && !loadingCategories) {
      loadCategories()
    }
    if (categoryProducts.length === 0 && !loadingProducts && !productsError) {
      loadCategoryProducts(selectedCategorySlug, selectedCategoryName, 1, {
        append: false,
      })
    }
  }, [isOpen])

  const hasMore = pageNow > 0 && pageNow < maxPage

  // Infinite scroll observer (loads next 10 items as user scrolls down)
  useEffect(() => {
    if (!isOpen || !hasMore || loadingProducts || loadingMore) return
    const root = scrollContainerRef.current
    const sentinel = loadMoreSentinelRef.current
    if (!root || !sentinel) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loadingMoreRef.current) {
          loadCategoryProducts(
            selectedCategorySlug,
            selectedCategoryName,
            pageNow + 1,
            { append: true }
          )
        }
      },
      {
        root,
        rootMargin: '180px',
        threshold: 0,
      }
    )

    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [
    isOpen,
    hasMore,
    loadingProducts,
    loadingMore,
    pageNow,
    selectedCategorySlug,
    selectedCategoryName,
    loadCategoryProducts,
  ])

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return categoryProducts
    return categoryProducts.filter(
      (p) =>
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q))
    )
  }, [categoryProducts, search])

  if (!isOpen) return null

  const getQty = (sku) => quantities[sku] || 1

  const handleAdd = async (prod) => {
    const qty = getQty(prod.sku)
    const taskKey = `details:${prod.sku}`
    setAddingSku(prod.sku)
    setAddError(null)
    startTask(taskKey, prod.name || prod.sku, 'Getting product details…', 5)
    try {
      const fullProduct = await fetchProductBySku(prod.sku, {
        ...prod,
        category: selectedCategoryName,
      })

      const productToInsert = fullProduct || {
        ...prod,
        category: selectedCategoryName,
        dimensions: { width: 1.2, depth: 0.9, height: 0.85 },
        defaultColor: '#C8B8A2',
        unitPrice: prod.unitPrice ?? 0,
        currencyCode: prod.currencyCode || currency?.cur_code || '',
        currencySymbol: prod.currencySymbol || currency?.cur_symbol || '',
        variants: null,
        shadows: { intensity: 1, softness: 1 },
      }

      if (!productToInsert.glbUrl) {
        const e = new Error(`${productToInsert.name || prod.sku} has no 3D model yet, so it can't be placed.`)
        e.userFacing = true
        throw e
      }

      onAddProduct(productToInsert, qty)
      setRecentlyAddedSku(prod.sku)
      setTimeout(() => {
        setRecentlyAddedSku((prev) => (prev === prod.sku ? null : prev))
      }, 1000)
    } catch (err) {
      console.error(err)
      setAddError(err.userFacing ? err.message : "This product couldn't be added. Check your connection and try again.")
    } finally {
      endTask(taskKey)
      setAddingSku(null)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="flex max-h-[90vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-6 py-3.5">
          <div>
            <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
              Triconville 3D catalog
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Add product to {activeSpaceName}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Parent Category Groups + Visual Subcategory Strip */}
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-6 py-3 space-y-2.5">
          {loadingCategories ? (
            <div className="flex items-center gap-2 py-3 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
              Loading furniture categories…
            </div>
          ) : categoryError ? (
            <div className="flex items-center justify-between gap-2 py-2 text-xs text-rose-600 dark:text-rose-400">
              <span className="flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {categoryError}
              </span>
              <button
                onClick={loadCategories}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </button>
            </div>
          ) : (
            <>
              {/* Parent Group Quick Pills (e.g. furniture-cg42, spaces-cg44, accessories-cg43) */}
              {groups.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {groups.map((grp) => {
                    const isActive = grp.slug === selectedCategorySlug
                    return (
                      <button
                        key={grp.id || grp.slug}
                        type="button"
                        onClick={() =>
                          loadCategoryProducts(grp.slug, grp.alias, 1, {
                            append: false,
                          })
                        }
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                          isActive
                            ? 'bg-amber-500 text-slate-950 shadow-xs'
                            : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-amber-400 dark:hover:border-amber-500/50'
                        }`}
                      >
                        All {grp.alias}
                      </button>
                    )
                  })}
                </div>
              )}

              {/* Child Category Visual Strip */}
              <div className="flex items-start gap-2.5 overflow-x-auto pb-1">
                {categories.map((cat) => {
                  const isActive = cat.slug === selectedCategorySlug
                  return (
                    <button
                      key={cat.id || cat.slug}
                      type="button"
                      data-slug={cat.slug}
                      onClick={() =>
                        loadCategoryProducts(cat.slug, cat.alias, 1, {
                          append: false,
                        })
                      }
                      className={`group flex w-[72px] shrink-0 flex-col items-center rounded-xl p-1.5 text-center transition cursor-pointer ${
                        isActive
                          ? 'bg-amber-50 dark:bg-amber-500/15 ring-1 ring-amber-400 dark:ring-amber-500/50'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div
                        className={`h-[52px] w-[52px] overflow-hidden rounded-lg border transition-transform duration-200 group-hover:scale-105 bg-white dark:bg-slate-800 ${
                          isActive
                            ? 'border-amber-500 shadow-xs'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {cat.image ? (
                          <img
                            src={cat.image}
                            alt={cat.alias}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-slate-400">
                            <Box className="h-5 w-5" />
                          </div>
                        )}
                      </div>
                      <span
                        className={`mt-1 line-clamp-2 text-[10px] leading-tight ${
                          isActive
                            ? 'font-bold text-amber-800 dark:text-amber-300'
                            : 'font-medium text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {cat.alias}
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>

        {/* Selected Category & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-2.5">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-amber-100 dark:bg-amber-500/15 border border-amber-300/70 dark:border-amber-500/30 px-2.5 py-1 text-xs font-bold text-amber-800 dark:text-amber-300">
              {selectedCategoryName}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {loadingProducts
                ? 'Fetching…'
                : `${filteredProducts.length} loaded · ${recordCount} total 3D items`}
            </span>
          </div>

          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              placeholder={`Filter loaded ${selectedCategoryName} by name or SKU…`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Error banner when fetching SKU configurator */}
        {addError && (
          <div className="mx-6 mt-3 flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{addError}</span>
          </div>
        )}

        {/* Scrollable 6-Column Product Grid with Infinite Scroll */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto p-5"
        >
          {loadingProducts ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500 dark:text-slate-400">
              <Loader2 className="h-8 w-8 animate-spin text-amber-500" />
              <p className="mt-3 text-xs font-medium">
                Loading 3D products in {selectedCategoryName}…
              </p>
            </div>
          ) : productsError ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-300 dark:border-rose-500/30 p-10 text-center">
              <AlertCircle className="h-8 w-8 text-rose-500" />
              <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">
                {productsError}
              </p>
              <button
                onClick={() =>
                  loadCategoryProducts(
                    selectedCategorySlug,
                    selectedCategoryName,
                    1,
                    { append: false }
                  )
                }
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {search
                ? `No loaded 3D products matching "${search}" in ${selectedCategoryName}.`
                : `No 3D products available in ${selectedCategoryName}.`}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                {filteredProducts.map((product) => {
                  const qty = getQty(product.sku)
                  const isAdding = addingSku === product.sku
                  const isJustAdded = recentlyAddedSku === product.sku
                  const productCurrency = product.currencySymbol
                    ? {
                        cur_symbol: product.currencySymbol,
                        cur_code: product.currencyCode,
                      }
                    : currency

                  return (
                    <div
                      key={product.sku}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 hover:border-amber-400/70 dark:hover:border-amber-500/40 transition"
                    >
                      <div>
                        <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center">
                          {product.featuredImage ? (
                            <img
                              src={product.featuredImage}
                              alt={product.name}
                              loading="lazy"
                              className="h-full w-full object-contain p-1.5"
                            />
                          ) : (
                            <Box className="h-8 w-8 text-slate-300 dark:text-slate-700" />
                          )}
                          <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 rounded bg-slate-900/80 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-amber-300 backdrop-blur-xs max-w-[calc(100%-12px)] truncate">
                            <Box className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">{product.sku}</span>
                          </span>
                        </div>

                        <h3
                          title={product.name}
                          className="mt-2 font-display text-[11px] font-bold text-slate-900 dark:text-white line-clamp-2 min-h-[1.85rem] leading-tight"
                        >
                          {product.name}
                        </h3>

                        {/* Authenticated Designer / Architect Price */}
                        <div className="mt-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 truncate">
                          {product.unitPrice != null
                            ? formatCurrency(product.unitPrice, productCurrency)
                            : '—'}
                        </div>
                      </div>

                      {/* Compact Quantity & Add Action */}
                      <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-slate-200 dark:border-slate-800/80 pt-2">
                        <input
                          type="number"
                          min="1"
                          max="100"
                          aria-label={`Quantity for ${product.name}`}
                          value={qty}
                          onChange={(e) =>
                            setQuantities((prev) => ({
                              ...prev,
                              [product.sku]: Math.max(
                                1,
                                parseInt(e.target.value, 10) || 1
                              ),
                            }))
                          }
                          className="w-11 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-1.5 py-1 text-center text-[11px] font-semibold text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
                        />

                        <button
                          disabled={isAdding}
                          onClick={() => handleAdd(product)}
                          className={`flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition cursor-pointer disabled:opacity-60 ${
                            isJustAdded
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                          }`}
                        >
                          {isAdding ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : isJustAdded ? (
                            <>
                              <Check className="h-3 w-3 stroke-[2.5]" />
                              Added
                            </>
                          ) : (
                            <>
                              <Plus className="h-3 w-3 stroke-[2.5]" />
                              Add
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Infinite Scroll Sentinel & Status */}
              <div
                ref={loadMoreSentinelRef}
                className="flex items-center justify-center py-5 text-xs text-slate-500 dark:text-slate-400"
              >
                {loadingMore ? (
                  <span className="inline-flex items-center gap-2 font-medium">
                    <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
                    Loading next {PAGE_LIMIT} products (page {pageNow + 1} of{' '}
                    {maxPage})…
                  </span>
                ) : hasMore ? (
                  <button
                    type="button"
                    onClick={() =>
                      loadCategoryProducts(
                        selectedCategorySlug,
                        selectedCategoryName,
                        pageNow + 1,
                        { append: true }
                      )
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition cursor-pointer"
                  >
                    Scroll or click to load more ({categoryProducts.length} of{' '}
                    {recordCount})
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    All {recordCount} products loaded
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
