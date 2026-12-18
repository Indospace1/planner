import React, { useEffect, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Check, ChevronDown, Gauge } from 'lucide-react'
import {
  QUALITY_LABEL,
  QUALITY_SETTINGS,
  getQuality,
  noteGpu,
  setQualitySetting,
  stepDownAuto,
  useQuality,
} from '../services/quality'
import { getModelProgress } from '../services/modelLoader'

// Model quality menu (services/quality.js), next to Dimensions in the 3D view toolbar.

const HINT = {
  auto: 'Picks for this computer',
  high: 'Full detail',
  medium: 'Lighter, for most laptops',
  fastest: 'For older computers and big rooms',
}

export function QualityMenu() {
  const { setting, level } = useQuality()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const label = setting === 'auto' ? `Auto (${QUALITY_LABEL[level]})` : QUALITY_LABEL[setting]

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="3D model quality"
        className={`flex items-center gap-1.5 rounded-xl bg-white/90 backdrop-blur-md border px-3 py-2 text-xs font-medium transition shadow-md cursor-pointer ${
          open
            ? 'border-amber-400 text-amber-700'
            : 'border-slate-200 text-slate-700 hover:border-amber-400 hover:text-amber-700'
        }`}
      >
        <Gauge className="h-3.5 w-3.5" />
        {label}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white/95 backdrop-blur-md p-1 shadow-xl"
        >
          <div className="px-2.5 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Model quality
          </div>
          {QUALITY_SETTINGS.map((s) => (
            <button
              key={s}
              type="button"
              role="menuitemradio"
              aria-checked={setting === s}
              onClick={() => { setQualitySetting(s); setOpen(false) }}
              className="flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            >
              <span className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center text-amber-600">
                {setting === s && <Check className="h-3.5 w-3.5 stroke-[3]" />}
              </span>
              <span>
                {s === 'auto' && setting === 'auto' ? `Auto (${QUALITY_LABEL[level]})` : QUALITY_LABEL[s]}
                <span className="block text-[11px] font-normal text-slate-500">{HINT[s]}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Slow-frame check for Auto. The views draw on demand, so frames only come back to back while something moves
// (orbiting, dragging, walking through); only those count. When most of the last SAMPLE frames took longer than
// SLOW_FRAME, Auto steps down one level. Not while models are loading (parsing makes frames slow for a moment),
// and at most once per COOLDOWN_MS.
const SAMPLE = 60
const SLOW_FRAME = 1 / 22     // under ~22 frames a second feels sluggish
const CONTINUOUS = 0.25       // a gap longer than this is a pause between moves, not a frame
const COOLDOWN_MS = 20_000

// Inside a <Canvas> (whose shadows and dpr come from canvasPropsFor): rebuilds materials when shadows switch,
// and runs the slow-frame check.
export function QualityController() {
  const { level } = useQuality()
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const invalidate = useThree((s) => s.invalidate)
  const frames = useRef([])
  const lastStep = useRef(0)

  useEffect(() => { noteGpu(gl) }, [gl])

  // The Canvas switches shadows and pixel ratio itself (canvasPropsFor). Materials already drawn were compiled
  // with or without shadow code, so they are rebuilt when shadows turn on or off.
  const shadowsOn = useRef(gl.shadowMap.enabled)
  useEffect(() => {
    if (shadowsOn.current !== gl.shadowMap.enabled) {
      shadowsOn.current = gl.shadowMap.enabled
      scene.traverse((o) => {
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true })
      })
    }
    frames.current = []
    invalidate()
  }, [level, gl, scene, invalidate])

  useFrame((_, delta) => {
    if (getQuality().setting !== 'auto' || delta > CONTINUOUS) return
    if (getModelProgress().length) { frames.current = []; return }
    const f = frames.current
    f.push(delta)
    if (f.length < SAMPLE) return
    const sorted = [...f].sort((a, b) => a - b)
    frames.current = []
    if (sorted[SAMPLE >> 1] > SLOW_FRAME && Date.now() - lastStep.current > COOLDOWN_MS) {
      if (stepDownAuto()) lastStep.current = Date.now()
    }
  })

  return null
}
