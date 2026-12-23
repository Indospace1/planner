import React, { Component, Suspense, startTransition, useEffect, useMemo, useRef, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { applyMetalReflections, applySwatchesToScene, makeSolidPartsOpaque } from '../utils/materialUtils'
import { optimizedGlbUrl } from '../services/glbProxy'
import { loadModel, useModelUrl } from '../services/modelLoader'
import { useQuality } from '../services/quality'
import { scheduleBoundsTrees } from '../utils/raycastBvh'
import { revealWhenReady } from '../utils/revealModel'

// Parts with this many triangles or more cast and receive no shadows (same limit as 2d_floorplan).
const SHADOW_MAX_TRIS = 25000

// Cache glTF material index maps and bounding box metrics per loaded gltf.scene
const sceneMetricsCache = new WeakMap()
const sceneMaterialIndexCache = new WeakMap()

function getSceneMetrics(scene, fallbackDimensions) {
  if (sceneMetricsCache.has(scene)) {
    return sceneMetricsCache.get(scene)
  }
  const box = new THREE.Box3().setFromObject(scene)
  const size = new THREE.Vector3()
  box.getSize(size)

  const valid =
    Number.isFinite(box.min.y) &&
    Number.isFinite(size.x) &&
    Number.isFinite(size.z) &&
    (size.x > 0.01 || size.z > 0.01)

  const center = new THREE.Vector3()
  box.getCenter(center)
  const metrics = valid
    ? {
        xOffset: -center.x,
        yOffset: Math.abs(box.min.y) > 0.005 ? -box.min.y : 0,
        zOffset: -center.z,
        ringRadius: Math.max(size.x, size.z, 0.5) * 0.58,
      }
    : {
        xOffset: 0,
        zOffset: 0,
        yOffset: 0,
        ringRadius:
          Math.max(
            fallbackDimensions?.width || 1,
            fallbackDimensions?.depth || 1
          ) * 0.6,
      }

  sceneMetricsCache.set(scene, metrics)
  return metrics
}

/**
 * Synchronously resolves each Three.js Material in `gltf.scene` to its exact
 * glTF material array index (`texture_idx`). Uses `gltf.parser.associations`
 * first so materials cloned by GLTFLoader.assignFinalMaterial (normal maps,
 * vertex colors, flat shading) still resolve to their exact glTF material index.
 */
function getSceneMaterialIndexMap(gltf) {
  if (!gltf?.scene) return new Map()
  if (sceneMaterialIndexCache.has(gltf.scene)) {
    return sceneMaterialIndexCache.get(gltf.scene)
  }

  const map = new Map()
  const associations = gltf.parser?.associations
  const jsonMaterials = gltf.parser?.json?.materials

  gltf.scene.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    mats.forEach((mat) => {
      if (!mat || map.has(mat)) return

      const assoc = associations?.get(mat)
      if (assoc && typeof assoc.materials === 'number') {
        map.set(mat, assoc.materials)
        return
      }

      if (Array.isArray(jsonMaterials) && mat.name) {
        const nameIdx = jsonMaterials.findIndex((m) => m?.name === mat.name)
        if (nameIdx !== -1) {
          map.set(mat, nameIdx)
        }
      }
    })
  })

  // Fallback for any remaining unmapped materials: assign traversal order
  const usedIndices = new Set(map.values())
  let nextIdx = 0
  gltf.scene.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    mats.forEach((mat) => {
      if (mat && !map.has(mat)) {
        while (usedIndices.has(nextIdx)) nextIdx += 1
        map.set(mat, nextIdx)
        usedIndices.add(nextIdx)
        nextIdx += 1
      }
    })
  })

  sceneMaterialIndexCache.set(gltf.scene, map)
  return map
}

class GlbErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(err) {
    console.warn('[GlbFurnitureMesh] Failed to load GLB:', this.props.glbUrl, err)
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback
      const { dimensions, color } = this.props
      const w = dimensions?.width || 1
      const h = dimensions?.height || 0.75
      const d = dimensions?.depth || 1
      return (
        <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial
            color={color || '#94a3b8'}
            roughness={0.8}
            wireframe={false}
          />
        </mesh>
      )
    }
    return this.props.children
  }
}

// The optimized model URL at the chosen quality (services/quality.js). When only the quality changes, the model on
// screen stays until the new copy has downloaded, then swaps, like changing video resolution. A copy that fails to
// download is not swapped in. A different product shows straight away.
const withoutQuality = (url) => url?.replace(/&q=\w+$/, '')
function useQualityModelUrl(glbUrl, label) {
  const { level, ready } = useQuality()
  const wanted = glbUrl && ready ? optimizedGlbUrl(glbUrl, level) : null
  const [shown, setShown] = useState(wanted)
  const sameModel = Boolean(shown) && withoutQuality(shown) === withoutQuality(wanted)
  useEffect(() => {
    if (!wanted || wanted === shown) return
    if (!sameModel) { setShown(wanted); return }
    let live = true
    const entry = loadModel(wanted, label)
    entry.promise.then(() => {
      if (live && !entry.error) startTransition(() => setShown(wanted))
    })
    return () => { live = false }
  }, [wanted, shown, sameModel, label])
  return sameModel ? shown : wanted
}

function LoadingPlaceholder({ dimensions }) {
  const w = dimensions?.width || 1
  const h = dimensions?.height || 0.6
  const d = dimensions?.depth || 1
  return (
    <mesh position={[0, h / 2, 0]}>
      <boxGeometry args={[w * 0.85, h * 0.6, d * 0.85]} />
      <meshStandardMaterial color="#cbd5e1" transparent opacity={0.35} />
    </mesh>
  )
}

function LoadedGlbModel({ url, item, product, isSelected, onRotateStart }) {
  // Downloaded with progress (loading bar), then handed to the 3D loader as a local object URL.
  const modelUrl = useModelUrl(url, product.name || product.sku || 'Product')
  const gltf = useGLTF(modelUrl)
  const invalidate = useThree((state) => state.invalidate)
  const gl = useThree((state) => state.gl)
  const get = useThree((state) => state.get)
  const [ready, setReady] = useState(false)

  const materialIndexMap = useMemo(
    () => getSceneMaterialIndexMap(gltf),
    [gltf]
  )

  const metrics = useMemo(
    () => getSceneMetrics(gltf.scene, product.dimensions),
    [gltf.scene, product.dimensions]
  )

  // Clone scene graph per placed instance (shares GPU geometries)
  const clonedScene = useMemo(() => {
    makeSolidPartsOpaque(gltf.scene) // before copying, so every copy and finish gets it
    const clone = gltf.scene.clone(true)
    // The 2D plan finds the loaded, finish-applied model by this tag to draw its top view (utils/planIcons.js).
    clone.userData.planModel = true
    clone.traverse((obj) => {
      if (obj.isMesh) {
        // Like 2d_floorplan (items3d.js): heavy parts such as wicker and rope weaves skip shadows, which would
        // draw them a second time every frame.
        const g = obj.geometry
        const tris = (g?.index ? g.index.count : g?.attributes.position?.count ?? 0) / 3
        obj.castShadow = tris < SHADOW_MAX_TRIS
        obj.receiveShadow = tris < SHADOW_MAX_TRIS
        obj.userData.__origMaterial = obj.material
      }
      // The parts inside a product never move on their own: freeze their transforms so three.js skips
      // recomputing them each frame. The clone's root stays live (its position is set from props).
      if (obj !== clone) {
        obj.updateMatrix()
        obj.matrixAutoUpdate = false
      }
    })
    return clone
  }, [gltf.scene])

  // Index the model's triangles for fast picking (aiming dot, hover, clicks), once the browser is idle.
  useEffect(() => scheduleBoundsTrees(gltf.scene), [gltf.scene])

  // Initialize default swatches & re-apply ApplyColor / ApplyTexture on swatch change
  useEffect(() => {
    applySwatchesToScene(
      clonedScene,
      materialIndexMap,
      product.variants,
      item.swatches,
      {
        cacheScope: product.glbUrl,
        onTextureReady: invalidate,
      }
    )
    // Metal finishes (aluminium, steel) need something to reflect, or they render black.
    applyMetalReflections(clonedScene, gl)
    invalidate()
  }, [clonedScene, materialIndexMap, product.glbUrl, product.variants, item.swatches, invalidate, gl])

  // Runs after the finishes above are applied, so the shaders built are the ones shown. Only the first time: a
  // later quality or finish change swaps in place.
  useEffect(() => {
    if (ready) return
    const { scene, camera } = get()
    return revealWhenReady({ gl, scene, camera, model: clonedScene, source: gltf.scene, show: () => setReady(true) })
  }, [ready, clonedScene, gltf.scene, gl, get])

  return (
    <>
      {/* Mounted while hidden, so the 2D plan can already draw its top view. */}
      <group visible={ready}>
        <primitive object={clonedScene} position={[metrics.xOffset, metrics.yOffset, metrics.zOffset]} />
      </group>
      {!ready && <LoadingPlaceholder dimensions={product.dimensions} />}
      {isSelected && (
        <RotateRing radius={metrics.ringRadius} onRotateStart={onRotateStart && ((ev) => onRotateStart(item.instanceId, ev))} />
      )}
    </>
  )
}

