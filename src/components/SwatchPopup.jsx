import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Palette, RotateCcw, X } from 'lucide-react'
import { getSwatchDisplay } from '../utils/materialUtils'

// Right-click finish picker for a placed product (like 2d_floorplan's swatch pop-up).
// Same data and actions as the inspector's "3D Material Swatches": product.variants options with swatches.

export function variantEntriesOf(product) {
  if (!product?.variants) return []
  return Object.keys(product.variants)
    .filter((key) => key !== 'optionHide')
    .map((key) => ({ key, option: product.variants[key] }))
    .filter(({ option }) => Array.isArray(option?.swatches) && option.swatches.length > 0)
}

const optionTitle = (key, option) =>
  option.name?.trim() ? option.name : key === 'option1' ? 'Finish' : 'Secondary finish'

// placement: 'cursor' opens down-right of (x, y), like a context menu; 'above' puts the pop-up's bottom-right
// corner at (x, y), for opening from a button; 'beside' opens right of x, or left of xAlt when it does not fit
// on the right (x and xAlt are the two sides of a product on screen). Clicks on elements marked data-swatch-anchor do not close it,
// so the button that opened it can toggle it.
export default function SwatchPopup({ x, y, xAlt, placement = 'cursor', item, product, onChange, onReset, onApplyAll, onClose }) {
  const ref = useRef(null)
  const [pos, setPos] = useState({ left: x, top: y })
  const [hover, setHover] = useState(null) // swatch under the pointer, named in the footer
  const entries = useMemo(() => variantEntriesOf(product), [product])

  // Keep the pop-up inside its container.
  useLayoutEffect(() => {
    const el = ref.current
    const box = el?.offsetParent?.getBoundingClientRect()
    if (!el || !box) return
    const w = el.offsetWidth, h = el.offsetHeight
    const left =
      placement === 'above' ? x - w
      : placement === 'beside' && x + w > box.width - 8 && xAlt != null && xAlt - w >= 8 ? xAlt - w
      : x
    const top = placement === 'above' ? y - h : y
    setPos({
      left: Math.max(8, Math.min(left, box.width - w - 8)),
      top: Math.max(8, Math.min(top, box.height - h - 8)),
    })
  }, [x, y, xAlt, placement, entries.length])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    const onDown = (e) => { if (!ref.current?.contains(e.target) && !e.target.closest?.('[data-swatch-anchor]')) onClose() }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }, [onClose])

  if (!item || !product) return null

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`Finishes for ${product.name}`}
      className="absolute z-30 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/98 dark:bg-slate-900/98 shadow-2xl backdrop-blur-md"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Palette className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{product.name}</span>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-white cursor-pointer">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="max-h-72 space-y-2.5 overflow-y-auto px-3 py-2.5">
        {!product.isConfiguratorLoaded && !entries.length ? (
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500" /> Loading finishes…
          </div>
        ) : !entries.length ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">This product has one standard finish.</p>
        ) : (
          entries.map(({ key, option }) => {
            const active = item.swatches?.[key] || option.swatches[0]
            return (
              <div key={key}>
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">{optionTitle(key, option)}</span>
                  <span className="truncate text-[10px] text-slate-500 dark:text-slate-400">{active?.name}</span>
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {option.swatches.map((sw, i) => {
                    const d = getSwatchDisplay(sw)
                    const on = active && active.code === sw.code && active.name === sw.name
                    return (
                      <button
                        key={`${sw.code || i}-${i}`}
                        type="button"
                        title={`${sw.code ? `${sw.code} – ` : ''}${sw.name}`}
                        aria-label={sw.name}
                        aria-pressed={on}
                        onClick={() => onChange(item.instanceId, key, sw)}
                        onMouseEnter={() => setHover(sw)}
                        onMouseLeave={() => setHover(null)}
                        className={`relative aspect-square overflow-hidden rounded-md border transition cursor-pointer ${
                          on ? 'border-amber-500 ring-2 ring-amber-400/60' : 'border-slate-300 dark:border-slate-700 hover:scale-110'
                        }`}
                        style={{ backgroundColor: d.color }}
                      >
                        {d.imageUrl && <img src={d.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })
        )}
      </div>

      {entries.length > 0 && (
        <div className="space-y-1.5 border-t border-slate-200 dark:border-slate-800 px-3 py-2">
          <div className="h-3.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
            {hover ? `${hover.code ? `${hover.code} – ` : ''}${hover.name}` : ''}
          </div>
          <div className="flex gap-1.5">
            {onApplyAll && (
              <button
                type="button"
                onClick={() => onApplyAll(item.productId, item.swatches)}
                className="flex-1 rounded-lg bg-amber-50 dark:bg-slate-800 border border-amber-200 dark:border-transparent px-2 py-1 text-[10.5px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                Apply to all in space
              </button>
            )}
            {onReset && (
              <button
                type="button"
                onClick={() => onReset(item.instanceId)}
                title="Reset finish"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-white transition cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
