import React from 'react'
import { Keyboard, X } from 'lucide-react'

// List of keyboard shortcuts (adapted from 2d_floorplan). Opened with ? or the keyboard button.
const GROUPS = [
  {
    title: 'General',
    keys: [
      [['Ctrl', 'Z'], 'Undo'],
      [['Ctrl', 'Shift', 'Z'], 'Redo (also Ctrl+Y)'],
      [['A'], 'Add product to this space'],
      [['?'], 'Show or hide this list'],
    ],
  },
  {
    title: 'Selected product',
    keys: [
      [['Shift', 'Click'], 'Add or remove a product from the selection'],
      [['Shift', 'Drag'], 'Select the products in a box (drag on the floor)'],
      [['Drag'], 'Move the product, or the whole group when several are selected'],
      [['Ctrl', 'D'], 'Duplicate (the whole group when several are selected)'],
      [['R'], 'Rotate 90° (a group turns around its middle)'],
      [['<', '>'], 'Rotate 45° left / right'],
      [['←', '↑', '→', '↓'], 'Nudge product, sub-floor or wall 5 cm (Shift: 50 cm)'],
      [['Del'], 'Delete (also sub-floors and walls)'],
      [['Right-click'], 'Change finish'],
      [['Esc'], 'Deselect'],
    ],
  },
  {
    title: 'View and tools',
    keys: [
      [['M'], 'Switch 3D / 2D (also in the zone floor plan)'],
      [['Shift', 'Z'], 'Fit the view to the space'],
      [['G'], 'Show or hide the grid'],
      [['H'], 'Walls view: Cutaway, Up, Down, Off'],
      [['W'], 'Draw wall (also L)'],
      [['Z'], 'Draw sub-floor'],
      [['Enter'], 'Apply the drawing'],
      [['Backspace'], 'Remove the last drawn point'],
      [['Esc'], 'Leave drawing (also V)'],
    ],
  },
]

const Key = ({ k }) => (
  <kbd className="inline-flex min-w-[1.6rem] items-center justify-center rounded-md border border-slate-300 dark:border-slate-600 border-b-2 bg-white dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
    {k}
  </kbd>
)

export default function ShortcutsDialog({ isOpen, onClose }) {
  if (!isOpen) return null
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Keyboard className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <h2 id="shortcuts-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
              Keyboard shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-5 p-5">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h3 className="mb-2 text-[11px] font-semibold text-amber-600 dark:text-amber-400">{g.title}</h3>
              <dl className="space-y-1.5">
                {g.keys.map(([keys, label]) => (
                  <div key={label} className="flex items-center justify-between gap-4">
                    <dt className="text-xs text-slate-600 dark:text-slate-300">{label}</dt>
                    <dd className="flex shrink-0 items-center gap-1">
                      {keys.map((k, i) => <Key key={i} k={k} />)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <p className="text-[11px] text-slate-500 dark:text-slate-400">On a Mac, use ⌘ instead of Ctrl.</p>
        </div>
      </div>
    </div>
  )
}
