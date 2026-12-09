import React, { useEffect, useMemo, useState } from 'react'
import {
  Box,
  ChevronDown,
  Copy,
  Layers,
  LayoutGrid,
  Loader2,
  Palette,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react'
import { computePolygonArea } from '../utils/spaceUtils'
import {
  getItemFinishSummary,
  getResolvedSwatchesForItem,
  getSwatchDisplay,
} from '../utils/materialUtils'
import {
  FLOOR_MATERIAL_GROUPS,
  SURFACE_TABS,
  WALL_MATERIAL_GROUPS,
  findFloorMaterial,
  getMaterialSwatchStyle,
} from '../utils/surfaceMaterials'
import { formatCurrency } from '../services/authService'
import ProductLibrary from './ProductLibrary'

export default function InspectorPanel({
  parentSpace,
  activeSpace,
  productsMap,
  floorMaterials,
  currency,
  selectedItem,
  selectedElement,
  onSelectItem,
  onSelectElement,
  onChangeItemSwatch,
  onResetItemSwatches,
  onBatchSwatchByProduct,
  onUpdateItemTransform,
  onDuplicateItem,
  onDeleteItem,
  onUpdateSpaceProps,
  onUpdateSubFloor,
  onDeleteSubFloor,
  onUpdateWall,
  onDeleteWall,
  openLibrarySignal,
  onAddProduct,
}) {
  const groupedProducts = useMemo(() => {
    if (!activeSpace?.items) return []
    const map = new Map()
    for (const item of activeSpace.items) {
      const product = productsMap[item.productId]
      const finishLabel = getItemFinishSummary(item, product)
      const key = `${item.productId}::${finishLabel}`

      if (!map.has(key)) {
        const resolvedSwatches = getResolvedSwatchesForItem(item, product)
        const primarySwatch =
          resolvedSwatches?.option2 ||
          resolvedSwatches?.option1 ||
          (resolvedSwatches ? Object.values(resolvedSwatches)[0] : null) ||
          null
        const preview = primarySwatch
          ? getSwatchDisplay(primarySwatch)
          : {
              imageUrl: null,
              color: item.color || product?.defaultColor || '#C8B8A2',
            }

        map.set(key, {
          key,
          productId: item.productId,
          product,
          finishLabel,
          color: preview.color,
          swatchImage: preview.imageUrl,
          count: 0,
          firstInstanceId: item.instanceId,
        })
      }
      map.get(key).count += 1
    }
    return Array.from(map.values())
  }, [activeSpace, productsMap])

  const selectedProduct = selectedItem ? productsMap[selectedItem.productId] : null
  const selectedFinishLabel = selectedItem
    ? getItemFinishSummary(selectedItem, selectedProduct)
    : null

  const isPanelOpen = Boolean(selectedItem && selectedProduct)
  const [cachedSelection, setCachedSelection] = useState(() =>
    isPanelOpen ? { item: selectedItem, product: selectedProduct } : null
  )

  useEffect(() => {
    if (selectedItem && selectedProduct) {
      setCachedSelection({ item: selectedItem, product: selectedProduct })
    }
  }, [selectedItem, selectedProduct])

  const activeItem = isPanelOpen ? selectedItem : cachedSelection?.item || null
  const activeProduct = isPanelOpen
    ? selectedProduct
    : cachedSelection?.product || null

  const variantEntries = useMemo(() => {
    if (!activeProduct?.variants) return []
    const list = []
    Object.keys(activeProduct.variants).forEach((key) => {
      if (key === 'optionHide') return
      const opt = activeProduct.variants[key]
      if (opt && Array.isArray(opt.swatches) && opt.swatches.length > 0) {
        list.push({ key, option: opt })
      }
    })
    return list
  }, [activeProduct])

  const [surfaceTab, setSurfaceTab] = useState('floor')
  // Products tab: 'placed' (what is in the space) or 'library' (Triconville catalog, like 2d_floorplan).
  // Until the user picks one, an empty space opens on the library.
  const [productTab, setProductTab] = useState(null)

  // Collapsible right-sidebar sections
  const [spaceOpen, setSpaceOpen] = useState(true)
  const [floorWallOpen, setFloorWallOpen] = useState(true)
  const [productsOpen, setProductsOpen] = useState(true)

  useEffect(() => {
    if (openLibrarySignal > 0) {
      setProductTab('library')
      setProductsOpen(true)
      setFloorWallOpen(false)
    }
  }, [openLibrarySignal])

  useEffect(() => {
    if (selectedElement?.type === 'subfloor') {
      setSurfaceTab('floor')
      setFloorWallOpen(true)
    } else if (selectedElement?.type === 'wall') {
      setSurfaceTab('wall')
      setFloorWallOpen(true)
    }
  }, [selectedElement])

  if (!activeSpace) return null

  const productView = productTab || (activeSpace.items?.length ? 'placed' : 'library')
  // While adding products the panel widens and the library takes the full height.
  const libraryOpen = productView === 'library'

  const subFloors = activeSpace.subFloors || []
  const walls = activeSpace.walls || []
  const selectedSubFloor =
    selectedElement?.type === 'subfloor'
      ? subFloors.find((sf) => sf.id === selectedElement.id) || null
      : null
  const selectedWall =
    selectedElement?.type === 'wall'
      ? walls.find((w) => w.id === selectedElement.id) || null
      : null

  const getWallLength = (wall) => {
    const pts = wall?.points || []
    let total = 0
    for (let i = 0; i < pts.length - 1; i++) {
      total += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
    }
    return total
  }

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-slate-200 dark:border-slate-800/90 bg-white dark:bg-slate-950/90 overflow-hidden transition-colors duration-200 ease-out">
      {/* Focused Selected Product Group with soft top-to-bottom reveal */}
      <div
        className={`shrink-0 grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
          isPanelOpen && !libraryOpen
            ? 'grid-rows-[1fr] opacity-100'
            : 'grid-rows-[0fr] opacity-0 pointer-events-none'
        }`}
      >
        <div className="overflow-hidden">
          {activeItem && activeProduct && (
            <div
              className={`border-b-2 border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60 p-3 transition-transform duration-300 ease-out ${
                isPanelOpen ? 'translate-y-0' : '-translate-y-2'
              }`}
            >
              <div className="overflow-hidden rounded-2xl border border-amber-300/80 dark:border-amber-500/35 bg-white dark:bg-slate-950 shadow-sm">
                {/* Top Bar: Selected Product Label + Delete & Done (×) */}
                <div className="flex items-center justify-between gap-2 border-b border-amber-200/70 dark:border-amber-500/20 bg-amber-50/80 dark:bg-amber-500/10 px-3 py-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 truncate">
                      Selected product
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDeleteItem(activeItem.instanceId)}
                      title="Delete product"
                      aria-label="Delete product"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectItem(null)}
                      title="Done"
                      aria-label="Done"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Product Identity + Quick Placement Controls */}
                <div className="border-b border-slate-200/80 dark:border-slate-800/80 p-3 space-y-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1">
                      {activeProduct.featuredImage ? (
                        <img
                          src={activeProduct.featuredImage}
                          alt={activeProduct.name}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <Box className="h-5 w-5 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="inline-flex items-center gap-1 rounded bg-amber-50 dark:bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30">
                          <Box className="h-2.5 w-2.5" />
                          {activeProduct.sku}
                        </div>
                        {activeProduct.unitPrice != null && (
                          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                            {formatCurrency(
                              activeProduct.unitPrice,
                              activeProduct.currencySymbol
                                ? {
                                    cur_symbol: activeProduct.currencySymbol,
                                    cur_code: activeProduct.currencyCode,
                                  }
                                : currency
                            )}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 font-display text-xs font-bold text-slate-900 dark:text-white leading-snug truncate">
                        {activeProduct.name}
                      </h3>
                    </div>
                  </div>

                  {/* Compact Placement Actions: Rotate & Duplicate */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateItemTransform(activeItem.instanceId, {
                          rotation: (activeItem.rotation || 0) + Math.PI / 4,
                        })
                      }
                      className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer"
                    >
                      <RotateCw className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                      +45°
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateItemTransform(activeItem.instanceId, {
                          rotation: (activeItem.rotation || 0) + Math.PI / 2,
                        })
                      }
                      className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer"
                    >
                      <RotateCw className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                      +90°
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateItem(activeItem.instanceId)}
                      title="Duplicate product"
                      aria-label="Duplicate product"
                      className="inline-flex h-7 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <span
                      title="Current rotation angle"
                      className="shrink-0 rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-1 text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400"
                    >
                      {Math.round(((activeItem.rotation || 0) * 180) / Math.PI)}°
                    </span>
                  </div>
                </div>

                {/* Live API Swatch Configurator (ApplyColor / ApplyTexture) */}
                <div className="p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <Palette className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                      Finishes
                    </span>
                    {!activeProduct.isConfiguratorLoaded ? (
                      <span className="inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Loading…
                      </span>
                    ) : variantEntries.length > 0 && onResetItemSwatches ? (
                      <button
                        type="button"
                        onClick={() => onResetItemSwatches(activeItem.instanceId)}
                        title="Reset finish"
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 transition cursor-pointer"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        Reset
                      </button>
                    ) : null}
                  </div>

                  {variantEntries.length > 0 ? (
                    <div className="space-y-2.5">
                      {variantEntries.map(({ key, option }) => {
                        const activeSwatch =
                          activeItem.swatches?.[key] || option.swatches[0]
                        const optionTitle =
                          option.name && option.name.trim()
                            ? option.name
                            : key === 'option1'
                              ? 'Finish'
                              : 'Secondary finish'

                        return (
                          <div key={key} className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                {optionTitle}
                              </span>
                              <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                {option.isTexture ? 'Texture' : 'Color'} · idx {option.texture_idx}
                              </span>
                            </div>

                            {activeSwatch && (
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                                  {activeSwatch.code}
                                </span>{' '}
                                — {activeSwatch.name}
                              </div>
                            )}

                            <div className="grid grid-cols-6 gap-1.5 max-h-32 overflow-y-auto p-0.5">
                              {option.swatches.map((swatch, idx) => {
                                const display = getSwatchDisplay(swatch)
                                const isActive =
                                  activeSwatch &&
                                  activeSwatch.code === swatch.code &&
                                  activeSwatch.name === swatch.name

                                return (
                                  <button
                                    key={`${swatch.code || idx}-${idx}`}
                                    type="button"
                                    title={`${swatch.code ? `${swatch.code} - ` : ''}${swatch.name}`}
                                    onClick={() =>
                                      onChangeItemSwatch(
                                        activeItem.instanceId,
                                        key,
                                        swatch
                                      )
                                    }
                                    className={`relative h-7 w-full overflow-hidden rounded-md border transition cursor-pointer ${
                                      isActive
                                        ? 'border-amber-500 ring-2 ring-amber-400/50 scale-105 z-10'
                                        : 'border-slate-300 dark:border-slate-700 hover:scale-105'
                                    }`}
                                    style={{ backgroundColor: display.color }}
                                  >
                                    {display.imageUrl && (
                                      <img
                                        src={display.imageUrl}
                                        alt={swatch.name}
                                        loading="lazy"
                                        className="h-full w-full object-cover"
                                      />
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )
                      })}

                      <button
                        type="button"
                        onClick={() =>
                          onBatchSwatchByProduct(
                            activeItem.productId,
                            activeItem.swatches
                          )
                        }
                        className="w-full rounded-lg bg-amber-50 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-slate-700 border border-amber-200 dark:border-transparent px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 transition cursor-pointer"
                      >
                        Apply finish to all {activeProduct.name}s in space
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {activeProduct.isConfiguratorLoaded
                        ? 'This product has one standard finish.'
                        : 'Loading finishes…'}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right-sidebar collapsible sections: Selected Space, Floor & Wall, Products in this space */}
      <div className="flex flex-1 min-h-0 flex-col gap-2.5 p-3 overflow-y-auto">
        {/* 1. Selected Space Container (includes Dimensions & Units) */}
        {(() => {
            const activeFloorMat = findFloorMaterial(
              activeSpace.floorMaterial,
              floorMaterials
            )
            const itemCount = activeSpace.items?.length || 0
            const areaSqm = activeSpace.floorPolygon
              ? Math.round(computePolygonArea(activeSpace.floorPolygon))
              : activeSpace.width * activeSpace.depth
            return (
              <section className="shrink-0 overflow-hidden rounded-2xl border border-amber-300/90 dark:border-amber-500/40 bg-amber-50/55 dark:bg-amber-500/10 shadow-xs transition-all duration-200 hover:border-amber-400 dark:hover:border-amber-400/70 hover:shadow-md hover:shadow-amber-500/10">
                <button
                  type="button"
                  onClick={() => setSpaceOpen((v) => !v)}
                  aria-expanded={spaceOpen}
                  className={`group flex w-full items-center justify-between gap-2 bg-gradient-to-r from-amber-100/85 via-amber-100/55 to-amber-50/40 dark:from-amber-500/20 dark:via-amber-500/12 dark:to-amber-500/5 hover:from-amber-200/75 hover:via-amber-100/75 hover:to-amber-100/50 dark:hover:from-amber-500/30 dark:hover:via-amber-500/20 dark:hover:to-amber-500/10 px-3 py-2 text-left transition-all duration-200 cursor-pointer ${
                    spaceOpen ? 'border-b border-amber-200/75 dark:border-amber-500/20' : ''
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500 shadow-[0_0_0_3px_rgba(245,158,11,0.2)] transition-transform duration-200 group-hover:scale-125" />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-900 dark:text-amber-300 transition-colors group-hover:text-amber-950 dark:group-hover:text-amber-200">
                      Selected space
                    </span>
                    {!spaceOpen && (
                      <span className="truncate text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        · {activeSpace.name}
                      </span>
                    )}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {activeSpace.multiplier > 1 ? (
                      <span className="rounded-md bg-amber-500/15 dark:bg-amber-500/25 border border-amber-400/60 dark:border-amber-500/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                        ×{activeSpace.multiplier} Units
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300">
                        {areaSqm.toLocaleString()} m²
                      </span>
                    )}
                    <span className="flex h-5 w-5 items-center justify-center rounded-md transition-colors duration-200 group-hover:bg-amber-200/70 dark:group-hover:bg-amber-500/25">
                      <ChevronDown
                        className={`h-3.5 w-3.5 text-amber-700 dark:text-amber-300 transition-transform duration-200 ${
                          spaceOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </span>
                  </span>
                </button>

                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                    spaceOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="p-3 space-y-3">
                    {/* Space Identity */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white dark:text-slate-950 shadow-xs">
                        <LayoutGrid className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        {parentSpace && (
                          <div className="text-[10px] font-semibold text-amber-700/80 dark:text-amber-300/80 truncate">
                            {parentSpace.name} ›
                          </div>
                        )}
                        <div className="font-display text-sm font-bold text-slate-900 dark:text-white leading-tight truncate">
                          {activeSpace.name}
                        </div>
                      </div>
                    </div>

                    {/* Space Metadata Pills */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1 rounded-md bg-white/90 dark:bg-slate-900/90 border border-amber-200/80 dark:border-slate-700/80 px-2 py-0.5 font-semibold text-slate-800 dark:text-slate-200">
                        {activeSpace.width}m × {activeSpace.depth}m · {areaSqm.toLocaleString()} m²
                      </span>
                      {activeFloorMat && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-white/90 dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-700/80 px-2 py-0.5 font-medium">
                          <span
                            className="h-2.5 w-2.5 rounded-full border border-slate-400/50"
                            style={getMaterialSwatchStyle(activeFloorMat)}
                          />
                          {activeFloorMat.name}
                        </span>
                      )}
                      <span className="inline-flex items-center rounded-md bg-white/90 dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-700/80 px-2 py-0.5 font-medium">
                        {itemCount} {itemCount === 1 ? 'item' : 'items'}
                      </span>
                      {activeSpace.floorPolygon && (
                        <span className="inline-flex items-center rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                          Custom floor
                        </span>
                      )}
                    </div>

                    {/* Dimensions & Units inside Selected Space */}
                    <div className="grid grid-cols-3 gap-2 border-t border-amber-200/75 dark:border-amber-500/20 pt-2.5">
                      <label className="block">
                        <span className="text-[10px] font-medium text-amber-900/75 dark:text-amber-200/80">
                          Width (m)
                        </span>
                        <input
                          type="number"
                          min="3"
                          max="300"
                          value={activeSpace.width}
                          onChange={(e) =>
                            onUpdateSpaceProps({
                              width: Math.max(3, Number(e.target.value) || 3),
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-amber-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] font-medium text-amber-900/75 dark:text-amber-200/80">
                          Depth (m)
                        </span>
                        <input
                          type="number"
                          min="3"
                          max="300"
                          value={activeSpace.depth}
                          onChange={(e) =>
                            onUpdateSpaceProps({
                              depth: Math.max(3, Number(e.target.value) || 3),
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-amber-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] font-medium text-amber-900/75 dark:text-amber-200/80">
                          Units (×)
                        </span>
                        <input
                          type="number"
                          min="1"
                          max="500"
                          value={activeSpace.multiplier || 1}
                          onChange={(e) =>
                            onUpdateSpaceProps({
                              multiplier: Math.max(1, parseInt(e.target.value, 10) || 1),
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-amber-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 px-2 py-1.5 text-xs text-amber-700 dark:text-amber-300 font-semibold focus:border-amber-500 focus:outline-none"
                        />
                      </label>
                    </div>
                    </div>
                  </div>
                </div>
              </section>
            )
          })()}

        {/* 2. Floor & Wall Container */}
        {(() => {
            const activeFloorMat = findFloorMaterial(
              selectedSubFloor ? selectedSubFloor.material : activeSpace.floorMaterial,
              floorMaterials
            )
            return (
              <section className="shrink-0 overflow-hidden rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs transition-all duration-200 hover:border-amber-300/90 dark:hover:border-amber-500/50 hover:shadow-md hover:shadow-amber-500/10">
                <button
                  type="button"
                  onClick={() => setFloorWallOpen((v) => !v)}
                  aria-expanded={floorWallOpen}
                  className={`group flex w-full items-center justify-between gap-2 border-l-2 border-l-amber-500/80 bg-slate-50/90 dark:bg-slate-900/90 hover:bg-amber-50/75 dark:hover:bg-amber-500/10 pl-2.5 pr-3 py-2 text-left transition-all duration-200 cursor-pointer ${
                    floorWallOpen ? 'border-b border-slate-200/80 dark:border-slate-800' : ''
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 transition-colors duration-200 group-hover:bg-amber-500 group-hover:text-white dark:group-hover:text-slate-950">
                      <Layers className="h-3 w-3" />
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 transition-colors duration-200 group-hover:text-amber-900 dark:group-hover:text-amber-200">
                      Floor &amp; Wall
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {selectedSubFloor ? (
                      <span className="rounded-md bg-amber-50 dark:bg-amber-500/15 border border-amber-300/70 dark:border-amber-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 max-w-[110px] truncate">
                        {selectedSubFloor.name}
                      </span>
                    ) : selectedWall ? (
                      <span className="rounded-md bg-amber-50 dark:bg-amber-500/15 border border-amber-300/70 dark:border-amber-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 max-w-[110px] truncate">
                        {selectedWall.name}
                      </span>
                    ) : activeFloorMat ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300 transition-colors group-hover:border-amber-300/80 dark:group-hover:border-amber-500/40">
                        <span
                          className="h-2 w-2 rounded-full border border-slate-400/50"
                          style={getMaterialSwatchStyle(activeFloorMat)}
                        />
                        {activeFloorMat.shortName}
                      </span>
                    ) : null}
                    <span className="flex h-5 w-5 items-center justify-center rounded-md transition-colors duration-200 group-hover:bg-amber-100/90 dark:group-hover:bg-amber-500/20">
                      <ChevronDown
                        className={`h-3.5 w-3.5 text-slate-400 dark:text-slate-500 transition-all duration-200 group-hover:text-amber-700 dark:group-hover:text-amber-300 ${
                          floorWallOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </span>
                  </span>
                </button>

                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                    floorWallOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="p-3 space-y-2.5">
                    {/* Highlighted Selected Drawn Sub-Floor or Wall Control Bar */}
                    {(selectedSubFloor || selectedWall) && (
                      <div className="rounded-xl border border-amber-300/90 dark:border-amber-500/45 bg-amber-50/80 dark:bg-amber-500/10 p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                              <span className="text-xs font-bold text-amber-950 dark:text-amber-200 truncate">
                                {selectedSubFloor ? selectedSubFloor.name : selectedWall.name}
                              </span>
                            </div>
                            <div className="text-[10px] text-amber-800/80 dark:text-amber-300/80">
                              {selectedSubFloor
                                ? `${Math.round(computePolygonArea(selectedSubFloor.points))} m² · Click any Floor material below`
                                : `${getWallLength(selectedWall).toFixed(1)}m length · Click any Wall material below`}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                selectedSubFloor
                                  ? onDeleteSubFloor(selectedSubFloor.id)
                                  : onDeleteWall(selectedWall.id)
                              }
                              title="Delete selected element"
                              aria-label="Delete selected element"
                              className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 transition cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectElement && onSelectElement(null)}
                              title="Back to main space"
                              aria-label="Back to main space"
                              className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-amber-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {selectedSubFloor && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-amber-200/70 dark:border-amber-500/20">
                            <span className="text-[10px] font-semibold text-amber-900/80 dark:text-amber-300/90">
                              Elevation (cm)
                            </span>
                            <input
                              type="number"
                              min="2"
                              max="60"
                              step="2"
                              value={Math.round((selectedSubFloor.elevation ?? 0.06) * 100)}
                              onChange={(e) => {
                                const cm = Math.max(2, Math.min(60, Number(e.target.value) || 6))
                                onUpdateSubFloor(selectedSubFloor.id, { elevation: cm / 100 })
                              }}
                              className="w-16 rounded-md border border-amber-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
                            />
                          </div>
                        )}

                        {selectedWall && (
                          <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-amber-200/70 dark:border-amber-500/20">
                            <label className="block">
                              <span className="text-[10px] font-semibold text-amber-900/80 dark:text-amber-300/90">
                                Height (m)
                              </span>
                              <input
                                type="number"
                                min="0.5"
                                max="8"
                                step="0.1"
                                value={selectedWall.height ?? 3.0}
                                onChange={(e) => {
                                  const h = Math.max(0.5, Math.min(8, Number(e.target.value) || 3))
                                  onUpdateWall(selectedWall.id, { height: h })
                                }}
                                className="mt-1 w-full rounded-md border border-amber-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
                              />
                            </label>
                            <label className="block">
                              <span className="text-[10px] font-semibold text-amber-900/80 dark:text-amber-300/90">
                                Thickness (cm)
                              </span>
                              <input
                                type="number"
                                min="4"
                                max="80"
                                step="2"
                                value={Math.round((selectedWall.thickness ?? 0.16) * 100)}
                                onChange={(e) => {
                                  const cm = Math.max(4, Math.min(80, Number(e.target.value) || 16))
                                  onUpdateWall(selectedWall.id, { thickness: cm / 100 })
                                }}
                                className="mt-1 w-full rounded-md border border-amber-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 2-Tab Switcher */}
                    <div className="grid grid-cols-2 gap-1.5">
                      {SURFACE_TABS.map((tab) => {
                        const isTabActive = surfaceTab === tab.id
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setSurfaceTab(tab.id)}
                            className={`rounded-lg border py-1.5 text-xs font-semibold transition cursor-pointer ${
                              isTabActive
                                ? 'border-amber-400 dark:border-amber-500/70 bg-amber-50/90 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 shadow-2xs'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700 hover:text-slate-950 dark:hover:text-white'
                            }`}
                          >
                            {tab.label}
                          </button>
                        )
                      })}
                    </div>

                    {/* Quick selector chips for drawn Sub-Floors or Walls in this space */}
                    {surfaceTab === 'floor' && subFloors.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectElement && onSelectElement(null)}
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition cursor-pointer ${
                            !selectedSubFloor
                              ? 'border-amber-400 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          Main floor
                        </button>
                        {subFloors.map((sf) => (
                          <button
                            key={sf.id}
                            type="button"
                            onClick={() =>
                              onSelectElement && onSelectElement({ type: 'subfloor', id: sf.id })
                            }
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition cursor-pointer ${
                              selectedSubFloor?.id === sf.id
                                ? 'border-amber-400 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {sf.name}
                          </button>
                        ))}
                      </div>
                    )}

                    {surfaceTab === 'wall' && walls.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {walls.map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() =>
                              onSelectElement && onSelectElement({ type: 'wall', id: w.id })
                            }
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition cursor-pointer ${
                              selectedWall?.id === w.id
                                ? 'border-amber-400 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            {w.name}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Tab Content */}
                    {(() => {
                      const activeFloorId = activeFloorMat?.id
                      const activeWallId = selectedWall ? selectedWall.material : null

                      const renderPill = (mat, isActive, onSelect, disabled = false) => (
                        <button
                          key={mat.id}
                          type="button"
                          title={disabled ? 'Draw and select a wall first' : mat.name}
                          disabled={disabled}
                          onClick={onSelect}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                            disabled
                              ? 'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/70 dark:bg-slate-900/40 text-slate-400 dark:text-slate-600 cursor-not-allowed opacity-60'
                              : isActive
                                ? 'border-amber-400 dark:border-amber-500 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 shadow-2xs cursor-pointer'
                                : 'border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700 hover:text-slate-950 dark:hover:text-white cursor-pointer'
                          }`}
                        >
                          <span
                            className="h-3 w-3 shrink-0 rounded-full border border-slate-400/40 dark:border-white/25"
                            style={getMaterialSwatchStyle(mat)}
                          />
                          <span className="whitespace-nowrap">{mat.shortName}</span>
                        </button>
                      )

                      if (surfaceTab === 'floor') {
                        return (
                          <div className="space-y-2.5 max-h-48 overflow-y-auto pr-0.5">
                            {FLOOR_MATERIAL_GROUPS.map((group) => (
                              <div key={group.id} className="space-y-1.5">
                                <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                                  {group.label}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {group.materials.map((mat) =>
                                    renderPill(mat, activeFloorId === mat.id, () =>
                                      selectedSubFloor
                                        ? onUpdateSubFloor(selectedSubFloor.id, {
                                            material: mat.id,
                                          })
                                        : onUpdateSpaceProps({ floorMaterial: mat.id })
                                    )
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )
                      }

                      return (
                        <div className="space-y-2.5 max-h-48 overflow-y-auto pr-0.5">
                          {!selectedWall && (
                            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-900/60 px-2.5 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                              {walls.length === 0
                                ? 'Click Draw wall on the canvas first, then select a wall to apply a finish.'
                                : 'Select a wall above, or click one in the view, to apply a finish.'}
                            </div>
                          )}
                          {WALL_MATERIAL_GROUPS.map((group) => (
                            <div key={group.id} className="space-y-1.5">
                              <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                                {group.label}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {group.materials.map((mat) =>
                                  renderPill(
                                    mat,
                                    activeWallId === mat.id,
                                    () => {
                                      if (selectedWall) {
                                        onUpdateWall(selectedWall.id, { material: mat.id })
                                      }
                                    },
                                    !selectedWall
                                  )
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )
                    })()}
                    </div>
                  </div>
                </div>
              </section>
            )
          })()}

        {/* 3. Products in this space Container */}
        <section
          className={`flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-xs transition-all duration-200 hover:border-emerald-300/90 dark:hover:border-emerald-500/50 hover:shadow-md hover:shadow-emerald-500/10 ${
            productsOpen ? 'flex-1 min-h-[260px]' : 'shrink-0'
          }`}
        >
          <button
            type="button"
            onClick={() => setProductsOpen((v) => !v)}
            aria-expanded={productsOpen}
            className={`group flex w-full shrink-0 items-center justify-between gap-2 border-l-2 border-l-emerald-500/80 bg-slate-50/90 dark:bg-slate-900/90 hover:bg-emerald-50/65 dark:hover:bg-emerald-500/10 pl-2.5 pr-3 py-2 text-left transition-all duration-200 cursor-pointer ${
              productsOpen ? 'border-b border-slate-200/80 dark:border-slate-800' : ''
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 transition-colors duration-200 group-hover:bg-emerald-500 group-hover:text-white dark:group-hover:text-slate-950">
                <Box className="h-3 w-3" />
              </span>
              <span className="truncate text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 transition-colors duration-200 group-hover:text-emerald-900 dark:group-hover:text-emerald-200">
                Products in this space
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="rounded-md bg-emerald-500/10 dark:bg-emerald-500/15 border border-emerald-300/60 dark:border-emerald-500/30 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 transition-colors group-hover:border-emerald-400/80 dark:group-hover:border-emerald-400/50">
                {activeSpace.items?.length || 0} pcs
                {activeSpace.multiplier > 1
                  ? ` · ${((activeSpace.items?.length || 0) * activeSpace.multiplier).toLocaleString()}`
                  : ''}
              </span>
              <span className="flex h-5 w-5 items-center justify-center rounded-md transition-colors duration-200 group-hover:bg-emerald-100/90 dark:group-hover:bg-emerald-500/20">
                <ChevronDown
                  className={`h-3.5 w-3.5 text-slate-400 dark:text-slate-500 transition-all duration-200 group-hover:text-emerald-700 dark:group-hover:text-emerald-300 ${
                    productsOpen ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </span>
          </button>

          {productsOpen && (
            <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
              <div className="shrink-0 px-2.5 pt-2 pb-1.5">
                <div
                  className="grid grid-cols-2 rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5"
                  role="tablist"
                  aria-label="Products"
                >
                  {[
                    ['placed', `In this space (${activeSpace.items?.length || 0})`],
                    ['library', 'Add products'],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={productView === id}
                      onClick={() => {
                        setProductTab(id)
                        if (id === 'library') setFloorWallOpen(false)
                      }}
                      className={`flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-semibold transition cursor-pointer ${
                        productView === id
                          ? 'bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-sm'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {id === 'library' && <Plus className="h-3 w-3" />}
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {productView === 'library' ? (
                <ProductLibrary currency={currency} onAddProduct={onAddProduct} />
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3">
                  {groupedProducts.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-4 text-center text-xs text-slate-500">
                      No furniture placed yet. Open{' '}
                      <button
                        type="button"
                        onClick={() => setProductTab('library')}
                        className="font-semibold text-amber-600 dark:text-amber-300 hover:underline cursor-pointer"
                      >
                        Add products
                      </button>{' '}
                      to compose this space.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {groupedProducts.map((group) => {
                        if (!group.product) return null
                        const isSelectedGroup =
                          selectedItem?.productId === group.productId &&
                          selectedFinishLabel === group.finishLabel
                        const unitPrice = group.product.unitPrice ?? 0
                        const productCurrency = group.product.currencySymbol
                          ? {
                              cur_symbol: group.product.currencySymbol,
                              cur_code: group.product.currencyCode,
                            }
                          : currency
                        const totalQty = group.count * (activeSpace.multiplier || 1)
                        return (
                          <button
                            key={group.key}
                            onClick={() => onSelectItem(group.firstInstanceId)}
                            className={`w-full rounded-xl border p-2.5 text-left transition cursor-pointer ${
                              isSelectedGroup
                                ? 'border-amber-400 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-500/10'
                                : 'border-slate-200 dark:border-slate-800/90 bg-slate-50/70 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2.5 min-w-0">
                                <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shadow-2xs">
                                  {group.product.featuredImage ? (
                                    <img
                                      src={group.product.featuredImage}
                                      alt={group.product.name}
                                      loading="lazy"
                                      className="h-full w-full object-contain"
                                    />
                                  ) : (
                                    <Box className="h-4 w-4 text-slate-400 dark:text-slate-600" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                                    {group.product.name}
                                  </div>
                                  <div className="mt-0.5 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400 break-words">
                                    <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                                      {group.product.sku}
                                    </span>{' '}
                                    · <span>{group.finishLabel}</span>
                                  </div>
                                </div>
                              </div>
                              <span className="rounded-md bg-slate-200/80 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 shrink-0">
                                {group.count}×
                              </span>
                            </div>
                            <div className="mt-2 flex items-center justify-between border-t border-slate-200/70 dark:border-slate-800/70 pt-1.5 text-[10px]">
                              <span className="text-slate-500 dark:text-slate-400">
                                {formatCurrency(unitPrice, productCurrency)}/pc
                              </span>
                              <div className="flex items-center gap-2">
                                {activeSpace.multiplier > 1 && (
                                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                                    = {totalQty.toLocaleString()} pcs
                                  </span>
                                )}
                                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                  {formatCurrency(totalQty * unitPrice, productCurrency)}
                                </span>
                              </div>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </aside>
  )
}
