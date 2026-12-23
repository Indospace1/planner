import React from 'react'
import { History } from 'lucide-react'

const when = (iso) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}

// Shown after a reload when this browser still has work that was never saved to the cloud. There is no close
// button: going on without choosing would replace the draft with the next change.
export default function DraftModal({ draft, cloudSavedAt, onRestore, onDiscard }) {
  if (!draft) return null
  const names = draft.projects.map((p) => p.name || 'Untitled project')
  const draftTime = when(draft.savedAt)
  const cloudTime = when(cloudSavedAt)
  const cloudIsNewer = cloudTime && new Date(cloudSavedAt) > new Date(draft.savedAt)

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="draft-title"
        className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <History className="h-5 w-5" />
          </div>
          <h2 id="draft-title" className="font-display text-lg font-bold text-slate-900">
            Restore unsaved changes?
          </h2>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          This browser has changes to {names.slice(0, 2).join(', ')}
          {names.length > 2 ? ` and ${names.length - 2} more` : ''} that were not saved to the cloud.
        </p>
        <dl className="mt-4 space-y-1.5 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600">
          <div className="flex justify-between gap-4">
            <dt>Unsaved changes</dt>
            <dd className="font-semibold text-slate-900">{draftTime || 'Unknown time'}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>Cloud version</dt>
            <dd className="font-semibold text-slate-900">{cloudTime || 'Not available'}</dd>
          </div>
        </dl>
        {cloudIsNewer && (
          <p className="mt-3 text-xs leading-relaxed text-amber-800">
            The cloud version is newer. It may have been saved from another computer or tab.
          </p>
        )}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onDiscard}
            className="cursor-pointer rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Delete unsaved changes
          </button>
          <button
            type="button"
            autoFocus
            onClick={onRestore}
            className="cursor-pointer rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400"
          >
            Restore changes
          </button>
        </div>
      </div>
    </div>
  )
}