// Rotate cursor shown over the ring: a dark circular arrow with a white outline (falls back to grab).
const ROTATE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
    '<g stroke="white" stroke-width="4.5"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></g>' +
    '<g stroke="#1e293b" stroke-width="2"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></g></svg>'
)}") 12 12, grab`

// Selection ring under a product, like 2d_floorplan's rotate handle: drag the ring, or the knob at the
// product's front (+Z), to turn it. A wider invisible band takes the pointer so the ring is easy to grab.
function RotateRing({ radius, onRotateStart }) {
  const [hover, setHover] = useState(false)
  const invalidate = useThree((state) => state.invalidate)
  const knob = Math.max(0.055, radius * 0.1)
  const active = hover && onRotateStart
  const color = active ? '#fbbf24' : '#f59e0b'
  const handlers = onRotateStart
    ? {
        onPointerDown: (e) => {
          if (e.button !== 0) return
          e.stopPropagation()
          onRotateStart(e.nativeEvent)
        },
        onPointerOver: (e) => {
          e.stopPropagation()
          setHover(true)
          invalidate()
          document.body.style.cursor = ROTATE_CURSOR
        },
        onPointerOut: () => {
          setHover(false)
          invalidate()
          if (document.body.style.cursor.startsWith('url(')) {
            document.body.style.cursor = 'auto'
          }
        },
      }
    : {}

  return (
    <group position={[0, 0.025, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <ringGeometry args={[radius * (active ? 0.85 : 0.88), radius, 48]} />
        <meshBasicMaterial color={color} transparent opacity={active ? 1 : 0.9} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {onRotateStart && (
        <>
          {/* Front knob with a short stem, like 2d_floorplan */}
          <mesh position={[0, 0.002, radius + knob * 1.6]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
            <circleGeometry args={[knob * (active ? 1.15 : 1), 24]} />
            <meshBasicMaterial color={color} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.003, radius + knob * 1.6]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
            <circleGeometry args={[knob * 0.45, 20]} />
            <meshBasicMaterial color="#ffffff" side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.001, radius + knob * 0.3]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
            <planeGeometry args={[knob * 0.35, knob * 1.2]} />
            <meshBasicMaterial color={color} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          {/* Invisible hit areas: a wide band around the ring and a disc over the knob */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} {...handlers}>
            <ringGeometry args={[radius * 0.72, radius * 1.14, 48]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 0.004, radius + knob * 1.6]} rotation={[-Math.PI / 2, 0, 0]} {...handlers}>
            <circleGeometry args={[knob * 2, 20]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
        </>
      )}
    </group>
  )
}

export default function GlbFurnitureMesh({
  item,
  product,
  isSelected,
  isDrawMode,
  onSelect,
  onDragStart,
  onRotateStart,
  onHover,
  onContextMenu,
  registerGroup,
}) {
  const groupRef = useRef()

  // The canvas moves this group directly while the product is dragged, then saves the position once.
  useEffect(() => {
    if (!registerGroup) return
    registerGroup(item.instanceId, groupRef.current)
    return () => registerGroup(item.instanceId, null)
  }, [registerGroup, item.instanceId])

  const optimizedUrl = useQualityModelUrl(product?.glbUrl, product?.name || product?.sku || 'Product')

  if (!product?.glbUrl || !optimizedUrl) return null

  // Optimized copy from the /api/glb proxy first; if that fails, the original file; if that fails too, a box.
  const model = (url) => (
    <Suspense fallback={<LoadingPlaceholder dimensions={product.dimensions} />}>
      <LoadedGlbModel url={url} item={item} product={product} isSelected={isSelected} onRotateStart={isDrawMode ? undefined : onRotateStart} />
    </Suspense>
  )
  const boxProps = {
    glbUrl: product.glbUrl,
    dimensions: product.dimensions,
    color: item.color || product.defaultColor,
  }

  return (
    <group
      ref={groupRef}
      position={[item.x, (Number(item.y) || 0) + (Number(item.lift) || 0), item.z]}
      rotation={[0, item.rotation || 0, 0]}
      onClick={(e) => {
        if (isDrawMode) return
        // A drag that started on an unselected product turned the camera; don't select it on release.
        if (e.delta > 4) return
        e.stopPropagation()
        // Shift+click adds the product to the selection or takes it out (multi-select).
        onSelect(item.instanceId, e.nativeEvent?.shiftKey)
        document.body.style.cursor = 'grab' // selected now, so the next press drags it
      }}
      onContextMenu={(e) => {
        // Right-click opens the finish pop-up; a right-drag pans the camera instead.
        if (isDrawMode || !onContextMenu || e.delta > 4) return
        e.stopPropagation()
        e.nativeEvent.preventDefault()
        onContextMenu(item.instanceId, e.nativeEvent.clientX, e.nativeEvent.clientY)
      }}
      onPointerDown={(e) => {
        if (isDrawMode || e.button !== 0) return
        // Click first, then drag: only a selected product moves. On an unselected one the press goes on to
        // the camera (a drag orbits), and the click that follows selects it.
        if (!isSelected) return
        // Shift+press is a multi-select click, not a drag.
        if (e.nativeEvent?.shiftKey) return
        e.stopPropagation()
        onDragStart(item.instanceId, e.nativeEvent)
      }}
      onPointerOver={(e) => {
        if (isDrawMode) return
        e.stopPropagation()
        document.body.style.cursor = isSelected ? 'grab' : 'pointer'
        onHover?.(item.instanceId)
      }}
      onPointerOut={() => {
        document.body.style.cursor = isDrawMode ? 'crosshair' : 'auto'
        onHover?.(null)
      }}
    >
      {optimizedUrl === product.glbUrl ? (
        <GlbErrorBoundary {...boxProps}>{model(product.glbUrl)}</GlbErrorBoundary>
      ) : (
        <GlbErrorBoundary
          {...boxProps}
          glbUrl={optimizedUrl}
          fallback={<GlbErrorBoundary {...boxProps}>{model(product.glbUrl)}</GlbErrorBoundary>}
        >
          {model(optimizedUrl)}
        </GlbErrorBoundary>
      )}
    </group>
  )
}
