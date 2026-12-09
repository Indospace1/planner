import React, { useEffect, useState } from 'react'
import { Box, RotateCw } from 'lucide-react'
import { getResolvedSwatchesForItem, getSwatchDisplay } from '../utils/materialUtils'
import { variantEntriesOf } from './SwatchPopup'

const FADE_MS = 200

const optionTitle = (key, option) =>
  option?.name?.trim() ? option.name : key === 'option1' ? 'Finish' : 'Secondary finish'

// Card in the bottom-right of the 3D view: the selected product, the finishes it has now, and rotate buttons.
// Fades in when a product is selected and out when it is deselected; the last selection stays rendered
// while it fades out. Only the buttons take the pointer, so the rest of the card never blocks the canvas.
// onRotate(instanceId, rotation) sets the item's rotation in radians.
export default function SelectedProductCard({ item, product, hidden = false, onRotate }) {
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

  return (
    <div
      aria-live="polite"
      style={{ transitionDuration: `${FADE_MS}ms` }}
      className={`pointer-events-none absolute bottom-4 right-4 z-10 w-72 rounded-2xl border border-slate-200 dark:border-slate-700/70 bg-white/95 dark:bg-slate-900/90 backdrop-blur-md p-3 shadow-lg dark:shadow-2xl transition-[opacity,transform] ease-out motion-reduce:transition-none ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-1">
          {pr.featuredImage ? (
            <img src={pr.featuredImage} alt="" className="h-full w-full object-contain" />
          ) : (
            <Box className="h-4 w-4 text-slate-400" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          {pr.sku && (
            <div className="text-[10px] font-semibold tracking-wide text-amber-700 dark:text-amber-300 truncate">
              {pr.sku}
            </div>
          )}
          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{pr.name}</div>
        </div>
      </div>

      <div className="mt-2.5 border-t border-slate-200/80 dark:border-slate-800 pt-2.5 space-y-2">
        {finishes.length > 0 ? (
          finishes.map(({ key, title, swatch }) => {
            const display = getSwatchDisplay(swatch)
            return (
              <div key={key} className="flex items-center gap-2 min-w-0">
                <span
                  className="h-6 w-6 shrink-0 overflow-hidden rounded-md border border-slate-300 dark:border-slate-600"
                  style={{ backgroundColor: display.color }}
                >
                  {display.imageUrl && <img src={display.imageUrl} alt="" className="h-full w-full object-cover" />}
                </span>
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{title}</div>
                  <div className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                    {swatch.code && <span className="font-mono font-semibold">{swatch.code}</span>}
                    {swatch.code && swatch.name ? ' · ' : ''}
                    {swatch.name}
                  </div>
                </div>
              </div>
            )
          })
        ) : (
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {pr.isConfiguratorLoaded ? 'Standard finish' : 'Loading finishes…'}
          </div>
        )}
      </div>

      {onRotate && (
        <div
          className={`mt-2.5 flex items-center gap-1.5 border-t border-slate-200/80 dark:border-slate-800 pt-2.5 ${
            visible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {[45, 90].map((deg) => (
            <button
              key={deg}
              type="button"
              tabIndex={visible ? 0 : -1}
              onClick={() => onRotate(it.instanceId, (it.rotation || 0) + (deg * Math.PI) / 180)}
              title={`Rotate ${deg}°`}
              className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <RotateCw className="h-3 w-3 text-amber-600 dark:text-amber-400" />
              +{deg}°
            </button>
          ))}
          <span
            title="Current rotation"
            className="shrink-0 rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-1 text-[10px] font-mono font-semibold tabular-nums text-slate-500 dark:text-slate-400"
          >
            {angleOf(it.rotation)}°
          </span>
        </div>
      )}
    </div>
  )
}

// Rotation in radians as whole degrees, -179…180.
function angleOf(rad = 0) {
  return Math.round((Math.atan2(Math.sin(rad), Math.cos(rad)) * 180) / Math.PI)
}
