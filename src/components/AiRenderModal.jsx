import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Camera, Download, ImagePlus, Loader2, X } from 'lucide-react'
import { track } from '../services/analytics'
import { getAuthHeaders } from '../services/authService'

// AI Render: the current 3D view of the active space is sent to Gemini (server/render.js), which returns a
// photorealistic render that keeps the camera angle, layout and finishes. Ported from 2d_floorplan.

// Model, style and lighting choices come from the server (config/ai.js via /api/render/models).

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 focus:outline-none'

let modelsPromise = null
const loadModels = () => {
  modelsPromise ??= fetch('/api/render/models')
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
  return modelsPromise
}

// capture() returns a JPEG data URL of the current 3D view, or null. scene() returns { summary, materials, fileName }.
export default function AiRenderModal({ isOpen, onClose, capture, scene }) {
  const [models, setModels] = useState([])
  const [model, setModel] = useState('')
  const [styles, setStyles] = useState([])
  const [lights, setLights] = useState([])
  const [settings, setSettings] = useState([])
  const [setting, setSetting] = useState('')
  const [style, setStyle] = useState('')
  const [lighting, setLighting] = useState('')
  const [prompt, setPrompt] = useState('')
  const [source, setSource] = useState('')
  const [result, setResult] = useState(null) // { url, model }
  const [view, setView] = useState('source') // source | result | split
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const busyRef = useRef(false)
  busyRef.current = busy

  const recapture = () => {
    const url = capture()
    if (url) {
      setSource(url)
      setError(null)
    } else {
      setError('Could not capture the 3D view. Switch to 3D and try again.')
    }
    return url
  }

  useEffect(() => {
    if (!isOpen) return
    loadModels().then((d) => {
      if (!d) return
      if (d.models?.length) {
        setModels(d.models)
        setModel((m) => m || d.defaultModel || d.models[0].id)
      }
      if (d.styles?.length) {
        setStyles(d.styles)
        setStyle((v) => v || d.styles[0].id)
      }
      if (d.settings?.length) {
        setSettings(d.settings)
        setSetting((v) => v || d.settings[0].id)
      }
      if (d.lighting?.length) {
        setLights(d.lighting)
        setLighting((v) => v || d.lighting[0].id)
      }
    })
    recapture()
    setView(result ? 'split' : 'source')
    const onKey = (e) => { if (e.key === 'Escape' && !busyRef.current) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  if (!isOpen) return null

  const generate = async (e) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const shot = source || recapture()
      if (!shot) throw new Error('Could not capture the 3D view.')
      const { summary, materials, hasWalls = true, size = '' } = scene()
      const res = await fetch('/api/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          image: shot.split(',')[1],
          mediaType: shot.slice(5, shot.indexOf(';')) || 'image/jpeg',
          model,
          style,
          lighting,
          setting,
          hasWalls,
          size,
          prompt: prompt.trim(),
          summary,
          materials,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        console.error('Render failed', res.status, data)
        throw new Error(data.error || "The render didn't finish. Try again in a moment.")
      }
      setResult({ url: `data:${data.mimeType || 'image/png'};base64,${data.image}`, model: data.model })
      setView('result')
      track('ai_render', { model: data.model, style, lighting, setting })
    } catch (err) {
      setError(err.message || "The render didn't finish. Try again in a moment.")
    } finally {
      setBusy(false)
    }
  }

  const download = () => {
    if (!result) return
    const a = document.createElement('a')
    a.href = result.url
    a.download = `${scene().fileName || 'planner'}-ai-render.${result.url.startsWith('data:image/jpeg') ? 'jpg' : 'png'}`
    a.click()
  }

  const showSource = view !== 'result' || !result
  const showResult = view !== 'source' && result

  // Portal to <body>: rendered inside the canvas panel, the backdrop was trapped in that panel's stacking
  // context and the sidebars stayed bright and clickable above it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-sm p-4">
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <ImagePlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">AI Render</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                A photorealistic render of this space from the current 3D camera angle
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid flex-1 min-h-0 gap-5 overflow-y-auto p-5 lg:grid-cols-[300px_1fr]">
          <form onSubmit={generate} className="flex flex-col gap-3.5">
            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Model</span>
              <select value={model} onChange={(e) => setModel(e.target.value)} className={fieldClass} disabled={!models.length}>
                {models.length ? (
                  models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)
                ) : (
                  <option value="">Server default</option>
                )}
              </select>
            </label>
            {settings.length > 0 && (
              <label className="block">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Setting</span>
                <select value={setting} onChange={(e) => setSetting(e.target.value)} className={fieldClass}>
                  {settings.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
              </label>
            )}
            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Style</span>
              <select value={style} onChange={(e) => setStyle(e.target.value)} className={fieldClass} disabled={!styles.length}>
                {styles.length ? (
                  styles.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)
                ) : (
                  <option value="">Server default</option>
                )}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Lighting</span>
              <select value={lighting} onChange={(e) => setLighting(e.target.value)} className={fieldClass} disabled={!lights.length}>
                {lights.length ? (
                  lights.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)
                ) : (
                  <option value="">Server default</option>
                )}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Extra direction (optional)</span>
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. VIP hotel lounge, a family relaxing on the sofas, tropical palms behind the deck"
                className={fieldClass}
              />
            </label>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 px-3 py-2.5 text-xs text-red-700 dark:text-red-300" role="alert">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-semibold text-slate-950 transition cursor-pointer disabled:cursor-wait disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                {busy ? 'Rendering… (up to a minute)' : result ? 'Render again' : 'Generate AI Render'}
              </button>
              <button
                type="button"
                onClick={() => { recapture(); setView(result ? 'split' : 'source') }}
                disabled={busy}
                className="flex items-center justify-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
              >
                <Camera className="h-3.5 w-3.5" />
                Recapture 3D view
              </button>
              <button
                type="button"
                onClick={download}
                disabled={!result || busy}
                className="flex items-center justify-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Download render (PNG)
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              Keeps the camera angle, the space and every product with its finish. Move the camera in the 3D view,
              then recapture to render another angle.
            </p>
          </form>

          <div className="flex min-h-0 flex-col gap-2">
            <div className="flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start" role="group" aria-label="Preview">
              {[['source', '3D view'], ['result', 'AI render'], ['split', 'Side by side']].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  disabled={id !== 'source' && !result}
                  onClick={() => setView(id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                    view === id ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className={`relative grid min-h-72 flex-1 gap-2 ${showSource && showResult ? 'md:grid-cols-2' : ''}`}>
              {showSource && (
                <figure className="flex items-center justify-center overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  {source ? <img src={source} alt="Current 3D view" className="max-h-[66vh] w-full object-contain" /> : null}
                </figure>
              )}
              {showResult && (
                <figure className="relative flex items-center justify-center overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  <img src={result.url} alt="AI render of the space" className="max-h-[66vh] w-full object-contain" />
                  <figcaption className="absolute bottom-2 right-2 rounded-md bg-slate-900/70 px-2 py-0.5 text-[10px] text-white">{result.model}</figcaption>
                </figure>
              )}
              {busy && (
                <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-white/60 dark:bg-slate-950/60" role="status">
                  <span className="flex items-center gap-2 rounded-xl bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 shadow">
                    <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
                    Generating render with Gemini…
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
