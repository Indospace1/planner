import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

// The 3D views draw only when something changes (Canvas frameloop="demand", like 2d_floorplan's on-demand loop).
// Textures loaded with three.js loaders (finish swatches, the floor plan drawing) arrive later without a React
// change, so this asks every mounted canvas for one more frame whenever the shared loading manager finishes an item.
const redraws = new Set()
let hooked = false

function hookLoadingManager() {
  if (hooked) return
  hooked = true
  const manager = THREE.DefaultLoadingManager
  const prev = manager.onProgress
  manager.onProgress = (...args) => {
    prev?.(...args)
    redraws.forEach((redraw) => redraw())
  }
}

// Inside a <Canvas>.
export default function RedrawOnLoad() {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    hookLoadingManager()
    redraws.add(invalidate)
    return () => redraws.delete(invalidate)
  }, [invalidate])
  return null
}
