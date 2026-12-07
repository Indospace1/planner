import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Grid, Html, Line, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import {
  Box,
  BrickWall,
  Check,
  Layers,
  PenTool,
  Plus,
  Undo2,
  X,
} from 'lucide-react'
import GlbFurnitureMesh from './GlbFurnitureMesh'
import { computePolygonArea } from '../utils/spaceUtils'
import {
  findFloorMaterial,
  findWallMaterial,
  getSurfaceTexture,
} from '../utils/surfaceMaterials'

function CameraRig({ width, depth, spaceKey, viewMode, controlsRef }) {
  const { camera } = useThree()

  useEffect(() => {
    const maxDim = Math.max(width, depth, 8)
    if (viewMode === '2d') {
      camera.position.set(0, maxDim * 1.28, 0.01)
      camera.lookAt(0, 0, 0)
    } else {
      camera.position.set(maxDim * 0.62, maxDim * 0.68, maxDim * 0.72)
      camera.lookAt(0, 0, 0)
    }
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0)
      controlsRef.current.update()
    }
  }, [width, depth, spaceKey, viewMode, camera, controlsRef])

  return null
}

function FloorSlab({ width, depth, floorMaterial, floorPolygon }) {
  const polygonGeometry = useMemo(() => {
    if (!floorPolygon || floorPolygon.length < 3) return null
    const shape = new THREE.Shape()
    shape.moveTo(floorPolygon[0][0], -floorPolygon[0][1])
    for (let i = 1; i < floorPolygon.length; i++) {
      shape.lineTo(floorPolygon[i][0], -floorPolygon[i][1])
    }
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, {
      depth: 0.14,
      bevelEnabled: false,
    })
  }, [floorPolygon])

  const borderPoints = useMemo(() => {
    if (floorPolygon && floorPolygon.length >= 3) {
      const pts = floorPolygon.map(([x, z]) => [x, 0.015, z])
      pts.push(pts[0])
      return pts
    }
    const hw = width / 2
    const hd = depth / 2
    return [
      [-hw, 0.015, -hd],
      [hw, 0.015, -hd],
      [hw, 0.015, hd],
      [-hw, 0.015, hd],
      [-hw, 0.015, -hd],
    ]
  }, [width, depth, floorPolygon])

  const tileSize = floorMaterial?.tileSize || 1.5
  const surfaceTexture = useMemo(() => {
    if (!floorMaterial?.pattern) return null
    if (polygonGeometry) {
      return getSurfaceTexture(floorMaterial, 1 / tileSize, 1 / tileSize)
    }
    return getSurfaceTexture(
      floorMaterial,
      Math.max(1, width / tileSize),
      Math.max(1, depth / tileSize)
    )
  }, [floorMaterial, width, depth, tileSize, polygonGeometry])

  useEffect(() => {
    return () => {
      if (surfaceTexture) surfaceTexture.dispose()
    }
  }, [surfaceTexture])

  const matColor = surfaceTexture ? '#ffffff' : floorMaterial?.color || '#DDD5C7'
  const roughness = floorMaterial?.roughness ?? 0.65
  const metalness = floorMaterial?.metalness ?? 0.04

  return (
    <group>
      {polygonGeometry ? (
        <mesh
          geometry={polygonGeometry}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, -0.14, 0]}
          receiveShadow
        >
          <meshStandardMaterial
            key={`${floorMaterial?.id || 'default'}-poly`}
            map={surfaceTexture}
            color={matColor}
            roughness={roughness}
            metalness={metalness}
          />
        </mesh>
      ) : (
        <mesh position={[0, -0.07, 0]} receiveShadow>
          <boxGeometry args={[width, 0.14, depth]} />
          <meshStandardMaterial
            key={`${floorMaterial?.id || 'default'}-rect`}
            map={surfaceTexture}
            color={matColor}
            roughness={roughness}
            metalness={metalness}
          />
        </mesh>
      )}

      {/* Subtle architectural floor perimeter */}
      <Line points={borderPoints} color="#d97706" lineWidth={1.6} transparent opacity={0.8} />

      {/* Architectural dimension markers */}
      <Html
        position={[0, 0.05, depth / 2 + 0.9]}
        center
        distanceFactor={Math.max(width, depth) * 1.4}
        zIndexRange={[5, 0]}
      >
        <div className="pointer-events-none select-none rounded bg-white/95 dark:bg-slate-900/85 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30 whitespace-nowrap shadow">
          {width}m
        </div>
      </Html>
      <Html
        position={[width / 2 + 0.9, 0.05, 0]}
        center
        distanceFactor={Math.max(width, depth) * 1.4}
        zIndexRange={[5, 0]}
      >
        <div className="pointer-events-none select-none rounded bg-white/95 dark:bg-slate-900/85 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30 whitespace-nowrap shadow">
          {depth}m
        </div>
      </Html>
    </group>
  )
}

