import React, { useEffect, useMemo, useSyncExternalStore } from 'react'
import * as THREE from 'three'
import { FileImage } from 'lucide-react'

// The original floor plan drawing shown under the AI-analyzed plan, with adjustable opacity (like 2d_floorplan's
// underlay). An imported space keeps it as underlay = { src, x, y, w, h }: a JPEG data URL and the rectangle it
// covers, in meters, in the space's own coordinates (x, y = top-left corner; plan y is world z).
//   zone:          drawing coordinates, the same frame as each room's planX / planZ and the zone's walls
//   direct space:  centered on the space
// A room of an imported zone shows its own part of the zone's drawing (underlayFor).

// Image for underlay.src: the drawing canvas scaled down to keep planner files small.
export function compactDrawing(canvas, maxSide = 2000, quality = 0.72) {
  const k = Math.min(1, maxSide / Math.max(canvas.width, canvas.height))
  const c = document.createElement('canvas')
  c.width = Math.round(canvas.width * k)
  c.height = Math.round(canvas.height * k)
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', quality)
}

// The drawing for the space being viewed: its own, or its part of the parent zone's drawing.
export function underlayFor(space, parent) {
  if (space?.underlay?.src) return space.underlay
  const u = parent?.underlay
  if (!u?.src || !Number.isFinite(space?.planX) || !Number.isFinite(space?.planZ)) return null
  return { ...u, x: u.x - space.planX, y: u.y - space.planZ }
}

// Show / hide and opacity, per drawing, for this session (shared by the 2D and 3D views of the same space).
const settings = new Map() // key -> { show, opacity }
const listeners = new Set()
const DEFAULT = { show: true, opacity: 0.5 }
const emit = () => listeners.forEach((l) => l())
export function useDrawingOverlay(key) {
  const value = useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l) },
    () => settings.get(key) || DEFAULT
  )
  const set = (patch) => { settings.set(key, { ...(settings.get(key) || DEFAULT), ...patch }); emit() }
  return [value, set]
}

// The control: a Plan overlay toggle and, while shown, an opacity slider.
export function DrawingOverlayControl({ overlay, onChange, className = '' }) {
  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <button
        type="button"
        aria-pressed={overlay.show}
        onClick={() => onChange({ show: !overlay.show })}
        title={overlay.show ? 'Hide the uploaded plan' : 'Show your uploaded plan under the layout'}
        className={`inline-flex items-center gap-1.5 font-semibold transition cursor-pointer ${
          overlay.show ? 'text-amber-700 dark:text-amber-300' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <FileImage className="h-3.5 w-3.5" />
        Plan overlay
      </button>
      {overlay.show && (
        <label className="inline-flex items-center gap-1.5">
          <span className="sr-only">Plan overlay opacity</span>
          <input
            type="range"
            min="0.1"
            max="1"
            step="0.05"
            value={overlay.opacity}
            onChange={(e) => onChange({ opacity: Number(e.target.value) })}
            className="h-1 w-20 cursor-pointer accent-amber-500"
          />
          <span className="w-8 tabular-nums text-[10px] text-slate-500 dark:text-slate-400">{Math.round(overlay.opacity * 100)}%</span>
        </label>
      )}
    </div>
  )
}

// Inside a <Canvas>: the drawing laid flat just above the floor, under walls and products.
export function DrawingPlane({ underlay, opacity, y = 0.02 }) {
  const texture = useMemo(() => {
    const t = new THREE.TextureLoader().load(underlay.src)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return t
  }, [underlay.src])
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[underlay.x + underlay.w / 2, y, underlay.y + underlay.h / 2]}
      renderOrder={1}
      raycast={() => null}
    >
      <planeGeometry args={[underlay.w, underlay.h]} />
      <meshBasicMaterial map={texture} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </mesh>
  )
}
