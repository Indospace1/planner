import React from 'react'
import { Copy, Layers, RotateCw, Trash2, X } from 'lucide-react'

// Card in the top-right of the 3D view for a multi-selection (2+ products), adapted from 2d_floorplan's
// multi-selection panel: what is selected, group rotate, duplicate and delete. Sits where SelectedProductCard does.
//   items        the selected placed items
//   productsMap  productId -> product, for names
//   onRotate(angle)   turns the group around its middle, radians (positive = counter-clockwise from above)
export default function SelectedGroupCard({ items, productsMap, onRotate, onDuplicate, onDelete, onClose }) {
  const counts = new Map()
  for (const it of items) {
    const name = productsMap[it.productId]?.name || it.productId
    counts.set(name, (counts.get(name) || 0) + 1)
  }
  const btn =
    'flex shrink-0 items-center justify-center gap-0.5 rounded-lg border border-emerald-200/80 dark:border-slate-700 bg-white/90 dark:bg-slate-800/80 hover:bg-emerald-100/60 dark:hover:bg-slate-700 px-1.5 py-1 text-[10.5px] font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400'

  return (
    <div className="absolute top-14 right-2 z-10 w-64 rounded-2xl border border-emerald-300/90 dark:border-emerald-500/45 bg-emerald-50/95 dark:bg-slate-900/95 backdrop-blur-md p-2.5 shadow-lg dark:shadow-2xl">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500 text-white dark:text-slate-950">
            <Layers className="h-3.5 w-3.5" />
          </div>
          <div className="text-xs font-bold text-slate-900 dark:text-white">{items.length} products selected</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Deselect (Esc)"
          aria-label="Deselect products"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-emerald-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      <ul className="mt-2 max-h-28 space-y-0.5 overflow-y-auto text-[11px]">
        {[...counts].map(([name, n]) => (
          <li key={name} className="flex items-center justify-between gap-2">
            <span className="truncate text-slate-700 dark:text-slate-200">{name}</span>
            <span className="shrink-0 font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">× {n}</span>
          </li>
        ))}
      </ul>

      <div className="mt-2 flex items-center gap-1 border-t border-emerald-200/70 dark:border-emerald-500/20 pt-2">
        {/* Same sense as the single-product buttons: +45° / +90° counter-clockwise from above. */}
        {[45, 90].map((deg) => (
          <button key={deg} type="button" className={btn} title={`Rotate group ${deg}°`} onClick={() => onRotate((deg * Math.PI) / 180)}>
            <RotateCw className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400" />+{deg}°
          </button>
        ))}
        <button type="button" className={btn} title="Duplicate group (Ctrl+D)" onClick={onDuplicate}>
          <Copy className="h-3 w-3" /> Duplicate
        </button>
        <button
          type="button"
          onClick={onDelete}
          title="Delete selected products (Del)"
          className="ml-auto inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 px-1.5 py-1 text-[10.5px] font-semibold text-rose-600 dark:text-rose-300 transition cursor-pointer"
        >
          <Trash2 className="h-3 w-3" /> {items.length}
        </button>
      </div>

      <p className="mt-1.5 text-[10px] leading-snug text-emerald-800/75 dark:text-slate-400">
        Drag any selected product to move the group · Shift+click adds or removes · Shift+drag on the floor selects an area
      </p>
    </div>
  )
}