function SubFloorMesh({
  subFloor,
  floorMaterials,
  isSelected,
  isDrawMode,
  isDragging,
  onSelect,
  onDragMove,
}) {
  const mat = findFloorMaterial(subFloor.material, floorMaterials)
  const elevation = subFloor.elevation ?? 0.06
  const points = subFloor.points || []

  const geometry = useMemo(() => {
    if (points.length < 3) return null
    const shape = new THREE.Shape()
    shape.moveTo(points[0][0], -points[0][1])
    for (let i = 1; i < points.length; i++) {
      shape.lineTo(points[i][0], -points[i][1])
    }
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, {
      depth: elevation,
      bevelEnabled: false,
    })
  }, [points, elevation])

  useEffect(() => {
    return () => {
      if (geometry) geometry.dispose()
    }
  }, [geometry])

  const tileSize = mat?.tileSize || 1.5
  const surfaceTexture = useMemo(() => {
    if (!mat?.pattern) return null
    return getSurfaceTexture(mat, 1 / tileSize, 1 / tileSize)
  }, [mat, tileSize])

  useEffect(() => {
    return () => {
      if (surfaceTexture) surfaceTexture.dispose()
    }
  }, [surfaceTexture])

  const borderPoints = useMemo(() => {
    if (points.length < 3) return []
    const pts = points.map(([x, z]) => [x, elevation + 0.012, z])
    pts.push(pts[0])
    return pts
  }, [points, elevation])

  if (!geometry) return null

  return (
    <group>
      <mesh
        geometry={geometry}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.002, 0]}
        castShadow
        receiveShadow
        onClick={(e) => {
          if (isDrawMode || isDragging) return
          e.stopPropagation()
          onSelect({ type: 'subfloor', id: subFloor.id })
        }}
        onPointerMove={(e) => {
          if (!isDragging || isDrawMode) return
          e.stopPropagation()
          if (onDragMove) {
            onDragMove(e.point.x, e.point.z, elevation + 0.002)
          }
        }}
        onPointerOver={(e) => {
          if (isDrawMode || isDragging) return
          e.stopPropagation()
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          if (!isDrawMode && !isDragging) document.body.style.cursor = 'auto'
        }}
      >
        <meshStandardMaterial
          key={`${subFloor.id}-${mat?.id || 'default'}`}
          map={surfaceTexture}
          color={surfaceTexture ? '#ffffff' : mat?.color || '#A97447'}
          roughness={mat?.roughness ?? 0.65}
          metalness={mat?.metalness ?? 0.04}
        />
      </mesh>
      {borderPoints.length >= 2 && (
        <Line
          points={borderPoints}
          color={isSelected ? '#f59e0b' : '#475569'}
          lineWidth={isSelected ? 3 : 1.2}
          transparent
          opacity={isSelected ? 1 : 0.45}
        />
      )}
    </group>
  )
}

