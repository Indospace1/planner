import * as THREE from 'three'
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh'

// Fast picking for dense product models. Plain three.js raycasting tests every triangle of a mesh the ray's
// bounding sphere touches, so aiming at a 200k-triangle wicker sofa ran 200k tests per mouse move (the
// walkthrough dot, hover and clicks). With a bounds tree (BVH) a ray only visits the triangles near it.
// Meshes without a tree fall back to the normal raycast.
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree
THREE.Mesh.prototype.raycast = acceleratedRaycast

// Below this, a plain raycast is already cheap; skip the tree's memory.
const MIN_TRIANGLES = 2000

const triangleCount = (g) => (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3

// Builds a bounds tree for each heavy mesh under root that has none yet. Geometry is shared between copies of
// the same product, so each model is indexed once.
export function ensureBoundsTrees(root) {
  root.traverse((obj) => {
    const g = obj.isMesh && !obj.isSkinnedMesh && !obj.isInstancedMesh ? obj.geometry : null
    if (!g || g.boundsTree || !g.attributes.position || triangleCount(g) < MIN_TRIANGLES) return
    g.computeBoundsTree()
  })
}

// Same, when the browser is idle, so loading a model does not stutter. Returns a cancel function.
export function scheduleBoundsTrees(root) {
  const run = () => ensureBoundsTrees(root)
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: 2000 })
    return () => window.cancelIdleCallback(id)
  }
  const id = window.setTimeout(run, 200)
  return () => window.clearTimeout(id)
}
