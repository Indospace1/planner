import React, { Component, Suspense, useEffect, useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { applySwatchesToScene } from '../utils/materialUtils'
import { optimizedGlbUrl } from '../services/glbProxy'
import { useModelUrl } from '../services/modelLoader'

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

  const metrics = valid
    ? {
        yOffset: Math.abs(box.min.y) > 0.005 ? -box.min.y : 0,
        ringRadius: Math.max(size.x, size.z, 0.5) * 0.58,
      }
    : {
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

function LoadedGlbModel({ url, item, product, isSelected }) {
  // Downloaded with progress (loading bar), then handed to the 3D loader as a local object URL.
  const modelUrl = useModelUrl(url, product.name || product.sku || 'Product')
  const gltf = useGLTF(modelUrl)
  const invalidate = useThree((state) => state.invalidate)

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
    const clone = gltf.scene.clone(true)
    clone.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true
        obj.receiveShadow = true
        obj.userData.__origMaterial = obj.material
      }
    })
    return clone
  }, [gltf.scene])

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
    invalidate()
  }, [clonedScene, materialIndexMap, product.glbUrl, product.variants, item.swatches, invalidate])

  return (
    <>
      <primitive object={clonedScene} position={[0, metrics.yOffset, 0]} />
      {isSelected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
          <ringGeometry
            args={[metrics.ringRadius * 0.88, metrics.ringRadius, 36]}
          />
          <meshBasicMaterial
            color="#f59e0b"
            transparent
            opacity={0.9}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </>
  )
}

export default function GlbFurnitureMesh({
  item,
  product,
  isSelected,
  isDrawMode,
  onSelect,
  onDragStart,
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

  if (!product?.glbUrl) return null

  // Optimized copy from the /api/glb proxy first; if that fails, the original file; if that fails too, a box.
  const optimizedUrl = optimizedGlbUrl(product.glbUrl)
  const model = (url) => (
    <Suspense fallback={<LoadingPlaceholder dimensions={product.dimensions} />}>
      <LoadedGlbModel url={url} item={item} product={product} isSelected={isSelected} />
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
      position={[item.x, Number(item.y) || 0, item.z]}
      rotation={[0, item.rotation || 0, 0]}
      onClick={(e) => {
        if (isDrawMode) return
        e.stopPropagation()
        onSelect(item.instanceId)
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
        // Press and drag moves the product straight away, selected or not (like 2d_floorplan).
        e.stopPropagation()
        onDragStart(item.instanceId, e.nativeEvent)
      }}
      onPointerOver={(e) => {
        if (isDrawMode) return
        e.stopPropagation()
        document.body.style.cursor = 'grab'
      }}
      onPointerOut={() => {
        document.body.style.cursor = isDrawMode ? 'crosshair' : 'auto'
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
