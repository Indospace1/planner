import React, { useState } from 'react'
import { Building2, X } from 'lucide-react'

export default function CreateProjectModal({ isOpen, onCreateProject, onClose }) {
  const [name, setName] = useState('')
  const [client, setClient] = useState('')
  const [location, setLocation] = useState('')
  const [initialSpaceName, setInitialSpaceName] = useState('Main Hall')
  const [width, setWidth] = useState(20)
  const [depth, setDepth] = useState(14)

  if (!isOpen) return null

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!name.trim()) return
    onCreateProject({
      name: name.trim(),
      client: client.trim() || 'Private Hospitality Client',
      location: location.trim() || 'Dubai, UAE',
      initialSpaceName: initialSpaceName.trim() || 'Main Hall',
      width: Math.max(4, Number(width) || 20),
      depth: Math.max(4, Number(depth) || 14),
    })
    setName('')
    setClient('')
    setLocation('')
    setInitialSpaceName('Main Hall')
    setWidth(20)
    setDepth(14)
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
                Add a new architectural project for Rio Archi International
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
              Project Name *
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

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              Starter Floor Space
            </div>
            <label className="block">
              <span className="text-xs text-slate-700 dark:text-slate-300">
                Initial Space Name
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
                  value={depth}
                  onChange={(e) => setDepth(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:border-amber-500 focus:outline-none"
                />
              </label>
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
              Create Project
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
