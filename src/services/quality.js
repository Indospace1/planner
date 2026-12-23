import { useSyncExternalStore } from 'react'

// Model quality, like video resolution: one setting for every 3D view, kept in localStorage.
//   high     full-detail models (the optimized copy used before quality levels existed)
//   medium   lighter models: about half the download, wicker weaves simplified
//   fastest  smallest models (wicker becomes a solid panel with a painted weave), no shadows, pixel ratio 1
//   auto     starts from a guess about the device and steps down while the 3D view keeps drawing slowly.
//            Where auto has settled is remembered, so a slow computer starts low next time.
// The server makes each level (server/glb-optimize.js QUALITY); models ask for it with &q= (services/glbProxy.js).

export const QUALITY_LEVELS = ['high', 'medium', 'fastest']
export const QUALITY_SETTINGS = ['auto', ...QUALITY_LEVELS]
export const QUALITY_LABEL = { auto: 'Auto', high: 'High', medium: 'Medium', fastest: 'Fastest' }

const SETTING_KEY = 'tcv.modelQuality'
const AUTO_KEY = 'tcv.modelQuality.auto'

const read = (key, allowed) => {
  try {
    const v = localStorage.getItem(key)
    return allowed.includes(v) ? v : null
  } catch {
    return null
  }
}
const write = (key, value) => {
  try { localStorage.setItem(key, value) } catch { /* private mode: applies for this session only */ }
}
const lower = (a, b) => QUALITY_LEVELS[Math.max(QUALITY_LEVELS.indexOf(a), QUALITY_LEVELS.indexOf(b))]

// Before the 3D view exists: memory, cores and phone/tablet.
function guessFromBrowser() {
  const memory = navigator.deviceMemory || 8
  const cores = navigator.hardwareConcurrency || 8
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
  if (memory <= 2 || cores <= 2) return 'fastest'
  if (mobile || memory <= 4 || cores <= 4) return 'medium'
  return 'high'
}

// The level for graphics built into the processor (most laptops, many office PCs).
const BUILT_IN_GPU_LEVEL = 'medium'
// AMD's built-in graphics are named "... Graphics" (Radeon RX Vega 11 Graphics, Radeon 780M Graphics). Separate cards
// are not, except some with an RX number (Radeon RX 480 Graphics).
const AMD_BUILT_IN = /radeon(?!.*\brx\s*\d).*\bgraphics\b/i

// From the graphics card the browser reports, once the 3D view has one.
export function guessFromGpu(gl) {
  let name = ''
  try {
    const ctx = gl.getContext()
    const info = ctx.getExtension('WEBGL_debug_renderer_info')
    name = String(ctx.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : ctx.RENDERER) || '')
  } catch { /* unknown card: no opinion */ }
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'fastest'   // no graphics card at all
  if (/mali|adreno|powervr|videocore/i.test(name)) return 'fastest'               // phone and tablet chips
  if (/intel(?!.*\barc\b)|uhd|hd graphics|iris/i.test(name) || AMD_BUILT_IN.test(name)) return BUILT_IN_GPU_LEVEL
  return 'high'
}

let setting = read(SETTING_KEY, QUALITY_SETTINGS) || 'auto'
let auto = read(AUTO_KEY, QUALITY_LEVELS) || guessFromBrowser()
let gpuChecked = false
// ready: the level is final. Auto isn't until the graphics card is known, and models wait for it, so a computer that
// ends up on Medium does not download every High model first.
const takeSnapshot = () => ({ setting, level: setting === 'auto' ? auto : setting, auto, ready: setting !== 'auto' || gpuChecked })
let snapshot = takeSnapshot()
const listeners = new Set()

function emit() {
  snapshot = takeSnapshot()
  listeners.forEach((l) => l())
}

export function setQualitySetting(next) {
  if (!QUALITY_SETTINGS.includes(next) || next === setting) return
  setting = next
  write(SETTING_KEY, next)
  emit()
}

// The 3D view reports its graphics card once; Auto can only go down from the browser guess.
export function noteGpu(gl) {
  if (gpuChecked) return
  gpuChecked = true
  // Unless auto already settled on this computer.
  if (!read(AUTO_KEY, QUALITY_LEVELS)) auto = lower(auto, guessFromGpu(gl))
  emit()
}

// The 3D view kept drawing slowly: Auto steps one level down (and remembers it). -> true when it stepped.
export function stepDownAuto() {
  if (setting !== 'auto') return false
  const i = QUALITY_LEVELS.indexOf(auto)
  if (i >= QUALITY_LEVELS.length - 1) return false
  auto = QUALITY_LEVELS[i + 1]
  write(AUTO_KEY, auto)
  emit()
  return true
}

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l) }

// { setting: 'auto' | level, level: the level in use, auto: where Auto is }
export const useQuality = () => useSyncExternalStore(subscribe, () => snapshot, () => snapshot)
export const useModelQuality = () => useQuality().level
export const getQuality = () => snapshot

// <Canvas> props for a level. Given to the Canvas itself: react-three-fiber re-applies its props on every render.
// Fastest draws without shadows and at one pixel per screen pixel; Medium caps the pixel ratio a little lower.
export const canvasPropsFor = (level) => ({
  shadows: level !== 'fastest',
  dpr: level === 'fastest' ? 1 : level === 'medium' ? [1, 1.25] : [1, 1.75],
})
