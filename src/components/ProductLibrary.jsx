import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Box, Check, ChevronLeft, ChevronRight, Loader2, Move, Plus, RefreshCw, Search } from 'lucide-react'
import { endTask, startTask } from '../services/modelLoader'
import { fetchCategoryGroups, fetchProductBySku, fetchProductsByCategory, searchProductsAllGroups } from '../services/productApi'
import { formatCurrency } from '../services/authService'

// Triconville 3D product library inside the inspector, adapted from 2d_floorplan's product tray:
// search, category chips with sub-category chips, a compact card grid and Load more.
// Click a card to add it to the space, or drag it onto the floor to place it exactly there.

const PAGE_LIMIT = 36
// The catalog API has no all-products list, so "All" and every name search query each top-level group
// in parallel and merge the results. The library opens on Furniture.
const DEFAULT_SLUG = 'furniture-cg42'
const ALL_SLUG = '__all__'
const FALLBACK_GROUP_SLUGS = ['furniture-cg42', 'spaces-cg44', 'accessories-cg43']
export const PRODUCT_DRAG_TYPE = 'application/x-tcv-product'

// Full planner record for a catalog card (GLB, real size, finishes, price). Throws when there is no 3D model.
export async function loadProductForPlanner(prod, currency = null) {
  const taskKey = `details:${prod.sku}`
  startTask(taskKey, prod.name || prod.sku, 'Getting product details…', 5)
  try {
    const full = await fetchProductBySku(prod.sku, { ...prod, category: prod.categoryName || prod.category })
    const product = full || {
      ...prod,
      dimensions: { width: 1.2, depth: 0.9, height: 0.85 },
      defaultColor: '#C8B8A2',
      unitPrice: prod.unitPrice ?? 0,
      currencyCode: prod.currencyCode || currency?.cur_code || '',
      currencySymbol: prod.currencySymbol || currency?.cur_symbol || '',
      variants: null,
      shadows: { intensity: 1, softness: 1 },
    }
    if (!product.glbUrl) {
      const err = new Error(`${product.name || prod.sku} has no 3D model yet, so it can't be placed.`)
      err.userFacing = true
      throw err
    }
    return product
  } finally {
    endTask(taskKey)
  }
}

const chipClass = (on, small) =>
  `shrink-0 rounded-full border ${small ? 'px-2 py-0.5 text-[9.5px]' : 'px-2 py-0.5 text-[10px]'} font-semibold transition cursor-pointer ${
    on
      ? 'border-emerald-500 bg-emerald-500 text-white dark:text-slate-950'
      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-emerald-400 dark:hover:border-emerald-500/50'
  }`

