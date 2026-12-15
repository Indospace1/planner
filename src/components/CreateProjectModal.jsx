import React, { useRef, useState } from 'react'
import { Building2, LayoutGrid, Ruler, ScanLine, Square, X } from 'lucide-react'
import FloorplanImport from './FloorplanImport'

export default function CreateProjectModal({ isOpen, onCreateProject, onClose }) {
  const [name, setName] = useState('')
  const [client, setClient] = useState('')
  const [location, setLocation] = useState('')
  const [starterMode, setStarterMode] = useState('manual') // 'manual' | 'import'
  const [initialSpaceName, setInitialSpaceName] = useState('First Floor')
  const [width, setWidth] = useState(20)
  const [depth, setDepth] = useState(14)

  // Import 2D floor plan (AI) state
  const [importSpaceName, setImportSpaceName] = useState('')
  const [importNameAuto, setImportNameAuto] = useState(true)
  const [importLayout, setImportLayout] = useState('direct') // 'direct' | 'zone'
  const [hasImportFile, setHasImportFile] = useState(false)
  const [importBusy, setImportBusy] = useState(false)
  const suggestedNameRef = useRef('')

  if (!isOpen) return null

  const importing = starterMode === 'import'

  const resetImport = () => {
    setImportSpaceName('')
    setImportNameAuto(true)
    setImportLayout('direct')
    setHasImportFile(false)
    setImportBusy(false)
    suggestedNameRef.current = ''
  }

  const resetAll = () => {
    setName('')
    setClient('')
    setLocation('')
    setStarterMode('manual')
    setInitialSpaceName('First Floor')
    setWidth(20)
    setDepth(14)
    resetImport()
  }

  const switchStarterMode = (nextMode) => {
    if (importBusy || nextMode === starterMode) return
    if (starterMode === 'import') resetImport()
    setStarterMode(nextMode)
  }

  const handleClose = () => {
    if (importBusy) return
    resetImport()
    setStarterMode('manual')
    onClose()
  }

  // Auto-create the project and close the modal as soon as 2D AI analysis finishes.
  const handleImportResult = (res) => {
    if (!res?.space) return
    const resolvedSpaceName =
      (!importNameAuto && importSpaceName.trim()) ||
      suggestedNameRef.current ||
      importSpaceName.trim() ||
      res.space.name ||
      'Floor Plan'
    const resolvedProjectName = name.trim() || resolvedSpaceName

    onCreateProject({
      name: resolvedProjectName,
      client: client.trim() || 'Private Hospitality Client',
      location: location.trim() || 'Dubai, UAE',
      importedSpace: {
        ...res.space,
        name: resolvedSpaceName,
      },
    })
    resetAll()
    onClose()
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (importing || !name.trim()) return

    onCreateProject({
      name: name.trim(),
      client: client.trim() || 'Private Hospitality Client',
      location: location.trim() || 'Dubai, UAE',
      initialSpaceName: initialSpaceName.trim() || 'First Floor',
      width: Math.max(4, Number(width) || 20),
      depth: Math.max(4, Number(depth) || 14),
    })

    resetAll()
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Create New Project
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Name the project and its first space.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={importBusy}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:cursor-wait disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[calc(90vh-4.5rem)] overflow-y-auto p-5 space-y-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Project name *
            </span>
            <input
              type="text"
              required
              placeholder="e.g. Atlantis Royal Residences"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Client
              </span>
              <input
                type="text"
                placeholder="Hospitality Group"
                value={client}
                onChange={(e) => setClient(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Location
              </span>
              <input
                type="text"
                placeholder="Palm Jumeirah, Dubai"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="h-3.5 w-1 rounded-full bg-amber-500" aria-hidden="true" />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Starter Floor Space
                </span>
              </div>
              <span className="text-[10px] text-slate-400 dark:text-slate-500">
                Choose setup method
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Starter floor space mode"
              className="grid grid-cols-2 gap-2"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!importing}
                disabled={importBusy}
                onClick={() => switchStarterMode('manual')}
                className={`group flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition cursor-pointer disabled:cursor-wait ${
                  !importing
                    ? 'border-amber-400 dark:border-amber-500/70 bg-amber-50/70 dark:bg-amber-500/10 ring-2 ring-amber-400/20 shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:border-amber-300/70 dark:hover:border-slate-700'
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
                    !importing
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200'
                  }`}
                >
                  <Ruler className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0">
                  <span
                    className={`block truncate text-xs font-semibold ${
                      !importing
                        ? 'text-amber-950 dark:text-amber-200'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                   Set Space
                  </span>
                  <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                    Set dimensions
                  </span>
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={importing}
                disabled={importBusy}
                onClick={() => switchStarterMode('import')}
                className={`group flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition cursor-pointer disabled:cursor-wait ${
                  importing
                    ? 'border-amber-400 dark:border-amber-500/70 bg-amber-50/70 dark:bg-amber-500/10 ring-2 ring-amber-400/20 shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:border-amber-300/70 dark:hover:border-slate-700'
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
                    importing
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200'
                  }`}
                >
                  <ScanLine className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span
                      className={`truncate text-xs font-semibold ${
                        importing
                          ? 'text-amber-950 dark:text-amber-200'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Import 2D plan
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none tracking-wide ${
                        importing
                          ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      AI
                    </span>
                  </span>
                  <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                    Upload image / PDF
                  </span>
                </span>
              </button>
            </div>

            <div
              role="tabpanel"
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-3"
            >
              {!importing ? (
              <>
                <label className="block">
                  <span className="text-xs text-slate-700 dark:text-slate-300">
                    Space name
                  </span>
                  <input
                    type="text"
                    value={initialSpaceName}
                    onChange={(e) => setInitialSpaceName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs text-slate-700 dark:text-slate-300">Width (m)</span>
                    <input
                      type="number"
                      min="4"
                      max="250"
                      step="any"
                      value={width}
                      onChange={(e) => setWidth(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-slate-700 dark:text-slate-300">Depth (m)</span>
                    <input
                      type="number"
                      min="4"
                      max="250"
                      step="any"
                      value={depth}
                      onChange={(e) => setDepth(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <fieldset disabled={importBusy}>
                  <div
                    className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900 p-0.5"
                    role="radiogroup"
                    aria-label="Plan layout"
                  >
                    {[
                      ['direct', 'One Space', 'Whole plan as one space with its walls', Square],
                      ['zone', 'Break apart Space', 'Zone with one sub-space per room', LayoutGrid],
                    ].map(([id, title, hint, Icon]) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={importLayout === id}
                        title={hint}
                        onClick={() => setImportLayout(id)}
                        className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-semibold transition cursor-pointer disabled:cursor-wait ${
                          importLayout === id
                            ? 'bg-white dark:bg-slate-800 text-amber-800 dark:text-amber-300 shadow-xs ring-1 ring-amber-400/50 dark:ring-amber-500/40'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{title}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>

                {hasImportFile && (
                  <label className="block">
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">
                      Space name <span className="opacity-60">(optional)</span>
                    </span>
                    <input
                      type="text"
                      placeholder="Auto-filled from floor plan"
                      value={importSpaceName}
                      onChange={(e) => {
                        setImportSpaceName(e.target.value)
                        setImportNameAuto(!e.target.value.trim())
                      }}
                      className="mt-0.5 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                )}

                <FloorplanImport
                  compact
                  layout={importLayout}
                  zoneName={importSpaceName.trim()}
                  onFileName={(n) => {
                    setHasImportFile(true)
                    if (importNameAuto) {
                      suggestedNameRef.current = n
                      setImportSpaceName(n)
                    }
                  }}
                  onSuggestName={(n) => {
                    if (importNameAuto && n) {
                      suggestedNameRef.current = n
                      setImportSpaceName(n)
                    }
                  }}
                  onResult={handleImportResult}
                  onBusy={setImportBusy}
                />
              </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={importBusy}
              className="rounded-xl bg-slate-100 dark:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:cursor-wait disabled:opacity-50"
            >
              Cancel
            </button>
            {!importing && (
              <button
                type="submit"
                className="rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2 text-xs font-semibold text-slate-950 transition cursor-pointer"
              >
                Create project
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
