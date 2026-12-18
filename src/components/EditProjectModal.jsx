import React, { useEffect, useState } from 'react'
import { Building2, Pencil, X } from 'lucide-react'

const STATUS_OPTIONS = [
  'In Design',
  'Proposal',
  'Approved',
  'In Production',
  'Completed',
]

export default function EditProjectModal({ project, onSaveProject, onClose }) {
  const [name, setName] = useState('')
  const [client, setClient] = useState('')
  const [location, setLocation] = useState('')
  const [status, setStatus] = useState('In Design')

  useEffect(() => {
    if (!project) return
    setName(project.name || '')
    setClient(project.client || '')
    setLocation(project.location || '')
    setStatus(project.status || 'In Design')
  }, [project])

  if (!project) return null

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!name.trim()) return
    onSaveProject(project.id, {
      name: name.trim(),
      client: client.trim(),
      location: location.trim(),
      status,
    })
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <Pencil className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Edit project details
              </h2>
              <p className="text-[11px] text-slate-500">
                Update project name, client, location, or status
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">
              Project name *
            </span>
            <input
              type="text"
              required
              autoFocus
              placeholder="e.g. Jumeirah Resort Dubai"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">
                Client
              </span>
              <input
                type="text"
                placeholder="Hospitality Group"
                value={client}
                onChange={(e) => setClient(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">
                Location
              </span>
              <input
                type="text"
                placeholder="Jumeirah Beach Rd, Dubai"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">
              Status
            </span>
            <div className="mt-1.5 flex items-center gap-2">
              <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-2 text-xs font-semibold text-slate-950 transition cursor-pointer"
            >
              Save changes
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
