import React, { Component, Suspense, useEffect, useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { applySwatchesToScene } from '../utils/materialUtils'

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

function LoadedGlbModel({ item, product, isSelected }) {
  const gltf = useGLTF(product.glbUrl)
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
}) {
  const groupRef = useRef()

  if (!product?.glbUrl) return null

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
      onPointerDown={(e) => {
        if (isDrawMode) return
        if (isSelected && e.button === 0) {
          e.stopPropagation()
          onDragStart(item.instanceId)
        }
      }}
      onPointerOver={(e) => {
        if (isDrawMode) return
        e.stopPropagation()
        document.body.style.cursor = isSelected ? 'grab' : 'pointer'
      }}
      onPointerOut={() => {
        document.body.style.cursor = isDrawMode ? 'crosshair' : 'auto'
      }}
    >
      <GlbErrorBoundary
        glbUrl={product.glbUrl}
        dimensions={product.dimensions}
        color={item.color || product.defaultColor}
      >
        <Suspense fallback={<LoadingPlaceholder dimensions={product.dimensions} />}>
          <LoadedGlbModel
            item={item}
            product={product}
            isSelected={isSelected}
          />
        </Suspense>
      </GlbErrorBoundary>
    </group>
  )
}
