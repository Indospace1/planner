import * as THREE from 'three'
import { getModelProgress } from '../services/modelLoader'
import { modelsWaitingToShow } from './revealModel'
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

const needsTree = (obj) => {
  const g = obj.isMesh && !obj.isSkinnedMesh && !obj.isInstancedMesh ? obj.geometry : null
  return Boolean(g && !g.boundsTree && g.attributes.position && triangleCount(g) >= MIN_TRIANGLES)
}

// Builds a bounds tree for each heavy mesh under root that has none yet. Geometry is shared between copies of
// the same product, so each model is indexed once.
export function ensureBoundsTrees(root) {
  root.traverse((obj) => {
    if (needsTree(obj)) obj.geometry.computeBoundsTree()
  })
}

// Same, but in the background: starts once every model has been downloaded and shown, because building trees
// takes seconds of page time for a full floor. Then in short turns while the browser is idle, so the page stays
// responsive. Until a model has its tree, picking it uses the slower normal raycast.
const RECHECK_MS = 300
const QUIET_MS = 800 // a downloaded model is still being unpacked for a moment before it counts as waiting to show
const TURN_MS = 30
const queue = new Map() // root -> how many placed copies want it
let timer = 0
let lastBusy = 0

const whenIdle = (fn) =>
  typeof window.requestIdleCallback === 'function'
    ? window.requestIdleCallback(fn, { timeout: 2000 })
    : window.setTimeout(fn, 50)

function step() {
  timer = 0
  if (!queue.size) return
  if (getModelProgress().length || modelsWaitingToShow()) lastBusy = performance.now()
  if (performance.now() - lastBusy < QUIET_MS) {
    timer = window.setTimeout(step, RECHECK_MS)
    return
  }
  const end = performance.now() + TURN_MS
  while (queue.size && performance.now() < end) {
    const [root] = queue.keys()
    let mesh = null
    root.traverse((obj) => { if (!mesh && needsTree(obj)) mesh = obj })
    if (mesh) mesh.geometry.computeBoundsTree()
    else queue.delete(root)
  }
  if (queue.size) timer = whenIdle(step) || 1
}

// Returns a cancel function.
export function scheduleBoundsTrees(root) {
  queue.set(root, (queue.get(root) || 0) + 1)
  lastBusy = performance.now()
  if (!timer) timer = window.setTimeout(step, RECHECK_MS)
  return () => {
    const left = (queue.get(root) || 0) - 1
    if (left > 0) queue.set(root, left)
    else queue.delete(root)
  }
}
