import React, { useEffect, useState } from 'react'
import { AlertCircle, FileImage, Loader2, ScanLine, Upload } from 'lucide-react'
import { loadUnderlay } from '../import/underlay'
import { analyzePlan, buildPlan } from '../import/ai'
import { drawingToDirectSpace, drawingToSpaces } from '../import/drawingToSpaces'
import { computePolygonArea } from '../utils/spaceUtils'
import { compactDrawing } from './DrawingOverlay'

// Import Floorplan panel (inside Add Space): a plan image or PDF is read by AI (two passes, server/analyze.js),
// scaled from its printed dimensions, and turned into spaces. layout says how, and must be chosen before analysis:
// 'zone' = a zone with one sub-space per enclosed room and outdoor area; 'direct' = one space with the plan's walls.
// Switching layout after analysis converts the same reading again, without asking the AI a second time.
// onFileName(name) suggests a zone name from the file, onSuggestName(name) a better one from the AI's reading
// of the plan; onResult({ space, report } | null) reports the outcome; onBusy(bool) locks the dialog meanwhile.

// A space name for the plan: the AI's title if it gave one, else one made from the rooms it found.
function planName(analysis, subSpaces) {
  const title = String(analysis?.title || '').replace(/\s+/g, ' ').trim()
  if (title && title.length <= 60 && !/\.(pdf|png|jpe?g)$/i.test(title)) return title
  const names = subSpaces.map((s) => s.name.toLowerCase())
  const beds = names.filter((n) => /bed|master|guest/.test(n)).length
  const outdoor = names.some((n) => /pool|terrace|deck|garden|patio/.test(n))
  if (beds) return `${beds}-Bedroom ${outdoor ? 'Villa' : 'Floor Plan'}`
  return outdoor ? 'Outdoor Area' : 'Floor Plan'
}

const areaOf = (s) => (s.floorPolygon ? computePolygonArea(s.floorPolygon) : s.width * s.depth)