function DrawnWallSegment({
  start,
  end,
  height,
  thickness,
  wallMat,
  isSelected,
  isDrawMode,
  onSelectWall,
}) {
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz)

  const isCurtain = Boolean(wallMat?.transparent)
  const effectiveThickness = thickness

  const texture = useMemo(() => {
    if (!wallMat || length < 0.05) return null
    const unitW = isCurtain ? 1.8 : 2.2
    return getSurfaceTexture(wallMat, Math.max(1, length / unitW), 1)
  }, [wallMat, length, isCurtain])

  useEffect(() => {
    return () => {
      if (texture) texture.dispose()
    }
  }, [texture])

  if (length < 0.05) return null

  const mx = (start[0] + end[0]) / 2
  const mz = (start[1] + end[1]) / 2
  const angle = Math.atan2(-dz, dx)
  const frameColor = wallMat?.frameColor || wallMat?.accentColor || '#334155'

  return (
    <group position={[mx, 0, mz]} rotation={[0, angle, 0]}>
      <mesh
        position={[0, height / 2, 0]}
        castShadow={!isCurtain}
        receiveShadow
        onClick={(e) => {
          if (isDrawMode) return
          e.stopPropagation()
          onSelectWall()
        }}
        onPointerOver={(e) => {
          if (isDrawMode) return
          e.stopPropagation()
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => {
          if (!isDrawMode) document.body.style.cursor = 'auto'
        }}
      >
        <boxGeometry args={[length + effectiveThickness * 0.4, height, effectiveThickness]} />
        <meshStandardMaterial
          key={`${wallMat?.id || 'default'}-${length.toFixed(2)}`}
          map={texture}
          color={texture ? '#ffffff' : wallMat?.color || '#9C6B43'}
          roughness={wallMat?.roughness ?? 0.7}
          metalness={wallMat?.metalness ?? 0.05}
          transparent={isCurtain}
          opacity={wallMat?.opacity ?? 1}
        />
      </mesh>

      {isCurtain && (
        <>
          <mesh position={[0, height + 0.035, 0]}>
            <boxGeometry args={[length + effectiveThickness * 0.5, 0.07, effectiveThickness + 0.04]} />
            <meshStandardMaterial color={frameColor} roughness={0.35} metalness={0.65} />
          </mesh>
          <mesh position={[0, 0.035, 0]}>
            <boxGeometry args={[length + effectiveThickness * 0.5, 0.07, effectiveThickness + 0.04]} />
            <meshStandardMaterial color={frameColor} roughness={0.35} metalness={0.65} />
          </mesh>
        </>
      )}

      {isSelected && (
        <mesh position={[0, height + (isCurtain ? 0.09 : 0.03), 0]}>
          <boxGeometry args={[length + effectiveThickness * 0.6, 0.05, effectiveThickness + 0.06]} />
          <meshBasicMaterial color="#f59e0b" />
        </mesh>
      )}
    </group>
  )
}

function DrawnWallMesh({ wall, isSelected, isDrawMode, onSelect }) {
  const wallMat = findWallMaterial(wall.material) || findWallMaterial('wall-wpc-teak')
  const points = wall.points || []
  const height = wall.height ?? 3.0
  const thickness = wall.thickness ?? 0.16

  if (points.length < 2) return null

  const baseLine = points.map(([x, z]) => [x, 0.025, z])

  return (
    <group>
      {points.slice(0, -1).map((start, idx) => (
        <DrawnWallSegment
          key={`${wall.id}-seg-${idx}`}
          start={start}
          end={points[idx + 1]}
          height={height}
          thickness={thickness}
          wallMat={wallMat}
          isSelected={isSelected}
          isDrawMode={isDrawMode}
          onSelectWall={() => onSelect({ type: 'wall', id: wall.id })}
        />
      ))}
      {isSelected && (
        <Line points={baseLine} color="#f59e0b" lineWidth={3} />
      )}
    </group>
  )
}

