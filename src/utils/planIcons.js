import * as THREE from 'three'

// Top-view pictures of products for the 2D plan, like 2d_floorplan's topIcon (items3d.js): the product's own
// model seen straight down, so the plan shows the real shape and finish. The 3D view keeps every product
// loaded (with its chosen finishes) while the plan is shown; each picture is drawn from that model with the 3D
// view's own renderer, into a corner of its hidden canvas, then copied out. No second WebGL context, and nothing
// is uploaded to the GPU twice.
//
// One picture per product + finishes (key). { canvas, x0, z0, w, d, h } gives its footprint around the
// product's origin, in meters (x0, z0: the top-left corner, on the screen's left and top).

const icons = new Map() // key -> { canvas, x0, z0, w, d, h, stale }
const MAX_PX = 384 // longest side of a picture
const MAX_PX_PER_M = 220

let scene = null
let camera = null
const box = new THREE.Box3()
const size = new THREE.Vector3()
const center = new THREE.Vector3()
const clear = new THREE.Color()
const viewport = new THREE.Vector4()
const drawSize = new THREE.Vector2()

function iconScene() {
  if (scene) return scene
  scene = new THREE.Scene()
  // About the 3D view's light, from above, so finishes read the same.
  scene.add(new THREE.AmbientLight('#ffffff', 0.9))
  scene.add(new THREE.HemisphereLight('#ffffff', '#cbd5e1', 0.7))
  const sun = new THREE.DirectionalLight('#ffffff', 1.1)
  sun.position.set(0.35, 1, 0.55)
  scene.add(sun)
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100)
  camera.up.set(0, 0, -1) // the top of the picture is -z, as on the plan
  return scene
}

// Image textures of the model that have not arrived yet: the picture would miss its finish.
function texturesPending(model) {
  let pending = false
  model.traverse((o) => {
    if (pending || !o.isMesh) return
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    for (const m of mats) {
      const img = m?.map?.image
      if (m?.map && (!img || (img instanceof HTMLImageElement && !img.complete))) pending = true
    }
  })
  return pending
}

// Draws model (the loaded product, tagged userData.planModel by GlbFurnitureMesh) from above with gl.
function render(gl, model) {
  const parent = model.parent
  if (!parent) return null
  const sc = iconScene()
  sc.add(model) // takes it out of the product's group for a moment; put back below
  try {
    sc.updateMatrixWorld(true)
    box.setFromObject(model)
    if (box.isEmpty()) return null
    box.getSize(size)
    box.getCenter(center)
    const w = Math.max(size.x, 0.02), d = Math.max(size.z, 0.02)
    const k = Math.min(MAX_PX_PER_M, MAX_PX / Math.max(w, d))
    const pr = gl.getPixelRatio()
    const buf = gl.domElement
    const W = Math.max(4, Math.min(Math.round(w * k), buf.width))
    const H = Math.max(4, Math.min(Math.round(d * k), buf.height))

    camera.left = -w / 2
    camera.right = w / 2
    camera.top = d / 2
    camera.bottom = -d / 2
    camera.near = 0.01
    camera.far = size.y + 20
    camera.position.set(center.x, box.max.y + 10, center.z)
    camera.lookAt(center.x, box.min.y, center.z)
    camera.updateProjectionMatrix()

    gl.getViewport(viewport)
    gl.getSize(drawSize)
    gl.getClearColor(clear)
    const clearAlpha = gl.getClearAlpha()
    const target = gl.getRenderTarget()
    const autoClear = gl.autoClear
    gl.setRenderTarget(null)
    gl.autoClear = false
    gl.setScissorTest(true)
    gl.setViewport(0, 0, W / pr, H / pr)
    gl.setScissor(0, 0, W / pr, H / pr)
    gl.setClearColor(0x000000, 0)
    gl.clear(true, true, true)
    gl.render(sc, camera)

    // The drawing buffer is valid until the browser shows it, so copy it out now. Its origin is bottom-left.
    const out = document.createElement('canvas')
    out.width = W
    out.height = H
    out.getContext('2d').drawImage(buf, 0, buf.height - H, W, H, 0, 0, W, H)

    gl.setScissorTest(false)
    gl.setViewport(0, 0, drawSize.x, drawSize.y)
    gl.setClearColor(clear, clearAlpha)
    gl.autoClear = autoClear
    gl.setRenderTarget(target)
    // The model's own offset (GlbFurnitureMesh centres it) is in its position, so the box is around the product's
    // origin already.
    return { canvas: out, x0: box.min.x, z0: box.min.z, w, d, h: box.max.y }
  } finally {
    parent.add(model)
  }
}

// The loaded model inside a product's 3D group, or null while it loads (or when it failed and shows a box).
export function findPlanModel(group) {
  if (!group) return null
  let found = null
  group.traverse((o) => {
    if (!found && o.userData?.planModel) found = o
  })
  return found
}

// The picture for key, drawing it now if needed (budget: how many may still be drawn this frame, { n }).
// Returns null until there is one. A picture taken before its textures arrived is redrawn later.
export function planIcon(key, group, gl, budget) {
  const have = icons.get(key)
  if (have && !have.stale) return have
  if (!gl || budget.n <= 0) return have || null
  const model = findPlanModel(group)
  if (!model) return have || null
  budget.n -= 1
  const pending = texturesPending(model)
  const made = render(gl, model)
  if (!made) return have || null
  made.stale = pending
  icons.set(key, made)
  return made
}

// One key per product + finishes, so every copy with the same finishes shares a picture.
export function planIconKey(item, product) {
  return `${product?.glbUrl || item.productId}|${item.swatches ? JSON.stringify(item.swatches) : ''}`
}