export default function FloorplanImport({ layout, zoneName, compact = false, onFileName, onSuggestName, onResult, onBusy }) {
  const [drawing, setDrawing] = useState(null) // { canvas, preview, fileName }
  const [busy, setBusyState] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState(null)
  const [result, setResultState] = useState(null) // { space, report, scale, reviewError, layout }
  const [reading, setReading] = useState(null) // { analysis, plan, scale, reviewError }: the AI's reading, reused per layout

  const setBusy = (v) => { setBusyState(v); onBusy?.(v) }
  const setResult = (r) => { setResultState(r); onResult?.(r) }

  // One reading of the plan -> spaces, in the chosen layout.
  const convert = (r, how) => {
    const opts = { name: zoneName || planName(r.analysis, []), underlay: r.drawing }
    const converted = how === 'direct' ? drawingToDirectSpace(r.plan, opts) : drawingToSpaces(r.plan, opts)
    if (converted.error) throw new Error(converted.error)
    const leaves = how === 'direct' ? (converted.areas || []).map((n) => ({ name: n })) : converted.space.subSpaces
    onSuggestName?.(planName(r.analysis, leaves))
    setResult({ space: converted.space, report: converted.report, scale: r.scale, reviewError: r.reviewError, layout: how })
  }

  useEffect(() => {
    if (!reading || !layout || result?.layout === layout) return
    try {
      setError(null)
      convert(reading, layout)
    } catch (err) {
      setResult(null)
      setError(err.message)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, reading])

  const handleFile = async (file) => {
    if (!file) return
    setError(null)
    setResult(null)
    setReading(null)
    setBusy(true)
    setProgress('Opening drawing…')
    try {
      const canvas = await loadUnderlay(file)
      setDrawing({ canvas, preview: canvas.toDataURL('image/jpeg', 0.8), fileName: file.name })
      onFileName?.(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim())
    } catch (err) {
      setError(`Could not open this file: ${err.message}`)
    } finally {
      setBusy(false)
      setProgress('')
    }
  }

  const handleAnalyze = async () => {
    if (!drawing || !layout) return
    setError(null)
    setResult(null)
    setBusy(true)
    try {
      const { analysis, sentWidth, reviewError } = await analyzePlan(drawing.canvas, setProgress)
      setProgress('Building spaces…')
      const underlay = { canvas: drawing.canvas, x: 0, y: 0, mpp: 1 }
      const built = buildPlan(analysis, sentWidth, underlay)
      if (built.error) throw new Error(built.error)
      // buildPlan sets underlay.mpp (meters per drawing pixel): the drawing's real size, kept to show under the plan.
      const r = {
        analysis,
        plan: built.plan,
        scale: built.report.filter((line) => /^Scale/.test(line)),
        reviewError,
        drawing: { src: compactDrawing(drawing.canvas), w: drawing.canvas.width * underlay.mpp, h: drawing.canvas.height * underlay.mpp },
      }
      convert(r, layout)
      setReading(r)
    } catch (err) {
      setError(err.message || "The floor plan couldn't be read. Try a clearer image, or a PNG instead of a PDF.")
    } finally {
      setBusy(false)
      setProgress('')
    }
  }

  const direct = result?.layout === 'direct'
  const subs = direct ? [result.space] : result?.space.subSpaces || []

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      <label
        className={`flex ${compact ? 'min-h-26' : 'min-h-36'} cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed transition ${
          drawing
            ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950'
            : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-amber-400'
        } ${busy ? 'pointer-events-none opacity-70' : ''}`}
      >
        <input
          type="file"
          accept="image/png,image/jpeg,application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            handleFile(f)
          }}
        />
        {drawing ? (
          <img src={drawing.preview} alt={`Preview of ${drawing.fileName}`} className={`${compact ? 'max-h-36' : 'max-h-48'} w-full object-contain`} />
        ) : (
          <div className={`flex flex-col items-center ${compact ? 'gap-1 p-3' : 'gap-1.5 p-5'} text-center`}>
            <Upload className={`${compact ? 'h-4 w-4' : 'h-5 w-5'} text-amber-600 dark:text-amber-400`} />
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Choose a floor plan image or PDF</span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              {compact ? 'PNG, JPG or PDF · Clear walls & dimensions' : 'PNG, JPG or the first page of a PDF'}
            </span>
          </div>
        )}
      </label>

      {drawing ? (
        <div className="flex items-center justify-between gap-2">
          <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <FileImage className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{drawing.fileName} · click to change</span>
          </p>
          <button
            type="button"
            onClick={handleAnalyze}
            disabled={busy || !layout}
            title={layout ? undefined : 'Choose sub-spaces or one direct space first'}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-400 dark:border-amber-500/60 bg-amber-50 dark:bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/20 transition cursor-pointer disabled:cursor-wait disabled:opacity-60"
          >
            <ScanLine className="h-3.5 w-3.5" />
            {result ? 'Analyze again' : 'Analyze with AI'}
          </button>
        </div>
      ) : null}
      {!layout ? (
        <p className="text-[10px] font-medium text-amber-700 dark:text-amber-300">Choose how to add the plan above before analyzing.</p>
      ) : !drawing && !compact ? (
        <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
          Works best with clear walls, room names and at least two printed dimensions, which set the real scale.
        </p>
      ) : null}

      {busy && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{progress || 'Working…'}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="space-y-2">
          <ul className="max-h-36 divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
            {subs.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-1.5 text-[11px]">
                <span className="truncate font-semibold text-slate-800 dark:text-slate-100">{s.name}</span>
                <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                  {s.width} × {s.depth} m · {Math.round(areaOf(s))} m²{s.floorPolygon ? ' · shaped' : ''}
                  {direct ? ` · ${s.walls.length} walls · ${s.subFloors.length} sub-floors` : ''}
                </span>
              </li>
            ))}
          </ul>
          <ul className="list-disc space-y-0.5 pl-4 text-[10px] leading-relaxed text-slate-600 dark:text-slate-300">
            {[...result.scale, ...result.report].map((line) => <li key={line}>{line}</li>)}
            {result.reviewError && <li>Second check failed ({result.reviewError}); using the first reading only.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}
