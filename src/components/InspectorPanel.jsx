import React, { useEffect, useMemo, useState } from 'react'
import {
  Box,
  BrickWall,
  ChevronDown,
  Layers,
  LayoutGrid,
  Pencil,
  PenTool,
  Plus,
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
import { variantEntriesOf } from './SwatchPopup'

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
  onUpdateSpaceProps,
  onUpdateSubFloor,
  onDeleteSubFloor,
  onUpdateWall,
  onDeleteWall,
  onOpenEditSpace,
  openLibrarySignal,
  surfaceSignal,
  onStartDraw,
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
        const swatches = product
          ? variantEntriesOf(product)
              .map(({ key: optKey, option }) => {
                const swatch = resolvedSwatches?.[optKey] || option.swatches?.[0]
                if (!swatch) return null
                const display = getSwatchDisplay(swatch)
                const title =
                  option?.name?.trim() || (optKey === 'option1' ? 'Finish' : 'Secondary finish')
                const label = `${title}: ${swatch.code ? `${swatch.code} · ` : ''}${swatch.name}`
                return {
                  key: optKey,
                  label,
                  color: display.color,
                  imageUrl: display.imageUrl,
                }
              })
              .filter(Boolean)
          : []

        map.set(key, {
          key,
          productId: item.productId,
          product,
          finishLabel,
          swatches,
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

  const [surfaceTab, setSurfaceTab] = useState('floor')
  // Products tab: 'placed' (what is in the space) or 'library' (Triconville catalog, like 2d_floorplan).
  // Until the user picks one, an empty space opens on the library.
  const [productTab, setProductTab] = useState(null)

  // Collapsible right-sidebar sections
  const [floorWallOpen, setFloorWallOpen] = useState(true)
  const [productsOpen, setProductsOpen] = useState(true)
  const [hoveredMat, setHoveredMat] = useState(null) // { name, x, y } | null

  useEffect(() => {
    if (openLibrarySignal > 0) {
      setProductTab('library')
      setProductsOpen(true)
      setFloorWallOpen(false)
    }
  }, [openLibrarySignal])

  useEffect(() => {
    if (surfaceSignal?.seq > 0 && surfaceSignal?.tab) {
      setSurfaceTab(surfaceSignal.tab)
      setFloorWallOpen(true)
      if (surfaceSignal.tab === 'wall' && !selectedElement && activeSpace?.walls?.length > 0) {
        onSelectElement?.({ type: 'wall', id: activeSpace.walls[0].id })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceSignal])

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

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-slate-200 dark:border-slate-800/90 bg-white dark:bg-slate-950/90 overflow-hidden transition-colors duration-200 ease-out">

      {/* Right-sidebar collapsible sections: Selected Space, Floor & Wall, Products in this space */}
      <div className="flex flex-1 min-h-0 flex-col gap-2.5 p-3 overflow-y-auto">
        {/* 1. Selected Space Card (static) */}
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
              <section className="shrink-0 overflow-hidden rounded-2xl border border-amber-300/90 dark:border-amber-500/40 bg-amber-50/55 dark:bg-amber-500/10 p-3 shadow-xs transition-all duration-200 hover:border-amber-400 dark:hover:border-amber-400/70 hover:shadow-md hover:shadow-amber-500/10">
                {/* Space Identity */}
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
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
                  {onOpenEditSpace && (
                    <button
                      type="button"
                      onClick={() => onOpenEditSpace(activeSpace)}
                      title={`Edit ${activeSpace.name}`}
                      aria-label={`Edit ${activeSpace.name}`}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-200/80 dark:border-amber-500/30 bg-white/80 dark:bg-slate-900/80 text-amber-700 dark:text-amber-300 hover:border-amber-400 hover:bg-amber-500 hover:text-white dark:hover:text-slate-950 transition shadow-2xs cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Space Metadata Pills */}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-600 dark:text-slate-300">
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
                  {activeSpace.multiplier > 1 && (
                    <span className="inline-flex items-center rounded-md bg-amber-500/15 dark:bg-amber-500/25 border border-amber-400/60 dark:border-amber-500/40 px-2 py-0.5 font-bold text-amber-900 dark:text-amber-200">
                      ×{activeSpace.multiplier} Units
                    </span>
                  )}
                  {activeSpace.floorPolygon && (
                    <span className="inline-flex items-center rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                      Custom floor
                    </span>
                  )}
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
                    <div className="p-2.5">
                    {/* Connected Tab Header: Floor | Wall */}
                    <div className="grid grid-cols-2 gap-1" role="tablist" aria-label="Surface type">
                      {SURFACE_TABS.map((tab) => {
                        const isTabActive = surfaceTab === tab.id
                        const TabIcon = tab.id === 'wall' ? BrickWall : Layers
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={isTabActive}
                            onClick={() => {
                              setSurfaceTab(tab.id)
                              if (tab.id === 'wall' && !selectedWall && walls.length > 0) {
                                onSelectElement?.({ type: 'wall', id: walls[0].id })
                              }
                            }}
                            className={`relative flex items-center justify-center gap-1.5 rounded-t-xl py-1.5 text-[11px] font-bold transition cursor-pointer ${
                              isTabActive
                                ? 'z-10 -mb-px border-x border-t-2 border-x-amber-300/80 border-t-amber-500 dark:border-x-amber-500/40 dark:border-t-amber-400 bg-amber-50/70 dark:bg-slate-900 text-amber-900 dark:text-amber-200'
                                : 'border border-transparent bg-slate-100/75 dark:bg-slate-900/45 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            <TabIcon
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isTabActive
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            />
                            <span>{tab.label}</span>
                          </button>
                        )
                      })}
                    </div>

                    {/* Connected Child Container for Active Tab */}
                    <div
                      role="tabpanel"
                      className={`rounded-b-xl border border-amber-300/80 dark:border-amber-500/40 bg-amber-50/40 dark:bg-slate-900/80 p-2.5 space-y-2.5 ${
                        surfaceTab === 'floor' ? 'rounded-tr-xl' : 'rounded-tl-xl'
                      }`}
                    >
                    {/* Draw shortcut + dropdown selector for drawn Sub-Floors or Walls in this space */}
                    {surfaceTab === 'floor' && (
                      <div className={subFloors.length > 0 ? 'grid grid-cols-[1fr_3fr] gap-1.5' : ''}>
                        <button
                          type="button"
                          onClick={() => onStartDraw?.('subfloor')}
                          className="flex w-full items-center justify-center gap-1 rounded-lg border border-amber-300/80 dark:border-amber-500/40 bg-white dark:bg-slate-950 hover:bg-amber-50 dark:hover:bg-amber-500/15 hover:border-amber-400 dark:hover:border-amber-400/60 py-1.5 px-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 transition cursor-pointer shadow-2xs"
                          title="Draw a floor or deck on this space"
                        >
                          <PenTool className="h-3 w-3 shrink-0" />
                          <span className="truncate">Floor</span>
                        </button>
                        {subFloors.length > 0 && (
                          <div className="relative min-w-0">
                            <select
                              aria-label="Select floor to edit"
                              value={selectedSubFloor?.id || ''}
                              onChange={(e) => {
                                const id = e.target.value
                                onSelectElement?.(id ? { type: 'subfloor', id } : null)
                              }}
                              className="w-full appearance-none rounded-lg border border-amber-300/80 dark:border-amber-500/40 bg-white dark:bg-slate-950 py-1.5 pl-2.5 pr-7 text-[11px] font-semibold text-slate-800 dark:text-slate-100 focus:border-amber-500 focus:outline-none cursor-pointer shadow-2xs truncate"
                            >
                              <option value="">Main floor ({subFloors.length + 1} floors)</option>
                              {subFloors.map((sf) => (
                                <option key={sf.id} value={sf.id}>
                                  {sf.name}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-amber-700 dark:text-amber-300" />
                          </div>
                        )}
                      </div>
                    )}

                    {surfaceTab === 'wall' && (
                      <div className={walls.length > 0 ? 'grid grid-cols-[1fr_3fr] gap-1.5' : ''}>
                        <button
                          type="button"
                          onClick={() => onStartDraw?.('wall')}
                          className="flex w-full items-center justify-center gap-1 rounded-lg border border-amber-300/80 dark:border-amber-500/40 bg-white dark:bg-slate-950 hover:bg-amber-50 dark:hover:bg-amber-500/15 hover:border-amber-400 dark:hover:border-amber-400/60 py-1.5 px-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 transition cursor-pointer shadow-2xs"
                          title="Draw partition or curtain walls on this space"
                        >
                          <PenTool className="h-3 w-3 shrink-0" />
                          <span className="truncate">Wall</span>
                        </button>
                        {walls.length > 0 && (
                          <div className="relative min-w-0">
                            <select
                              aria-label="Select wall to edit"
                              value={selectedWall?.id || ''}
                              onChange={(e) => {
                                const id = e.target.value
                                onSelectElement?.(id ? { type: 'wall', id } : null)
                              }}
                              className="w-full appearance-none rounded-lg border border-amber-300/80 dark:border-amber-500/40 bg-white dark:bg-slate-950 py-1.5 pl-2.5 pr-7 text-[11px] font-semibold text-slate-800 dark:text-slate-100 focus:border-amber-500 focus:outline-none cursor-pointer shadow-2xs truncate"
                            >
                              {!selectedWall && (
                                <option value="">Select wall ({walls.length} walls)</option>
                              )}
                              {walls.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.name}
                                  {walls.length > 1 ? '' : ' (1 wall)'}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-amber-700 dark:text-amber-300" />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Tab Content */}
                    {(() => {
                      const activeFloorId = activeFloorMat?.id
                      const activeWallId = selectedWall ? selectedWall.material : null

                      const showTooltip = (e, name) => {
                        const rect = e.currentTarget.getBoundingClientRect()
                        setHoveredMat({ name, x: rect.left + rect.width / 2, y: rect.top - 6 })
                      }

                      const renderSwatch = (mat, isActive, onSelect, disabled = false) => (
                        <button
                          key={mat.id}
                          type="button"
                          aria-label={mat.name}
                          aria-pressed={isActive}
                          disabled={disabled}
                          onClick={onSelect}
                          onMouseEnter={(e) =>
                            showTooltip(e, disabled ? 'Select a wall first' : mat.name)
                          }
                          onMouseLeave={() => setHoveredMat(null)}
                          onFocus={(e) =>
                            showTooltip(e, disabled ? 'Select a wall first' : mat.name)
                          }
                          onBlur={() => setHoveredMat(null)}
                          className={`relative h-7 w-7 shrink-0 rounded-lg border transition-all ${
                            disabled
                              ? 'border-slate-200/70 dark:border-slate-800/70 cursor-not-allowed opacity-45'
                              : isActive
                                ? 'border-amber-500 ring-2 ring-amber-400/45 scale-105 shadow-xs cursor-pointer'
                                : 'border-slate-300/80 dark:border-slate-700 hover:border-amber-400 hover:scale-105 hover:shadow-xs cursor-pointer'
                          }`}
                          style={getMaterialSwatchStyle(mat)}
                        />
                      )

                      const renderGroupHeader = (group) => (
                        <div className="text-[10.5px] font-semibold text-slate-700 dark:text-slate-300">
                          {group.label}
                        </div>
                      )

                      if (surfaceTab === 'floor') {
                        return (
                          <div
                            onScroll={() => setHoveredMat(null)}
                            className="space-y-2.5 max-h-48 overflow-y-auto p-0.5"
                          >
                            {FLOOR_MATERIAL_GROUPS.map((group) => (
                              <div key={group.id} className="space-y-1.5">
                                {renderGroupHeader(group)}
                                <div className="flex flex-wrap gap-1.5">
                                  {group.materials.map((mat) =>
                                    renderSwatch(mat, activeFloorId === mat.id, () =>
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
                        <div
                          onScroll={() => setHoveredMat(null)}
                          className="space-y-2.5 max-h-48 overflow-y-auto p-0.5"
                        >
                          {!selectedWall && (
                            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-900/60 px-2.5 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                              {walls.length === 0
                                ? 'Click Wall on the canvas first, then select a wall to apply a finish.'
                                : 'Select a wall from the dropdown above, or click one in the view.'}
                            </div>
                          )}
                          {WALL_MATERIAL_GROUPS.map((group) => (
                            <div key={group.id} className="space-y-1.5">
                              {renderGroupHeader(group)}
                              <div className="flex flex-wrap gap-1.5">
                                {group.materials.map((mat) =>
                                  renderSwatch(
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
                Products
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
            <div className="flex flex-1 min-h-0 flex-col overflow-hidden p-2.5">
              {/* Connected Tab Header: In this Space | + Products */}
              <div
                className="grid shrink-0 grid-cols-2 gap-1"
                role="tablist"
                aria-label="Products"
              >
                {[
                  ['placed', `Space Items (${activeSpace.items?.length || 0})`],
                  ['library', 'Products'],
                ].map(([id, label]) => {
                  const isTabActive = productView === id
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={isTabActive}
                      onClick={() => {
                        setProductTab(id)
                        if (id === 'library') setFloorWallOpen(false)
                      }}
                      className={`relative flex items-center justify-center gap-1 rounded-t-xl px-2 py-1.5 text-[10.5px] font-bold transition cursor-pointer ${
                        isTabActive
                          ? 'z-10 -mb-px border-x border-t-2 border-x-emerald-300/80 border-t-emerald-500 dark:border-x-emerald-500/40 dark:border-t-emerald-400 bg-emerald-50/70 dark:bg-slate-900 text-emerald-900 dark:text-emerald-200'
                          : 'border border-transparent bg-slate-100/75 dark:bg-slate-900/45 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {id === 'library' ? (
                        <Plus
                          className={`h-3 w-3 shrink-0 ${
                            isTabActive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        />
                      ) : (
                        <Box
                          className={`h-3 w-3 shrink-0 ${
                            isTabActive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        />
                      )}
                      <span className="truncate">{label}</span>
                    </button>
                  )
                })}
              </div>

              {/* Connected Child Container for Active Tab */}
              <div
                role="tabpanel"
                className={`flex flex-1 min-h-0 flex-col overflow-hidden rounded-b-xl border border-emerald-300/80 dark:border-emerald-500/40 bg-emerald-50/35 dark:bg-slate-900/80 pt-2 ${
                  productView === 'placed' ? 'rounded-tr-xl' : 'rounded-tl-xl'
                }`}
              >
              {productView === 'library' ? (
                <ProductLibrary currency={currency} onAddProduct={onAddProduct} />
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-2.5">
                  {groupedProducts.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-4 text-center text-xs text-slate-500">
                      No furniture placed yet. Open{' '}
                      <button
                        type="button"
                        onClick={() => setProductTab('library')}
                        className="font-semibold text-emerald-600 dark:text-emerald-300 hover:underline cursor-pointer"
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
                                ? 'border-emerald-400 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-500/10'
                                : 'border-slate-200 dark:border-slate-800/90 bg-slate-50/70 dark:bg-slate-900/50 hover:border-emerald-300/80 dark:hover:border-emerald-500/40'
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
                                  <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300 truncate">
                                      {group.product.sku}
                                    </span>
                                    {group.swatches.length > 0 && (
                                      <span className="flex shrink-0 items-center gap-1">
                                        {group.swatches.map((sw) => (
                                          <span
                                            key={sw.key}
                                            title={sw.label}
                                            aria-label={sw.label}
                                            className="inline-block h-3.5 w-3.5 overflow-hidden rounded border border-slate-300 dark:border-slate-600"
                                            style={{ backgroundColor: sw.color }}
                                          >
                                            {sw.imageUrl && (
                                              <img
                                                src={sw.imageUrl}
                                                alt=""
                                                loading="lazy"
                                                className="h-full w-full object-cover"
                                              />
                                            )}
                                          </span>
                                        ))}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <span className="rounded-md bg-emerald-500/10 dark:bg-emerald-500/15 border border-emerald-300/50 dark:border-emerald-500/30 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                                {group.count}×
                              </span>
                            </div>
                            <div className="mt-2 flex items-center justify-between border-t border-slate-200/70 dark:border-slate-800/70 pt-1.5 text-[10px]">
                              <span className="text-slate-500 dark:text-slate-400">
                                {formatCurrency(unitPrice, productCurrency)}/pc
                              </span>
                              <div className="flex items-center gap-2">
                                {activeSpace.multiplier > 1 && (
                                  <span className="font-semibold text-emerald-700/80 dark:text-emerald-300/80">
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
            </div>
          )}
        </section>
      </div>

      {hoveredMat && (
        <div
          role="tooltip"
          style={{ left: hoveredMat.x, top: hoveredMat.y }}
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-100 px-2 py-1 text-[10.5px] font-semibold text-white dark:text-slate-900 shadow-lg"
        >
          {hoveredMat.name}
          <span
            aria-hidden="true"
            className="absolute left-1/2 top-full -translate-x-1/2 border-4 border-transparent border-t-slate-900 dark:border-t-slate-100"
          />
        </div>
      )}
    </aside>
  )
}
