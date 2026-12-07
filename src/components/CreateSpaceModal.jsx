import React, { useState } from 'react'
import { Layers, X } from 'lucide-react'
import {
  FLOOR_MATERIAL_GROUPS,
  getMaterialSwatchStyle,
} from '../utils/surfaceMaterials'

export default function CreateSpaceModal({
  isOpen,
  parentSpace,
  onCreateSpace,
  onClose,
}) {
  const [name, setName] = useState('')
  const [hasSubSpaces, setHasSubSpaces] = useState(false)
  const [firstSubName, setFirstSubName] = useState('Main Area')
  const [width, setWidth] = useState(16)
  const [depth, setDepth] = useState(12)
  const [multiplier, setMultiplier] = useState(1)
  const [floorMaterial, setFloorMaterial] = useState('pearl')

  if (!isOpen) return null

  const isAddingSubSpace = Boolean(parentSpace)

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!name.trim()) return

    onCreateSpace({
      parentSpaceId: parentSpace?.id || null,
      name: name.trim(),
      hasSubSpaces: isAddingSubSpace ? false : hasSubSpaces,
      firstSubName: firstSubName.trim() || 'Main Area',
      width: Math.max(3, Number(width) || 16),
      depth: Math.max(3, Number(depth) || 12),
      multiplier: Math.max(1, parseInt(multiplier, 10) || 1),
      floorMaterial,
    })

    setName('')
    setHasSubSpaces(false)
    setFirstSubName('Main Area')
    setWidth(16)
    setDepth(12)
    setMultiplier(1)
    setFloorMaterial('pearl')
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {isAddingSubSpace
                  ? `Add Sub-Space to ${parentSpace.name}`
                  : 'Add New Space to Project'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Configure floor dimensions, unit count, and surface finish
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isAddingSubSpace ? 'Sub-Space Name *' : 'Space Name *'}
            </span>
            <input
              type="text"
              required
              placeholder={
                isAddingSubSpace
                  ? 'e.g. Executive Lounge or Penthouse Suite'
                  : 'e.g. Rooftop Pool Deck or Mezzanine Floor'
              }
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </label>

          {!isAddingSubSpace && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setHasSubSpaces(false)}
                className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                  !hasSubSpaces
                    ? 'border-amber-400 dark:border-amber-500/60 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <div className="text-xs font-semibold">Direct Floor Space</div>
                <div className="text-[10px] opacity-75">e.g. Private Beach, Terrace</div>
              </button>
              <button
                type="button"
                onClick={() => setHasSubSpaces(true)}
                className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                  hasSubSpaces
                    ? 'border-amber-400 dark:border-amber-500/60 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <div className="text-xs font-semibold">Zone w/ Sub-Spaces</div>
                <div className="text-[10px] opacity-75">e.g. Ground Floor, Executive Floor</div>
              </button>
            </div>
          )}

          {!isAddingSubSpace && hasSubSpaces && (
            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                First Sub-Space Name
              </span>
              <input
                type="text"
                value={firstSubName}
                onChange={(e) => setFirstSubName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
              />
            </label>
          )}

          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs text-slate-700 dark:text-slate-300">Width (m)</span>
              <input
                type="number"
                min="3"
                max="300"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-700 dark:text-slate-300">Depth (m)</span>
              <input
                type="number"
                min="3"
                max="300"
                value={depth}
                onChange={(e) => setDepth(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs text-slate-700 dark:text-slate-300">Units (×)</span>
              <input
                type="number"
                min="1"
                max="500"
                value={multiplier}
                onChange={(e) => setMultiplier(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-300 font-semibold focus:border-amber-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="space-y-2">
            <span className="text-xs text-slate-700 dark:text-slate-300">
              Floor Finish
            </span>

            <div className="max-h-40 overflow-y-auto space-y-2 pr-0.5">
              {FLOOR_MATERIAL_GROUPS.map((group) => (
                <div key={group.id} className="space-y-1">
                  <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    {group.label}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.materials.map((mat) => (
                      <button
                        key={mat.id}
                        type="button"
                        onClick={() => setFloorMaterial(mat.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-left transition cursor-pointer ${
                          floorMaterial === mat.id
                            ? 'border-amber-500 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-slate-400/40 dark:border-white/25"
                          style={getMaterialSwatchStyle(mat)}
                        />
                        <span className="text-[11px]">{mat.shortName}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-100 dark:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2 text-xs font-semibold text-slate-950 transition cursor-pointer"
            >
              {isAddingSubSpace ? 'Add Sub-Space' : 'Add Space'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