function DraftDrawOverlay({ drawMode, draftPoints }) {
  if (!draftPoints.length) return null
  const isWall = drawMode === 'wall'
  const linePts = draftPoints.map(([x, z]) => [x, 0.09, z])
  if (!isWall && draftPoints.length >= 3) {
    linePts.push([draftPoints[0][0], 0.09, draftPoints[0][1]])
  }

  const previewGeometry = useMemo(() => {
    if (isWall || draftPoints.length < 3) return null
    const shape = new THREE.Shape()
    shape.moveTo(draftPoints[0][0], -draftPoints[0][1])
    for (let i = 1; i < draftPoints.length; i++) {
      shape.lineTo(draftPoints[i][0], -draftPoints[i][1])
    }
    shape.closePath()
    return new THREE.ShapeGeometry(shape)
  }, [isWall, draftPoints])

  useEffect(() => {
    return () => {
      if (previewGeometry) previewGeometry.dispose()
    }
  }, [previewGeometry])

  return (
    <group>
      {previewGeometry && (
        <mesh
          geometry={previewGeometry}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.05, 0]}
        >
          <meshBasicMaterial color="#f59e0b" transparent opacity={0.22} side={THREE.DoubleSide} />
        </mesh>
      )}
      {draftPoints.map(([x, z], idx) => (
        <mesh key={idx} position={[x, 0.1, z]}>
          <sphereGeometry args={[0.2, 16, 16]} />
          <meshBasicMaterial color={idx === 0 ? '#10b981' : isWall ? '#0284c7' : '#f59e0b'} />
        </mesh>
      ))}
      {linePts.length >= 2 && (
        <Line
          points={linePts}
          color={isWall ? '#0284c7' : '#d97706'}
          lineWidth={isWall ? 3.5 : 2.5}
        />
      )}
    </group>
  )
}

