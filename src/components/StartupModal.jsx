import React from 'react'
import {
  AlertCircle,
  Compass,
  FolderPlus,
  Loader2,
  Sparkles,
} from 'lucide-react'

export default function StartupModal({
  isOpen,
  user,
  loadingDemo = false,
  error = null,
  onNewProject,
  onLoadDemoPlanner,
}) {
  if (!isOpen) return null

  const firstName = (user?.fullname || user?.name || 'there').split(' ')[0]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 dark:bg-slate-950/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 shadow-md shadow-amber-500/20">
              <Compass className="h-5 w-5 stroke-[2.2]" />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                TRICOV Space Planner Studio
              </div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Welcome, {firstName}
              </h2>
            </div>
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            How would you like to start your session? Begin with a blank
            workspace or load the Demo Rio Planner file.
          </p>
        </div>

        {/* Options */}
        <div className="p-6 space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Option 1: New Project */}
            <button
              type="button"
              disabled={loadingDemo}
              onClick={onNewProject}
              className="group flex flex-col items-start rounded-2xl border border-slate-200 dark:border-slate-700/90 bg-slate-50/70 dark:bg-slate-950/60 hover:border-amber-400 dark:hover:border-amber-500/60 hover:bg-amber-50/50 dark:hover:bg-amber-500/10 p-4 text-left transition cursor-pointer disabled:opacity-50"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 group-hover:bg-amber-500 group-hover:text-slate-950 transition">
                <FolderPlus className="h-5 w-5" />
              </div>
              <div className="mt-3 font-display text-sm font-bold text-slate-900 dark:text-white">
                New Project
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                Start with an empty workspace to create your own project or load
                a local planner file.
              </p>
            </button>

            {/* Option 2: Demo Rio Planner */}
            <button
              type="button"
              disabled={loadingDemo}
              onClick={onLoadDemoPlanner}
              className="group flex flex-col items-start rounded-2xl border border-amber-300 dark:border-amber-500/45 bg-gradient-to-br from-amber-50/90 via-white to-white dark:from-amber-500/15 dark:via-slate-900 dark:to-slate-900 hover:border-amber-500 dark:hover:border-amber-400 p-4 text-left transition cursor-pointer shadow-sm disabled:opacity-70"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 text-slate-950 shadow-xs">
                {loadingDemo ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Sparkles className="h-5 w-5" />
                )}
              </div>
              <div className="mt-3 font-display text-sm font-bold text-slate-900 dark:text-white">
                {loadingDemo ? 'Loading Demo...' : 'Demo Rio Planner'}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                Load sample hospitality projects &amp; 3D layouts from{' '}
                <span className="font-mono text-[10px]">rio-planner.json</span>.
              </p>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