export default function ProductLibrary({ currency, onAddProduct }) {
  const [groups, setGroups] = useState([])
  const [categories, setCategories] = useState([])
  const [slug, setSlug] = useState(DEFAULT_SLUG)
  const [q, setQ] = useState('')
  const [typed, setTyped] = useState('')
  const [items, setItems] = useState([])
  const [page, setPage] = useState(0)
  const [maxPage, setMaxPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [addingSku, setAddingSku] = useState(null)
  const [addedSku, setAddedSku] = useState(null)
  const [addError, setAddError] = useState(null)
  const reqRef = useRef(0)
  const groupSlugsRef = useRef(FALLBACK_GROUP_SLUGS)
  const listScrollRef = useRef(null)
  const sentinelRef = useRef(null)
  const subCatScrollRef = useRef(null)
  const [subCatScroll, setSubCatScroll] = useState({ left: false, right: false })

  useEffect(() => {
    fetchCategoryGroups()
      .then(({ groups: g, categories: c }) => {
        setGroups(g)
        setCategories(c)
        const slugs = g.map((x) => x.slug).filter(Boolean)
        if (slugs.length) groupSlugsRef.current = slugs
      })
      .catch(() => {}) // the product list still works without chips
  }, [])

  const load = useCallback(async (nextSlug, nextQ, nextPage) => {
    const req = ++reqRef.current
    setLoading(true)
    setError(null)
    try {
      const opts = { page: nextPage, limit: PAGE_LIMIT, search: nextQ }
      // A name search ignores the selected category and covers the whole catalog.
      const res = nextQ || nextSlug === ALL_SLUG
        ? await searchProductsAllGroups(groupSlugsRef.current, opts)
        : await fetchProductsByCategory(nextSlug, opts)
      if (req !== reqRef.current) return
      setItems((prev) => {
        if (nextPage === 1) return res.items
        const seen = new Set(prev.map((p) => p.sku))
        return [...prev, ...res.items.filter((p) => !seen.has(p.sku))]
      })
      setPage(res.pageNow)
      setMaxPage(res.maxPage)
      setTotal(res.recordCount)
    } catch (err) {
      if (req === reqRef.current) { console.error(err); setError(true) }
    } finally {
      if (req === reqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (listScrollRef.current) listScrollRef.current.scrollTop = 0
    load(slug, q, 1)
  }, [slug, q, load])

  // Lazy-load next page automatically as the user scrolls near the bottom of the product grid.
  useEffect(() => {
    const sentinel = sentinelRef.current
    const root = listScrollRef.current
    if (!sentinel || !root || loading || page >= maxPage) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          load(slug, q, page + 1)
        }
      },
      { root, rootMargin: '160px' }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [loading, page, maxPage, slug, q, load])

  // Search 300 ms after typing stops, like 2d_floorplan.
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 300)
    return () => clearTimeout(t)
  }, [typed])

  const isAll = Boolean(q) || slug === ALL_SLUG
  const activeCat = isAll ? null : categories.find((c) => c.slug === slug)
  const activeGroup = isAll ? null : groups.find((g) => g.slug === slug) || (activeCat && groups.find((g) => g.id === activeCat.groupId))
  const subCats = activeGroup ? categories.filter((c) => c.groupId === activeGroup.id) : []
  const nameOfSlug = isAll ? 'all products' : activeCat?.alias || activeGroup?.alias || 'Furniture'
  // In All/search mode each item carries the group slug it came from.
  const categoryNameOf = (p) =>
    isAll ? groups.find((g) => g.slug === p.categorySlug)?.alias || 'Catalog 3D' : nameOfSlug
  const pickCategory = (nextSlug) => { setTyped(''); setQ(''); setSlug(nextSlug) }

  const updateSubCatScroll = useCallback(() => {
    const el = subCatScrollRef.current
    if (!el) return
    setSubCatScroll({
      left: el.scrollLeft > 2,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
    })
  }, [])

  useEffect(() => {
    const el = subCatScrollRef.current
    if (!el) return
    el.scrollLeft = 0
    updateSubCatScroll()
    const ro = new ResizeObserver(updateSubCatScroll)
    ro.observe(el)
    return () => ro.disconnect()
  }, [activeGroup?.id, subCats.length, updateSubCatScroll])

  const slideSubCats = (dir) => {
    subCatScrollRef.current?.scrollBy({ left: dir * 140, behavior: 'smooth' })
  }

  const handleHorizontalWheel = (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.currentTarget.scrollLeft += e.deltaY
      updateSubCatScroll()
    }
  }

  const handleAdd = async (prod) => {
    if (addingSku) return
    setAddingSku(prod.sku)
    setAddError(null)
    try {
      const product = await loadProductForPlanner({ ...prod, categoryName: categoryNameOf(prod) }, currency)
      onAddProduct(product, 1)
      setAddedSku(prod.sku)
      setTimeout(() => setAddedSku((s) => (s === prod.sku ? null : s)), 1200)
    } catch (err) {
      console.error(err)
      setAddError(err.userFacing ? err.message : "This product couldn't be added. Check your connection and try again.")
    } finally {
      setAddingSku(null)
    }
  }

  const resetFilters = () => pickCategory(DEFAULT_SLUG)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 px-2.5 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Search all products by name or SKU…"
            aria-label="Search Triconville 3D products"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
          />
        </div>
        {groups.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Category">
            <button type="button" className={chipClass(isAll)} aria-pressed={isAll} onClick={() => pickCategory(ALL_SLUG)}>
              All
            </button>
            {groups.map((g) => (
              <button key={g.id} type="button" className={chipClass(activeGroup?.id === g.id)} aria-pressed={activeGroup?.id === g.id} onClick={() => pickCategory(g.slug)}>
                {g.alias}
              </button>
            ))}
          </div>
        )}
        {subCats.length > 0 && (
          <div className="relative border-t border-slate-100 dark:border-slate-800/70 pt-1.5">
            {subCatScroll.left && (
              <button
                type="button"
                onClick={() => slideSubCats(-1)}
                aria-label="Scroll sub-categories left"
                className="absolute left-0 top-1.5 bottom-0 z-10 flex items-center bg-gradient-to-r from-white via-white/95 to-transparent dark:from-slate-900 dark:via-slate-900/95 pr-2 text-slate-500 hover:text-emerald-600 dark:text-slate-400 dark:hover:text-emerald-400 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            )}
            <div
              ref={subCatScrollRef}
              onScroll={updateSubCatScroll}
              onWheel={handleHorizontalWheel}
              className="flex items-center gap-1 overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label="Sub-category"
            >
              {subCats.map((c) => (
                <button key={c.id || c.slug} type="button" className={chipClass(slug === c.slug, true)} aria-pressed={slug === c.slug} onClick={() => pickCategory(c.slug)}>
                  {c.alias}
                </button>
              ))}
            </div>
            {subCatScroll.right && (
              <button
                type="button"
                onClick={() => slideSubCats(1)}
                aria-label="Scroll sub-categories right"
                className="absolute right-0 top-1.5 bottom-0 z-10 flex items-center bg-gradient-to-l from-white via-white/95 to-transparent dark:from-slate-900 dark:via-slate-900/95 pl-2 text-slate-500 hover:text-emerald-600 dark:text-slate-400 dark:hover:text-emerald-400 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400" aria-live="polite">
          <span>
            {error ? "Products couldn't load" : loading && !items.length ? 'Loading 3D models…' : (
              <><span className="font-semibold text-slate-700 dark:text-slate-200">{items.length}</span> of {total} products</>
            )}
          </span>
          <span>Click to add · drag to place</span>
        </div>
        {addError && (
          <div className="flex items-start gap-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-300" role="alert">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{addError}</span>
          </div>
        )}
      </div>

      <div ref={listScrollRef} className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2.5">
        {error ? (
          <div className="rounded-xl border border-dashed border-rose-300 dark:border-rose-500/30 p-4 text-center text-[11px] text-rose-600 dark:text-rose-400">
            Products couldn't load. Check your connection, then try again.
            <button type="button" onClick={() => load(slug, q, 1)} className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-white dark:text-slate-950 hover:bg-emerald-400 cursor-pointer">
              <RefreshCw className="h-3 w-3" /> Retry
            </button>
          </div>
        ) : loading && !items.length ? (
          <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} className="rounded-lg border border-slate-200 dark:border-slate-800 p-1">
                <div className="aspect-square animate-pulse rounded-md bg-slate-100 dark:bg-slate-800" />
                <div className="mt-1.5 h-2 w-4/5 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                <div className="mt-1 h-2 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : !items.length ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
            No 3D products {q ? `match "${q}" in any category` : `in ${nameOfSlug}`}.
            <button type="button" onClick={resetFilters} className="mt-2 block w-full rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 cursor-pointer">
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <div className={`grid grid-cols-3 gap-1.5 transition-opacity ${loading && page <= 1 ? 'opacity-50' : ''}`}>
              {items.map((p) => {
                const busy = addingSku === p.sku
                const done = addedSku === p.sku
                const cur = p.currencySymbol ? { cur_symbol: p.currencySymbol, cur_code: p.currencyCode } : currency
                return (
                  <button
                    key={p.sku}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(PRODUCT_DRAG_TYPE, JSON.stringify({ ...p, categoryName: categoryNameOf(p) }))
                      e.dataTransfer.effectAllowed = 'copy'
                    }}
                    onClick={() => handleAdd(p)}
                    disabled={Boolean(addingSku) && !busy}
                    title={`${p.name} · ${p.sku}`}
                    className={`group relative flex flex-col rounded-lg border p-1 text-left transition cursor-pointer disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-emerald-500 ${
                      done
                        ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 hover:translate-y-[calc(var(--spacing)*-0.1)] hover:border-emerald-400 hover:shadow-sm dark:hover:border-emerald-500/50'
                    }`}
                  >
                    <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-md bg-white dark:bg-slate-900">
                      {p.featuredImage ? (
                        <img
                          src={p.featuredImage}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          className="h-full w-full object-contain p-1 transition-all duration-200 group-hover:scale-105 group-hover:blur-[1.5px]"
                        />
                      ) : (
                        <Box className="h-5 w-5 text-slate-300 dark:text-slate-700 transition-all duration-200 group-hover:blur-[1.5px]" />
                      )}
                      {!busy && !done && (
                        <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 bg-white/25 dark:bg-slate-950/30 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-slate-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-slate-900/90 px-1.5 py-0.5 text-[8.5px] font-semibold text-slate-600 dark:text-slate-300 shadow-xs">
                            <Move className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400" />
                            Drag
                          </span>
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500 px-2 py-0.5 text-[9px] font-bold text-white dark:text-slate-950 shadow">
                            <Plus className="h-2.5 w-2.5" /> Add
                          </span>
                        </span>
                      )}
                      {(busy || done) && (
                        <span className="absolute inset-0 flex items-center justify-center bg-white/70 dark:bg-slate-900/70">
                          {busy ? <Loader2 className="h-4 w-4 animate-spin text-emerald-500" /> : <Check className="h-4 w-4 text-emerald-600" />}
                        </span>
                      )}
                    </div>
                    <span className="mt-1 line-clamp-2 min-h-[1.5rem] px-0.5 text-[9.5px] font-semibold leading-tight text-slate-800 dark:text-slate-100">{p.name}</span>
                    <span className="truncate px-0.5 text-[8.5px] text-slate-400 dark:text-slate-500">{p.sku}</span>
                    {p.unitPrice != null && (
                      <span className="truncate px-0.5 text-[9px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(p.unitPrice, cur)}</span>
                    )}
                  </button>
                )
              })}
            </div>
            {page < maxPage && (
              <div
                ref={sentinelRef}
                className="mt-2 flex items-center justify-center gap-1.5 py-2 text-[10.5px] font-medium text-slate-500 dark:text-slate-400"
                role="status"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
                    <span>Loading more products…</span>
                  </>
                ) : (
                  <span className="h-4" aria-hidden="true" />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