export default function SpaceCanvas3D({
  isDark,
  project,
  parentSpace,
  activeSpace,
  productsMap,
  floorMaterials,
  selectedItemId,
  selectedElement,
  onSelectItem,
  onSelectElement,
  onMoveItem,
  onAddSubFloor,
  onAddWall,
  onOpenAddProduct,
}) {
  const [viewMode, setViewMode] = useState('3d')
  const [drawMode, setDrawMode] = useState(null) // null | 'subfloor' | 'wall'
  const [draftPoints, setDraftPoints] = useState([])
  const [draggingId, setDraggingId] = useState(null)
  const justDraggedRef = useRef(false)
  const controlsRef = useRef()
  const isDrawMode = Boolean(drawMode)

  // Reset draw mode when switching spaces
  useEffect(() => {
    setDrawMode(null)
    setDraftPoints([])
    setDraggingId(null)
  }, [activeSpace?.id])

  if (!activeSpace) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-slate-100 dark:bg-slate-950 p-6 text-center text-slate-500 dark:text-slate-400">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          {project
            ? 'Select a space from the sidebar to inspect its 3D layout.'
            : 'No project loaded yet.'}
        </p>
        {!project && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Create a new project in the left sidebar or load a planner JSON file
            from the top bar.
          </p>
        )}
      </div>
    )
  }

  const {
    width,
    depth,
    multiplier = 1,
    items = [],
    floorPolygon,
    subFloors = [],
    walls = [],
  } = activeSpace
  const floorMat = findFloorMaterial(activeSpace.floorMaterial, floorMaterials)

  const areaSqm = floorPolygon
    ? Math.round(computePolygonArea(floorPolygon))
    : width * depth

  const gridSize = Math.max(width, depth) * 1.45
  const cellSize = Math.max(width, depth) > 60 ? 5 : 1
  const sectionSize = Math.max(width, depth) > 60 ? 20 : 5

  const startDrawMode = (mode) => {
    setViewMode('2d')
    setDrawMode(mode)
    setDraftPoints([])
    onSelectItem(null)
    if (onSelectElement) onSelectElement(null)
  }

  const cancelDrawMode = () => {
    setDrawMode(null)
    setDraftPoints([])
  }

  const applyDrawing = () => {
    if (drawMode === 'subfloor') {
      if (draftPoints.length < 3) return
      if (onAddSubFloor) onAddSubFloor(draftPoints)
    } else if (drawMode === 'wall') {
      if (draftPoints.length < 2) return
      if (onAddWall) onAddWall(draftPoints)
    }
    setDrawMode(null)
    setDraftPoints([])
    setViewMode('3d')
  }

  const handlePlaneClick = (e) => {
    e.stopPropagation()
    if (justDraggedRef.current) return
    if (isDrawMode) {
      const snap = Math.max(width, depth) > 60 ? 1 : 0.5
      const halfW = width / 2
      const halfD = depth / 2
      const clampedX = Math.max(-halfW, Math.min(halfW, e.point.x))
      const clampedZ = Math.max(-halfD, Math.min(halfD, e.point.z))
      const sx = Number((Math.round(clampedX / snap) * snap).toFixed(2))
      const sz = Number((Math.round(clampedZ / snap) * snap).toFixed(2))
      setDraftPoints((prev) => [...prev, [sx, sz]])
      return
    }
    onSelectItem(null)
    if (onSelectElement) onSelectElement(null)
  }

  const moveDraggedItem = (rawX, rawZ, explicitY = null) => {
    if (!draggingId || isDrawMode) return
    justDraggedRef.current = true
    const halfW = width / 2 - 0.35
    const halfD = depth / 2 - 0.35
    const clampedX = Math.max(-halfW, Math.min(halfW, rawX))
    const clampedZ = Math.max(-halfD, Math.min(halfD, rawZ))
    onMoveItem(
      draggingId,
      Number(clampedX.toFixed(2)),
      Number(clampedZ.toFixed(2)),
      explicitY
    )
  }

  const handlePlanePointerMove = (e) => {
    if (!draggingId || isDrawMode) return
    e.stopPropagation()
    moveDraggedItem(e.point.x, e.point.z, null)
  }

  const handlePointerUp = () => {
    if (draggingId) {
      setDraggingId(null)
      document.body.style.cursor = 'auto'
      window.setTimeout(() => {
        justDraggedRef.current = false
      }, 0)
    }
  }

  return (
    <div
      className="relative isolate flex-1 bg-slate-100 dark:bg-gradient-to-b dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 overflow-hidden transition-colors"
      onPointerUp={handlePointerUp}
    >
      {/* Top-Left Space Breadcrumb & Area HUD */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 flex flex-col gap-1.5">
        <div className="pointer-events-auto inline-flex items-center gap-2 rounded-xl bg-white/90 dark:bg-slate-900/85 backdrop-blur-md border border-slate-200 dark:border-slate-700/60 px-3.5 py-2 shadow-md dark:shadow-xl">
          <span className="h-2 w-2 rounded-full bg-amber-500 dark:bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.7)]" />
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span>{project?.name}</span>
            <span>/</span>
            {parentSpace && (
              <>
                <span>{parentSpace.name}</span>
                <span>/</span>
              </>
            )}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {activeSpace.name}
            </span>
          </div>
          <span className="ml-1 rounded-md bg-amber-50 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-slate-700">
            {width}m × {depth}m · {areaSqm.toLocaleString()} m²
          </span>
          {multiplier > 1 && (
            <span className="rounded-md bg-amber-100 dark:bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30">
              × {multiplier} Units
            </span>
          )}
          {floorPolygon && (
            <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
              Custom Floor
            </span>
          )}
        </div>
      </div>

      {/* Top-Right Canvas Controls */}
      <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
        {/* 3D / 2D Plan Switcher */}
        <div className="flex items-center rounded-xl bg-white/90 dark:bg-slate-900/85 backdrop-blur-md border border-slate-200 dark:border-slate-700/60 p-1 shadow-md dark:shadow-xl">
          <button
            onClick={() => setViewMode('3d')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
              viewMode === '3d'
                ? 'bg-slate-900 dark:bg-slate-700 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            3D View
          </button>
          <button
            onClick={() => setViewMode('2d')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
              viewMode === '2d'
                ? 'bg-slate-900 dark:bg-slate-700 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            2D Plan
          </button>
        </div>

        {/* Draw Sub-Floor / Deck & Draw Wall Buttons */}
        {!isDrawMode ? (
          <>
            <button
              onClick={() => startDrawMode('subfloor')}
              className="flex items-center gap-1.5 rounded-xl bg-white/90 dark:bg-slate-900/85 backdrop-blur-md border border-slate-200 dark:border-slate-700/60 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-amber-400 dark:hover:border-amber-500/50 hover:text-amber-700 dark:hover:text-amber-300 transition shadow-md dark:shadow-xl cursor-pointer"
              title="Draw a sub-floor or deck zone on top of this space"
            >
              <PenTool className="h-3.5 w-3.5" />
              Draw Sub-Floor / Deck
            </button>
            <button
              onClick={() => startDrawMode('wall')}
              className="flex items-center gap-1.5 rounded-xl bg-white/90 dark:bg-slate-900/85 backdrop-blur-md border border-slate-200 dark:border-slate-700/60 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-amber-400 dark:hover:border-amber-500/50 hover:text-amber-700 dark:hover:text-amber-300 transition shadow-md dark:shadow-xl cursor-pointer"
              title="Draw partition or curtain walls on top of this space"
            >
              <BrickWall className="h-3.5 w-3.5" />
              Draw Wall
            </button>
          </>
        ) : (
          <button
            onClick={cancelDrawMode}
            className="flex items-center gap-1.5 rounded-xl bg-amber-100 dark:bg-amber-500/20 border border-amber-400 dark:border-amber-500/50 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 transition shadow-md cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            Exit {drawMode === 'wall' ? 'Wall' : 'Sub-Floor'} Draw
          </button>
        )}

        {/* Add Product Popup Trigger */}
        <button
          onClick={onOpenAddProduct}
          className="flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-3.5 py-2 text-xs transition shadow-md shadow-amber-500/25 cursor-pointer"
        >
          <Plus className="h-4 w-4 stroke-[2.5]" />
          Add Product
        </button>
      </div>

      {/* Bottom Helper Bar */}
      {isDrawMode ? (
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-3 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-amber-300 dark:border-amber-500/40 px-4 py-2.5 shadow-xl dark:shadow-2xl">
          <span className="text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
            {drawMode === 'wall'
              ? `Click points inside space to draw wall path (${draftPoints.length} pts)`
              : `Click points inside space to draw sub-floor / deck (${draftPoints.length} pts)`}
          </span>
          <div className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
          <button
            onClick={() => setDraftPoints((p) => p.slice(0, -1))}
            disabled={draftPoints.length === 0}
            className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button
            onClick={applyDrawing}
            disabled={drawMode === 'wall' ? draftPoints.length < 2 : draftPoints.length < 3}
            className="flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-3 py-1 text-xs disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Check className="h-3.5 w-3.5" />
            {drawMode === 'wall' ? 'Apply Wall' : 'Apply Sub-Floor'}
          </button>
          <button
            onClick={cancelDrawMode}
            className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            Cancel
          </button>
        </div>
      ) : (
        <div className="pointer-events-none absolute bottom-4 left-4 z-10 flex items-center gap-2 rounded-lg bg-white/85 dark:bg-slate-900/75 backdrop-blur px-3 py-1.5 text-[11px] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 shadow-xs">
          <span>Click furniture, sub-floors, or walls to select &amp; style</span>
          <span>·</span>
          <span>Drag selected furniture to move</span>
          <span>·</span>
          <span>Scroll to zoom · Right-drag to pan</span>
        </div>
      )}

      {/* Interactive 3D / 2D Canvas */}
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 42, near: 0.2, far: 1200, position: [14, 14, 16] }}
        onPointerMissed={() => {
          if (!isDrawMode) {
            onSelectItem(null)
            if (onSelectElement) onSelectElement(null)
          }
        }}
      >
        <color attach="background" args={[isDark ? '#0b1120' : '#eef2f6']} />
        <ambientLight intensity={isDark ? 0.65 : 0.85} />
        <hemisphereLight
          args={[isDark ? '#f8fafc' : '#ffffff', isDark ? '#1e293b' : '#cbd5e1', isDark ? 0.45 : 0.6]}
        />
        <directionalLight
          position={[Math.max(width, 20) * 0.6, Math.max(width, depth, 20) * 0.9, Math.max(depth, 20) * 0.5]}
          intensity={isDark ? 1.15 : 1.05}
          castShadow
          shadow-mapSize={[1024, 1024]}
        />

        <CameraRig
          width={width}
          depth={depth}
          spaceKey={activeSpace.id}
          viewMode={viewMode}
          controlsRef={controlsRef}
        />

        <OrbitControls
          ref={controlsRef}
          makeDefault
          enabled={!draggingId}
          enableRotate={viewMode === '3d' && !isDrawMode}
          maxPolarAngle={Math.PI / 2 - 0.04}
          minDistance={3}
          maxDistance={Math.max(width, depth) * 3.2}
        />

        {/* Subtle Architectural Reference Grid */}
        <Grid
          position={[0, 0.008, 0]}
          args={[gridSize, gridSize]}
          cellSize={cellSize}
          cellThickness={0.5}
          cellColor={isDark ? (floorMat?.gridColor || '#334155') : '#cbd5e1'}
          sectionSize={sectionSize}
          sectionThickness={1}
          sectionColor={isDark ? '#475569' : '#94a3b8'}
          fadeDistance={Math.max(width, depth) * 2.5}
          fadeStrength={1}
        />

        {/* Invisible interaction plane for floor clicks, drawing, and dragging furniture */}
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.01, 0]}
          onClick={handlePlaneClick}
          onPointerMove={handlePlanePointerMove}
          visible={false}
        >
          <planeGeometry args={[gridSize * 2, gridSize * 2]} />
          <meshBasicMaterial />
        </mesh>

        {/* Rendered Floor Slab / Custom Polygon */}
        <FloorSlab
          width={width}
          depth={depth}
          floorMaterial={floorMat}
          floorPolygon={floorPolygon}
        />

        {/* Drawn Sub-Floors / Decks on top of the main space */}
        {subFloors.map((sf) => (
          <SubFloorMesh
            key={sf.id}
            subFloor={sf}
            floorMaterials={floorMaterials}
            isSelected={
              selectedElement?.type === 'subfloor' && selectedElement.id === sf.id
            }
            isDrawMode={isDrawMode}
            isDragging={Boolean(draggingId)}
            onSelect={(el) => {
              if (justDraggedRef.current) return
              if (onSelectElement) onSelectElement(el)
            }}
            onDragMove={(x, z, y) => moveDraggedItem(x, z, y)}
          />
        ))}

        {/* Drawn Custom Walls on top of the space */}
        {walls.map((w) => (
          <DrawnWallMesh
            key={w.id}
            wall={w}
            isSelected={
              selectedElement?.type === 'wall' && selectedElement.id === w.id
            }
            isDrawMode={isDrawMode}
            onSelect={onSelectElement}
          />
        ))}

        {/* Active Sub-Floor / Wall Drawing Preview */}
        {isDrawMode && (
          <DraftDrawOverlay drawMode={drawMode} draftPoints={draftPoints} />
        )}

        {/* GLB Furniture Instances */}
        <Suspense fallback={null}>
          {items.map((item) => {
            const product = productsMap[item.productId]
            if (!product) return null
            return (
              <GlbFurnitureMesh
                key={item.instanceId}
                item={item}
                product={product}
                isSelected={selectedItemId === item.instanceId}
                isDrawMode={isDrawMode}
                onSelect={onSelectItem}
                onDragStart={(id) => {
                  setDraggingId(id)
                  document.body.style.cursor = 'grabbing'
                }}
              />
            )
          })}
        </Suspense>
      </Canvas>
    </div>
  )
}
