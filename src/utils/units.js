import { useSyncExternalStore } from 'react'

// Length units for dimensions and measurements. Model data always stays in meters;
// these only change how lengths are shown (and typed, where an input converts).
export const UNITS = [
  { id: 'mm', label: 'mm', system: 'metric', hint: 'Millimeters' },
  { id: 'cm', label: 'cm', system: 'metric', hint: 'Centimeters' },
  { id: 'm', label: 'm', system: 'metric', hint: 'Meters' },
  { id: 'ftin', label: 'ft-in', system: 'imperial', hint: 'Feet & inches' },
]

const M_PER_IN = 0.0254
const M_PER_FT = 0.3048
const STORAGE_KEY = 'planner.dimensionPrefs'
const DEFAULTS = { unit: 'm', show: true }

export const isImperial = (unit) => unit === 'ftin'

// 20 -> "20 000" (mm), "2 000" (cm), "20.00 m", "65' 7 3/8"" (to the nearest 1/8")
export function formatLength(meters, unit) {
  const v = Number.isFinite(meters) ? meters : 0
  switch (unit) {
    case 'mm':
      return groupThousands(Math.round(v * 1000))
    case 'cm':
      return groupThousands(Math.round(v * 100))
    case 'ftin':
      return formatFeetInches(v)
    case 'm':
    default:
      return `${v.toFixed(2)} m`
  }
}

// Same, but always with a unit suffix: for cards and lists where the unit is not obvious from context.
export function formatLengthWithUnit(meters, unit) {
  if (unit === 'mm') return `${formatLength(meters, unit)} mm`
  if (unit === 'cm') return `${formatLength(meters, unit)} cm`
  return formatLength(meters, unit)
}

export function formatArea(sqm, unit) {
  const v = Number.isFinite(sqm) ? sqm : 0
  if (isImperial(unit)) return `${groupThousands((v / (M_PER_FT * M_PER_FT)).toFixed(1))} ft²`
  return `${v.toFixed(2)} m²`
}

function groupThousands(n) {
  const [int, dec] = String(n).split('.')
  const sign = int.startsWith('-') ? '-' : ''
  const digits = sign ? int.slice(1) : int
  const grouped = digits.length > 4 ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : digits
  return `${sign}${grouped}${dec !== undefined ? `.${dec}` : ''}`
}

function formatFeetInches(meters) {
  const sign = meters < 0 ? '-' : ''
  let eighths = Math.round((Math.abs(meters) / M_PER_IN) * 8)
  const feet = Math.floor(eighths / 96)
  eighths -= feet * 96
  const inches = Math.floor(eighths / 8)
  let frac = eighths - inches * 8
  let fracText = ''
  if (frac) {
    let den = 8
    while (frac % 2 === 0) {
      frac /= 2
      den /= 2
    }
    fracText = ` ${frac}/${den}`
  }
  if (!feet) return `${sign}${inches}${fracText}"`
  return `${sign}${feet}' ${inches}${fracText}"`
}

// Conversions for inputs that edit in the chosen system.
export const metersToFeet = (m) => m / M_PER_FT
export const feetToMeters = (ft) => ft * M_PER_FT
export const metersToInches = (m) => m / M_PER_IN
export const inchesToMeters = (inch) => inch * M_PER_IN

// Shared preference: unit and whether dimensions are shown, kept in localStorage.
let prefs = load()
const listeners = new Set()

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (raw && typeof raw === 'object') {
      return {
        unit: UNITS.some((u) => u.id === raw.unit) ? raw.unit : DEFAULTS.unit,
        show: typeof raw.show === 'boolean' ? raw.show : DEFAULTS.show,
      }
    }
  } catch {
    // Private mode or bad JSON: fall back to defaults.
  }
  return { ...DEFAULTS }
}

export function setDimensionPrefs(patch) {
  prefs = { ...prefs, ...patch }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Not persisted; still applies for this session.
  }
  listeners.forEach((l) => l())
}

function subscribe(l) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useDimensionPrefs() {
  return useSyncExternalStore(subscribe, () => prefs, () => prefs)
}
