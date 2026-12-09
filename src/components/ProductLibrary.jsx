import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Box, Check, Loader2, Plus, RefreshCw, Search } from 'lucide-react'
import { endTask, startTask } from '../services/modelLoader'
import { fetchCategoryGroups, fetchProductBySku, fetchProductsByCategory } from '../services/productApi'
import { formatCurrency } from '../services/authService'

// Triconville 3D product library inside the inspector, adapted from 2d_floorplan's product tray:
// search, category chips with sub-category chips, a compact card grid and Load more.
// Click a card to add it to the space, or drag it onto the floor to place it exactly there.

const PAGE_LIMIT = 36
// The catalog API has no all-products list, so the library opens on Furniture. Search covers the selected
// group or sub-category on the server.
const DEFAULT_SLUG = 'furniture-cg42'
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
      ? 'border-amber-500 bg-amber-500 text-slate-950'
      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-amber-400 dark:hover:border-amber-500/50'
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

  useEffect(() => {
    fetchCategoryGroups()
      .then(({ groups: g, categories: c }) => { setGroups(g); setCategories(c) })
      .catch(() => {}) // the product list still works without chips
  }, [])

  const load = useCallback(async (nextSlug, nextQ, nextPage) => {
    const req = ++reqRef.current
    setLoading(true)
    setError(null)
    try {
      const res = await fetchProductsByCategory(nextSlug, { page: nextPage, limit: PAGE_LIMIT, search: nextQ })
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

  useEffect(() => { load(slug, q, 1) }, [slug, q, load])

  // Search 300 ms after typing stops, like 2d_floorplan.
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 300)
    return () => clearTimeout(t)
  }, [typed])

  const activeCat = categories.find((c) => c.slug === slug)
  const activeGroup = groups.find((g) => g.slug === slug) || (activeCat && groups.find((g) => g.id === activeCat.groupId))
  const subCats = activeGroup ? categories.filter((c) => c.groupId === activeGroup.id) : []
  const nameOfSlug = activeCat?.alias || activeGroup?.alias || 'Furniture'

  const handleAdd = async (prod) => {
    if (addingSku) return
    setAddingSku(prod.sku)
    setAddError(null)
    try {
      const product = await loadProductForPlanner({ ...prod, categoryName: nameOfSlug }, currency)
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

  const resetFilters = () => { setTyped(''); setQ(''); setSlug(activeGroup?.slug || DEFAULT_SLUG) }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 px-2.5 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={`Search ${nameOfSlug}…`}
            aria-label="Search Triconville 3D products"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
          />
        </div>
        {groups.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Category">
            {groups.map((g) => (
              <button key={g.id} type="button" className={chipClass(activeGroup?.id === g.id)} aria-pressed={activeGroup?.id === g.id} onClick={() => setSlug(g.slug)}>
                {g.alias}
              </button>
            ))}
          </div>
        )}
        {subCats.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto border-t border-slate-100 dark:border-slate-800/70 pt-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Sub-category">
            {subCats.map((c) => (
              <button key={c.id || c.slug} type="button" className={chipClass(slug === c.slug, true)} aria-pressed={slug === c.slug} onClick={() => setSlug(c.slug)}>
                {c.alias}
              </button>
            ))}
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

      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2.5">
        {error ? (
          <div className="rounded-xl border border-dashed border-rose-300 dark:border-rose-500/30 p-4 text-center text-[11px] text-rose-600 dark:text-rose-400">
            Products couldn't load. Check your connection, then try again.
            <button type="button" onClick={() => load(slug, q, 1)} className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer">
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
            No 3D products {q ? `match "${q}" in ${nameOfSlug}` : `in ${nameOfSlug}`}.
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
                      e.dataTransfer.setData(PRODUCT_DRAG_TYPE, JSON.stringify({ ...p, categoryName: nameOfSlug }))
                      e.dataTransfer.effectAllowed = 'copy'
                    }}
                    onClick={() => handleAdd(p)}
                    disabled={Boolean(addingSku) && !busy}
                    title={`${p.name} · ${p.sku}`}
                    className={`group relative flex flex-col rounded-lg border p-1 text-left transition cursor-pointer disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-amber-500 ${
                      done
                        ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 hover:-translate-y-0.5 hover:border-amber-400 hover:shadow-sm dark:hover:border-amber-500/50'
                    }`}
                  >
                    <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-md bg-white dark:bg-slate-900">
                      {p.featuredImage ? (
                        <img src={p.featuredImage} alt="" loading="lazy" draggable={false} className="h-full w-full object-contain p-1 transition-transform duration-200 group-hover:scale-105" />
                      ) : (
                        <Box className="h-5 w-5 text-slate-300 dark:text-slate-700" />
                      )}
                      {!busy && !done && (
                        <span className="absolute bottom-1 left-1/2 flex -translate-x-1/2 translate-y-1 items-center gap-0.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-slate-950 opacity-0 shadow transition group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                          <Plus className="h-2.5 w-2.5" /> Add
                        </span>
                      )}
                      {(busy || done) && (
                        <span className="absolute inset-0 flex items-center justify-center bg-white/70 dark:bg-slate-900/70">
                          {busy ? <Loader2 className="h-4 w-4 animate-spin text-amber-500" /> : <Check className="h-4 w-4 text-emerald-600" />}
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
              <button
                type="button"
                onClick={() => load(slug, q, page + 1)}
                disabled={loading}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition cursor-pointer disabled:cursor-wait disabled:opacity-60"
              >
                {loading ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…</> : `Load ${Math.min(PAGE_LIMIT, total - items.length)} more`}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
