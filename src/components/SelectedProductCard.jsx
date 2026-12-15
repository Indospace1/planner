import React, { useEffect, useState } from 'react'
import { Box, Copy, Palette, RotateCw, Trash2, X } from 'lucide-react'
import { getResolvedSwatchesForItem, getSwatchDisplay } from '../utils/materialUtils'
import { formatCurrency } from '../services/authService'
import { variantEntriesOf } from './SwatchPopup'
import { DraftNumberInput } from './SelectedElementCard'

const FADE_MS = 200

const optionTitle = (key, option) =>
  option?.name?.trim() ? option.name : key === 'option1' ? 'Finish' : 'Secondary finish'

// Card in the top-right of the 3D view (below Add Product): the selected product, chips of its current materials, a Configure
// button that opens the finish pop-up (same as right-click), and rotate buttons.
// Fades in when a product is selected and out when it is deselected; the last selection stays rendered while it
// fades out. Only the controls take the pointer, so the rest of the card never blocks the canvas.
//   onRotate(instanceId, rotation)  sets the item's rotation in radians
//   onConfigure(instanceId, rect)   opens or closes the finish pop-up; rect is the Configure button's client rect
//   configuring                     the pop-up is open for this item
//   onDuplicate(instanceId)         places a copy of the item
//   onLift(instanceId, meters)      pillows only: height above the floor, so they can sit on a sofa
export default function SelectedProductCard({
  item,
  product,
  currency,
  hidden = false,
  onRotate,
  onConfigure,
  configuring = false,
  onDuplicate,
  onLift,
  onDelete,
  onClose,
}) {
  const open = Boolean(item && product) && !hidden
  const [shown, setShown] = useState(open ? { item, product } : null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (open) {
      setShown({ item, product })
      const raf = requestAnimationFrame(() => setVisible(true))
      return () => cancelAnimationFrame(raf)
    }
    setVisible(false)
    const t = setTimeout(() => setShown(null), FADE_MS)
    return () => clearTimeout(t)
  }, [open, item, product])

  if (!shown) return null
  const { item: it, product: pr } = shown
  const resolved = getResolvedSwatchesForItem(it, pr) || {}
  const finishes = variantEntriesOf(pr)
    .map(({ key, option }) => ({ key, title: optionTitle(key, option), swatch: resolved[key] || option.swatches[0] }))
    .filter((f) => f.swatch)
  const interactive = visible ? 'pointer-events-auto' : 'pointer-events-none'
  const tab = visible ? 0 : -1
  // The pop-up always opens above the Configure button, whichever control was clicked.
  const configure = (e) => {
    const btn = e.currentTarget.closest('[data-configure-root]')?.querySelector('[data-configure-button]') || e.currentTarget
    onConfigure?.(it.instanceId, btn.getBoundingClientRect())
  }

  const hasConfigure = finishes.length > 0 && Boolean(onConfigure)
  const hasActions = hasConfigure || Boolean(onRotate || onDuplicate)

  return (
    <div
      data-configure-root
      style={{ transitionDuration: `${FADE_MS}ms` }}
      className={`pointer-events-none absolute top-14 right-2 z-10 w-fit min-w-[230px] max-w-[300px] rounded-2xl border border-emerald-300/90 dark:border-emerald-500/45 bg-emerald-50/95 dark:bg-slate-900/95 backdrop-blur-md p-2.5 shadow-lg dark:shadow-2xl transition-[opacity,transform] ease-out motion-reduce:transition-none ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
      }`}
    >
      {/* Product, with its current materials as small chips on the right */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-emerald-200/80 dark:border-emerald-500/30 bg-white dark:bg-slate-950 p-0.5">
          {pr.featuredImage ? (
            <img src={pr.featuredImage} alt="" className="h-full w-full object-contain" />
          ) : (
            <Box className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <div className="min-w-0 text-[10px] font-semibold tracking-wide text-emerald-700 dark:text-emerald-300 truncate">{pr.sku}</div>
              {finishes.length > 0 && (
                <div className={`flex shrink-0 items-center gap-1 ${interactive}`}>
                  {finishes.map(({ key, title, swatch }) => {
                    const display = getSwatchDisplay(swatch)
                    const label = `${title}: ${swatch.code ? `${swatch.code} · ` : ''}${swatch.name}`
                    return (
                      <button
                        key={key}
                        type="button"
                        tabIndex={tab}
                        data-swatch-anchor
                        onClick={configure}
                        title={label}
                        aria-label={label}
                        className="h-3.5 w-3.5 overflow-hidden rounded border border-emerald-300/80 dark:border-slate-600 transition hover:scale-110 hover:border-emerald-500 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                        style={{ backgroundColor: display.color }}
                      >
                        {display.imageUrl && <img src={display.imageUrl} alt="" className="h-full w-full object-cover" />}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            {(onDelete || onClose) && (
              <div className={`flex shrink-0 items-center gap-1 ${interactive}`}>
                {onDelete && (
                  <button
                    type="button"
                    tabIndex={tab}
                    onClick={() => onDelete(it.instanceId)}
                    title="Delete product (Del)"
                    aria-label="Delete product"
                    className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 transition cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
                {onClose && (
                  <button
                    type="button"
                    tabIndex={tab}
                    onClick={onClose}
                    title="Deselect (Esc)"
                    aria-label="Deselect product"
                    className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-emerald-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="text-xs font-bold text-slate-900 dark:text-white leading-tight truncate">{pr.name}</div>
          {pr.unitPrice != null && (
            <div className="mt-1 text-[10.5px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400 leading-tight truncate">
              {formatCurrency(
                pr.unitPrice,
                pr.currencySymbol
                  ? { cur_symbol: pr.currencySymbol, cur_code: pr.currencyCode }
                  : currency
              )}
            </div>
          )}
          {finishes.length === 0 && (
            <div className="text-[10px] text-emerald-800/75 dark:text-slate-400">
              {pr.isConfiguratorLoaded ? 'Standard finish' : 'Loading finishes…'}
            </div>
          )}
        </div>
      </div>

      {/* Single compact action row: Configure + Rotate + Duplicate + Angle */}
      {hasActions && (
        <div className={`mt-2 flex items-center gap-1 border-t border-emerald-200/70 dark:border-emerald-500/20 pt-2 ${interactive}`}>
          {hasConfigure && (
            <button
              type="button"
              tabIndex={tab}
              data-swatch-anchor
              data-configure-button
              onClick={configure}
              aria-expanded={configuring}
              aria-haspopup="dialog"
              className={`flex shrink-0 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                configuring
                  ? 'border-emerald-500 bg-emerald-200/80 text-emerald-950 dark:border-emerald-500/60 dark:bg-emerald-500/25 dark:text-emerald-200'
                  : 'border-emerald-300/80 bg-white dark:bg-emerald-500/15 text-emerald-800 hover:bg-emerald-100/80 dark:border-emerald-500/35 dark:text-emerald-300 dark:hover:bg-emerald-500/25'
              }`}
            >
              <Palette className="h-3 w-3 shrink-0" />
              Configure
            </button>
          )}
          {onRotate && [45, 90].map((deg) => (
            <button
              key={deg}
              type="button"
              tabIndex={tab}
              onClick={() => onRotate(it.instanceId, (it.rotation || 0) + (deg * Math.PI) / 180)}
              title={`Rotate ${deg}°`}
              className="flex shrink-0 items-center justify-center gap-0.5 rounded-lg border border-emerald-200/80 dark:border-slate-700 bg-white/90 dark:bg-slate-800/80 hover:bg-emerald-100/60 dark:hover:bg-slate-700 px-1.5 py-1 text-[10.5px] font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <RotateCw className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400" />
              +{deg}°
            </button>
          ))}
          {onDuplicate && (
            <button
              type="button"
              tabIndex={tab}
              onClick={() => onDuplicate(it.instanceId)}
              title="Duplicate (Ctrl+D)"
              aria-label="Duplicate product"
              className="inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-lg border border-emerald-200/80 dark:border-slate-700 bg-white/90 dark:bg-slate-800/80 hover:bg-emerald-100/60 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <Copy className="h-3 w-3" />
            </button>
          )}
          {onRotate && (
            <span
              title="Current rotation"
              className="ml-auto shrink-0 rounded-md bg-emerald-100/80 dark:bg-slate-800 px-1.5 py-1 text-[10px] font-mono font-semibold tabular-nums text-emerald-800 dark:text-emerald-300"
            >
              {angleOf(it.rotation)}°
            </span>
          )}
        </div>
      )}

      {onLift && (
        <div className={`mt-2 border-t border-emerald-200/70 dark:border-emerald-500/20 pt-2 ${interactive}`}>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`lift-${it.instanceId}`} className="text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
              Height above floor (cm)
            </label>
            <DraftNumberInput
              key={it.instanceId}
              min={0}
              max={MAX_LIFT_CM}
              step={1}
              value={Math.round((Number(it.lift) || 0) * 100)}
              onCommit={(cm) => onLift(it.instanceId, cm / 100)}
              className="w-16 rounded-md border border-emerald-300/80 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <input
            id={`lift-${it.instanceId}`}
            type="range"
            min="0"
            max={MAX_LIFT_CM}
            step="1"
            tabIndex={tab}
            value={Math.round((Number(it.lift) || 0) * 100)}
            onChange={(e) => onLift(it.instanceId, Number(e.target.value) / 100)}
            className="mt-1.5 h-1 w-full cursor-pointer accent-emerald-500"
          />
        </div>
      )}
    </div>
  )
}

const MAX_LIFT_CM = 150

// Rotation in radians as whole degrees, -179…180.
function angleOf(rad = 0) {
  return Math.round((Math.atan2(Math.sin(rad), Math.cos(rad)) * 180) / Math.PI)
}
