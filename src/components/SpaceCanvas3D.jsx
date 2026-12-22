import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Billboard, Grid, Html, Line, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import {
  Box,
  BrickWall,
  Check,
  ChevronDown,
  Footprints,
  Layers,
  PenTool,
  Plus,
  ImagePlus,
  MousePointerClick,
  Undo2,
  X,
} from 'lucide-react'
import GlbFurnitureMesh from './GlbFurnitureMesh'
import PlanCanvas2D from './PlanCanvas2D'
import { PRODUCT_DRAG_TYPE } from './ProductLibrary'
import SwatchPopup, { variantEntriesOf } from './SwatchPopup'
import SelectedProductCard from './SelectedProductCard'
import SelectedGroupCard from './SelectedGroupCard'
import SelectedElementCard from './SelectedElementCard'
import { cycleWallsView, WallsViewButton, WallsViewController } from './WallsView'
import { QualityController, QualityMenu } from './QualityMenu'
import { canvasPropsFor, useModelQuality } from '../services/quality'
import AiRenderModal from './AiRenderModal'
import CaptureBridge from './CaptureBridge'
import InteriorControls, { DEFAULT_LENS, LENSES, STRAIGHT_LENSES } from './InteriorControls'
import RedrawOnLoad from './RedrawOnLoad'
import { DrawingOverlayControl, DrawingPlane, underlayFor, useDrawingOverlay } from './DrawingOverlay'
import { getItemFinishSummary } from '../utils/materialUtils'
import { computePolygonArea, getSurfaceElevationAt, isPillowProduct } from '../utils/spaceUtils'
import { ensureBoundsTrees } from '../utils/raycastBvh'
import {
  findFloorMaterial,
  findWallMaterial,
  getSurfaceTexture,
} from '../utils/surfaceMaterials'
import { openingCutout } from '../utils/zoneShell'
import { moveOpening, segmentDistance } from '../utils/plan2d'
import { ChainDimensions, DIM_COLOR, DimensionLayer, DimensionsMenu, OverallDimensions, dimensionScale } from './Dimensions'
import { formatArea, formatLength, useDimensionPrefs } from '../utils/units'
import { disposeGroup, openingFittings, wallBodyGeometry, wallJoints } from '../utils/wallMesh'

// Camera buttons. In a top-down 2D plan the left button (or one finger) pans; in 3D it orbits, as usual.
export const PLAN_MOUSE = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
export const ORBIT_MOUSE = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
export const PLAN_TOUCH = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }
export const ORBIT_TOUCH = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }
// A click that ends a camera drag (more than a few pixels of movement) is not a click.
const wasCameraDrag = (e) => e.delta > 4

// Turns a screen point (a product dropped from the library) into a floor point in the space, via the camera.
function DropBridge({ dropRef, invalidateRef }) {
  const { gl, camera } = useThree()
  useEffect(() => {
    const ray = new THREE.Raycaster()
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    const hit = new THREE.Vector3()
    dropRef.current = (clientX, clientY) => {
      const r = gl.domElement.getBoundingClientRect()
      const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      return ray.ray.intersectPlane(floor, hit) ? { x: hit.x, z: hit.z } : null
    }
    // Screen box of a scene object, in client pixels: { left, right, top, bottom }, or null when it is behind
    // the camera. Used to open the finish pop-up beside a product.
    const box = new THREE.Box3()
    const corner = new THREE.Vector3()
    dropRef.current.screenRect = (obj) => {
      if (!obj) return null
      box.setFromObject(obj)
      if (box.isEmpty()) return null
      const r = gl.domElement.getBoundingClientRect()
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
      for (let i = 0; i < 8; i++) {
        corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera)
        if (corner.z > 1) return null
        const x = r.left + ((corner.x + 1) / 2) * r.width
        const y = r.top + ((1 - corner.y) / 2) * r.height
        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
      }
      return { left, right, top, bottom }
    }
    dropRef.current.camera = camera
    // An object's origin (a product's floor centre) in client pixels, or null when it is behind the camera.
    const origin = new THREE.Vector3()
    dropRef.current.screenPoint = (obj) => {
      obj.getWorldPosition(origin).project(camera)
      if (origin.z > 1) return null
      const r = gl.domElement.getBoundingClientRect()
      return { x: r.left + ((origin.x + 1) / 2) * r.width, y: r.top + ((1 - origin.y) / 2) * r.height }
    }
    // The middle of the canvas, in client pixels: the first-person aiming dot.
    dropRef.current.center = () => {
      const r = gl.domElement.getBoundingClientRect()
      return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }
    }
    // Which of the groups (Map key -> object) is nearest under a screen point, or null.
    const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true }
    dropRef.current.pick = (clientX, clientY, groups) => {
      const r = gl.domElement.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera)
      let best = null, bestD = Infinity
      for (const [key, obj] of groups) {
        ensureBoundsTrees(obj) // in case the idle build has not run yet
        const h = ray.intersectObject(obj, true).find((x) => shown(x.object) && x.object.material?.visible !== false)
        if (h && h.distance < bestD) { best = key; bestD = h.distance }
      }
      return best
    }
    // Where a screen point lands on the nearest visible drawn wall, as [x, z], or null. Handles do not count.
    const isWall = (o) => { for (; o; o = o.parent) if (o.userData.wallView) return true; return false }
    dropRef.current.wallPoint = (clientX, clientY, groups) => {
      const r = gl.domElement.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera)
      const h = ray.intersectObjects([...groups.values()], true).find((x) => x.object.isMesh && isWall(x.object) && shown(x.object))
      return h ? [h.point.x, h.point.z] : null
    }
    return () => { dropRef.current = null }
  }, [gl, camera, dropRef])
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    if (invalidateRef) invalidateRef.current = invalidate
  }, [invalidate, invalidateRef])
  return null
}


// The 3D view's renderer, for the 2D plan's product pictures (utils/planIcons.js).
function GlRefBridge({ glRef }) {
  const gl = useThree((st) => st.gl)
  useEffect(() => {
    glRef.current = gl
    return () => { glRef.current = null }
  }, [gl, glRef])
  return null
}

function CameraRig({ width, depth, spaceKey, viewMode, controlsRef }) {
  const { camera, invalidate } = useThree()

  useEffect(() => {
    if (viewMode === 'interior') return // InteriorControls places the camera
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
    invalidate()
  }, [width, depth, spaceKey, viewMode, camera, controlsRef, invalidate])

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
          // Separate keys: React must not reuse one mesh for both branches, or switching from a shaped room
          // to a rectangle drops the geometry prop after <boxGeometry> attaches and the floor renders empty.
          key="floor-poly"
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
        <mesh key="floor-rect" position={[0, -0.07, 0]} receiveShadow>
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

    </group>
  )
}

// Also drawn read-only in the zone's full floor plan (ZonePlan3D).
export function SubFloorMesh({
  subFloor,
  floorMaterials,
  isSelected,
  isDrawMode,
  isDragging,
  draggingNodeIndex,
  onSelect,
  onDragMove,
  onNodePointerDown,
  onMoveStart,
  registerGroup,
}) {
  const mat = findFloorMaterial(subFloor.material, floorMaterials)
  const canMove = Boolean(isSelected && !isDrawMode && onMoveStart)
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
    <group ref={(obj) => registerGroup?.(subFloor.id, obj)}>
      <mesh
        geometry={geometry}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.002, 0]}
        castShadow
        receiveShadow
        // Selected: press on the surface and drag to move the whole sub-floor.
        onPointerDown={(e) => {
          if (!canMove || e.button !== 0 || isDragging) return
          e.stopPropagation()
          onMoveStart(subFloor.id, e.nativeEvent)
        }}
        onClick={(e) => {
          if (isDrawMode || isDragging) return
          e.stopPropagation()
          if (wasCameraDrag(e)) return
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
          document.body.style.cursor = canMove ? 'move' : 'pointer'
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
      {isSelected &&
        !isDrawMode &&
        points.map(([x, z], idx) => {
          const isActive = draggingNodeIndex === idx
          return (
            <PointHandle
              key={`sf-node-${subFloor.id}-${idx}`}
              position={[x, elevation + 0.09, z]}
              color={isActive ? '#10b981' : '#d97706'}
              hot={isActive}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.stopPropagation()
                if (onNodePointerDown) onNodePointerDown(subFloor.id, idx)
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerOver={(e) => {
                e.stopPropagation()
                document.body.style.cursor = isActive ? 'grabbing' : 'grab'
              }}
              onPointerOut={() => {
                if (draggingNodeIndex === null) document.body.style.cursor = 'auto'
              }}
            />
          )
        })}
    </group>
  )
}

// One straight piece of a drawn wall. Its doors and windows ({ t, width, type, sill?, height? }, t along this
// piece) are real holes with a door leaf or glazed window, as in the zone's 3D plan (utils/wallMesh.js).
function DrawnWallSegment({
  start,
  end,
  height,
  thickness,
  wallMat,
  openings,
  joint,
  canMove,
  isSelected,
  isDrawMode,
  onSelectWall,
}) {
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz)

  const isCurtain = Boolean(wallMat?.transparent)

  // Openings stay clear of the ends, which a corner cut can pull in by up to half the wall's thickness.
  const cutouts = useMemo(() => {
    if (length < 0.05) return []
    const lo = Math.max(0, joint ? Math.max(joint.a.p, joint.a.m) : 0) + 0.05
    const hi = Math.min(length, joint ? Math.min(joint.b.p, joint.b.m) : length) - 0.05
    return (openings || [])
      .map((o) => openingCutout(o, length, height))
      .filter((k) => k && hi - lo > k.half * 2)
      .map((k) => ({ ...k, c: Math.max(lo + k.half, Math.min(hi - k.half, k.c)) }))
  }, [openings, length, height, joint])
  // joint (utils/wallMesh.js wallJoints) cuts the ends to meet the neighbouring walls without overlapping.
  const geometry = useMemo(
    () => (length < 0.05 ? null : wallBodyGeometry(length, height, thickness, cutouts, 0, 0, joint)),
    [length, height, thickness, cutouts, joint]
  )
  const fittings = useMemo(() => (cutouts.length ? openingFittings(cutouts, thickness) : null), [cutouts, thickness])
  useEffect(() => () => geometry?.dispose(), [geometry])
  useEffect(() => () => fittings && disposeGroup(fittings), [fittings])

  // The body's UVs are in meters: one pattern tile per unitW along the wall, one over its height (as before).
  const texture = useMemo(() => {
    if (!wallMat || length < 0.05) return null
    const unitW = isCurtain ? 1.8 : 2.2
    const tex = getSurfaceTexture(wallMat, 1, 1)
    tex?.repeat.set(1 / unitW, 1 / height)
    return tex
  }, [wallMat, length, height, isCurtain])

  useEffect(() => {
    return () => {
      if (texture) texture.dispose()
    }
  }, [texture])

  if (!geometry) return null

  const mx = (start[0] + end[0]) / 2
  const mz = (start[1] + end[1]) / 2
  const angle = Math.atan2(-dz, dx)
  const frameColor = wallMat?.frameColor || wallMat?.accentColor || '#334155'
  // For the walls view (WallsView.jsx): middle, facing direction, and whether it is a low wall that never blocks.
  const wallView = { mid: [mx, mz], n: [-dz / length, dx / length], low: height < 1.3 }

  // The group starts at the piece's start point, x along it (the frame utils/wallMesh.js builds in).
  return (
    <group
      position={[start[0], 0, start[1]]}
      rotation={[0, angle, 0]}
      userData={{ wallView }}
      onClick={(e) => {
        if (isDrawMode) return
        e.stopPropagation()
        if (wasCameraDrag(e)) return
        onSelectWall()
      }}
      onPointerOver={(e) => {
        if (isDrawMode) return
        e.stopPropagation()
        document.body.style.cursor = canMove ? 'move' : 'pointer'
      }}
      onPointerOut={() => {
        if (!isDrawMode) document.body.style.cursor = 'auto'
      }}
    >
      <mesh geometry={geometry} castShadow={!isCurtain} receiveShadow>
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
      {fittings && <primitive object={fittings} />}

      {isCurtain && (
        <>
          <mesh position={[length / 2, height + 0.035, 0]}>
            <boxGeometry args={[length + thickness * 0.5, 0.07, thickness + 0.04]} />
            <meshStandardMaterial color={frameColor} roughness={0.35} metalness={0.65} />
          </mesh>
          <mesh position={[length / 2, 0.035, 0]}>
            <boxGeometry args={[length + thickness * 0.5, 0.07, thickness + 0.04]} />
            <meshStandardMaterial color={frameColor} roughness={0.35} metalness={0.65} />
          </mesh>
        </>
      )}

      {/* Selected: a light tint on the top of the wall with a thin crisp outline, instead of a solid bar. */}
      {isSelected && (() => {
        const y = height + (isCurtain ? 0.075 : 0.006)
        const hw = thickness / 2 + (isCurtain ? 0.02 : 0.01)
        return (
          <>
            <mesh position={[length / 2, y, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
              <planeGeometry args={[length, hw * 2]} />
              <meshBasicMaterial color={SELECT_COLOR} transparent opacity={0.18} depthWrite={false} />
            </mesh>
            <Line
              points={[[0, y + 0.002, -hw], [length, y + 0.002, -hw], [length, y + 0.002, hw], [0, y + 0.002, hw], [0, y + 0.002, -hw]]}
              color={SELECT_COLOR}
              lineWidth={1.5}
            />
          </>
        )
      })()}
    </group>
  )
}

const NO_OPENINGS = []
const SELECT_COLOR = '#f59e0b' // selected wall: outline, tint and point handles
const OPENING_COLOR = '#0ea5e9' // selected wall: door and window handles

// Every drawn wall of the space, with each end cut to meet its neighbours (corners mitered, T-junctions stopped
// at the other wall's face), so joined walls never overlap. Also drawn read-only in the zone's full floor plan.
// draggingNode / onNodePointerDown: a selected wall shows a handle on each of its points (ends and corners) to drag.
// onOpeningPointerDown: the same wall also shows a handle on each door and window, to slide it along the wall.
export function DrawnWalls({ walls, selectedId, isDrawMode, onSelect, onMoveStart, registerGroup, draggingNode, hoverSide, onNodePointerDown, onOpeningPointerDown }) {
  const joints = useMemo(() => {
    const segs = []
    for (const w of walls) {
      const p = w.points || []
      for (let i = 0; i + 1 < p.length; i++) segs.push({ key: `${w.id}:${i}`, a: p[i], b: p[i + 1], T: w.thickness ?? 0.16 })
    }
    return wallJoints(segs)
  }, [walls])
  return walls.map((w) => (
    <DrawnWallMesh
      key={w.id}
      wall={w}
      joints={joints}
      isSelected={selectedId === w.id}
      hoverSeg={hoverSide?.wallId === w.id ? hoverSide.seg : null}
      isDrawMode={isDrawMode}
      onSelect={onSelect}
      onMoveStart={onMoveStart}
      registerGroup={registerGroup}
      draggingNodeIndex={draggingNode?.kind === 'wall' && draggingNode.wallId === w.id ? draggingNode.index : null}
      onNodePointerDown={onNodePointerDown}
      draggingOpeningIndex={draggingNode?.kind === 'opening' && draggingNode.wallId === w.id ? draggingNode.index : null}
      onOpeningPointerDown={onOpeningPointerDown}
    />
  ))
}

function DrawnWallMesh({ wall, joints, isSelected, hoverSeg = null, isDrawMode, onSelect, onMoveStart, registerGroup, draggingNodeIndex = null, onNodePointerDown, draggingOpeningIndex = null, onOpeningPointerDown }) {
  const canMove = Boolean(isSelected && !isDrawMode && onMoveStart)
  const wallMat = findWallMaterial(wall.material) || findWallMaterial('wall-wpc-teak')
  const points = wall.points || []
  const height = wall.height ?? 3.0
  const thickness = wall.thickness ?? 0.16
  // Openings grouped by the piece they sit on ({ seg, t, width, type, ... }; seg 0 when missing).
  const openingsBySeg = useMemo(() => {
    const by = new Map()
    for (const o of wall.openings || []) {
      const seg = o.seg | 0
      if (!by.has(seg)) by.set(seg, [])
      by.get(seg).push(o)
    }
    return by
  }, [wall.openings])

  if (points.length < 2) return null

  const baseLine = points.map(([x, z]) => [x, 0.025, z])

  return (
    <group
      ref={(obj) => registerGroup?.(wall.id, obj)}
      // Selected: press on the wall and drag to move it.
      onPointerDown={(e) => {
        if (!canMove || e.button !== 0) return
        e.stopPropagation()
        onMoveStart(wall.id, e.nativeEvent)
      }}
    >
      {points.slice(0, -1).map((start, idx) => (
        <DrawnWallSegment
          key={`${wall.id}-seg-${idx}`}
          start={start}
          end={points[idx + 1]}
          height={height}
          thickness={thickness}
          wallMat={wallMat}
          openings={openingsBySeg.get(idx) || NO_OPENINGS}
          joint={joints?.get(`${wall.id}:${idx}`) || null}
          canMove={canMove}
          isSelected={isSelected}
          isDrawMode={isDrawMode}
          onSelectWall={() => onSelect({ type: 'wall', id: wall.id })}
        />
      ))}
      {isSelected && (
        <Line points={baseLine} color={SELECT_COLOR} lineWidth={1.25} dashed dashSize={0.12} gapSize={0.08} transparent opacity={0.7} />
      )}
      {isSelected && hoverSeg !== null && points[hoverSeg + 1] && (
        <Line points={[points[hoverSeg], points[hoverSeg + 1]].map(([x, z]) => [x, height + 0.05, z])} color="#e11d48" lineWidth={5} />
      )}
      {/* Point handles, on top of the wall so they are hit before it (a press on the wall itself moves it). A closed
          wall's last point is its first, so it gets one handle. */}
      {isSelected && !isDrawMode && onNodePointerDown &&
        points.map(([x, z], idx) => {
          if (idx === points.length - 1 && points.length > 2 && x === points[0][0] && z === points[0][1]) return null
          const isActive = draggingNodeIndex === idx
          return (
            <PointHandle
              key={`wall-node-${wall.id}-${idx}`}
              position={[x, height + 0.05, z]}
              radius={5}
              color={isActive ? '#10b981' : SELECT_COLOR}
              hot={isActive}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.stopPropagation()
                onNodePointerDown(wall.id, idx)
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerOver={(e) => {
                e.stopPropagation()
                document.body.style.cursor = isActive ? 'grabbing' : 'grab'
              }}
              onPointerOut={() => {
                if (draggingNodeIndex === null) document.body.style.cursor = 'auto'
              }}
            />
          )
        })}
      {/* Door and window handles: a filled dot in the middle of each opening; drag it along the wall or to another. */}
      {isSelected && !isDrawMode && onOpeningPointerDown &&
        (wall.openings || []).map((o, oi) => {
          const seg = o.seg | 0
          const a = points[seg], b = points[seg + 1]
          if (!a || !b) return null
          const len = Math.hypot(b[0] - a[0], b[1] - a[1])
          const k = len > 0.05 ? openingCutout(o, len, height) : null
          if (!k) return null
          const isActive = draggingOpeningIndex === oi
          return (
            <PointHandle
              key={`wall-opening-${wall.id}-${oi}`}
              position={[a[0] + ((b[0] - a[0]) / len) * k.c, height + 0.05, a[1] + ((b[1] - a[1]) / len) * k.c]}
              radius={5}
              filled
              color={isActive ? '#10b981' : OPENING_COLOR}
              hot={isActive}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.stopPropagation()
                onOpeningPointerDown(wall.id, oi)
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerOver={(e) => {
                e.stopPropagation()
                document.body.style.cursor = isActive ? 'grabbing' : 'grab'
              }}
              onPointerOut={() => {
                if (draggingOpeningIndex === null) document.body.style.cursor = 'auto'
              }}
            />
          )
        })}
    </group>
  )
}

// A point handle (drawing points, sub-floor corners): a white dot with a coloured ring that keeps the same size on
// screen at any zoom, always faces the camera and draws on top. radius is in screen pixels; the invisible hit disc
// is a little larger so it is easy to grab.
const HANDLE_ORDER = 1000
// Handles are drawn over everything, so they are also hit before everything: by true distance the wall under a
// handle often won, and the press moved the whole wall instead.
function raycastOnTop(raycaster, hits) {
  const own = []
  THREE.Mesh.prototype.raycast.call(this, raycaster, own)
  for (const h of own) hits.push({ ...h, distance: h.distance / 1000 })
}
// A wall drawn as a loop ends where it starts.
const wallClosed = (pts) =>
  Array.isArray(pts) && pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]

function PointHandle({ position, color, radius = 6, filled = false, ring = false, hot = false, opacity = 1, onPointerDown, onClick, onPointerOver, onPointerOut }) {
  const ref = useRef()
  const [hover, setHover] = useState(false)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => { invalidate() }, [hover, hot, invalidate]) // the size changes in useFrame, so ask for a frame
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    const g = ref.current
    if (!g) return
    g.getWorldPosition(v)
    const dist = camera.position.distanceTo(v)
    const perPx = camera.isPerspectiveCamera
      ? (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / size.height
      : (camera.top - camera.bottom) / camera.zoom / size.height
    const s = perPx * (hot || hover ? 1.25 : 1)
    if (g.scale.x !== s) g.scale.setScalar(s)
  })
  const interactive = Boolean(onPointerDown || onClick)
  return (
    <group position={position}>
      <Billboard>
        <group ref={ref}>
          {interactive && (
            <mesh
              raycast={raycastOnTop}
              onPointerDown={onPointerDown}
              onClick={onClick}
              onPointerOver={(e) => { setHover(true); onPointerOver?.(e) }}
              onPointerOut={(e) => { setHover(false); onPointerOut?.(e) }}
            >
              <circleGeometry args={[radius + 5, 24]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          )}
          <mesh renderOrder={HANDLE_ORDER}>
            {ring ? <ringGeometry args={[radius - 2, radius, 40]} /> : <circleGeometry args={[radius, 32]} />}
            <meshBasicMaterial color={color} transparent opacity={opacity} depthTest={false} depthWrite={false} />
          </mesh>
          {!filled && !ring && (
            <mesh renderOrder={HANDLE_ORDER + 1}>
              <circleGeometry args={[radius - 2.5, 32]} />
              <meshBasicMaterial color="#ffffff" transparent opacity={opacity} depthTest={false} depthWrite={false} />
            </mesh>
          )}
        </group>
      </Billboard>
    </group>
  )
}

// A segment's length in meters, drawn at its midpoint at a constant screen size.
// live: the segment that follows the cursor, in bold blue like a ruler readout.
function SegmentLengthLabel({ a, b, live = false, unit, angle = null }) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (len < 0.05) return null
  return (
    <Html position={[(a[0] + b[0]) / 2, 0.1, (a[1] + b[1]) / 2]} center zIndexRange={[6, 0]}>
      <div
        className={
          live
            ? 'pointer-events-none select-none whitespace-nowrap rounded bg-white/90 px-1.5 py-0.5 text-[12px] font-bold text-blue-600 shadow-sm'
            : 'pointer-events-none select-none whitespace-nowrap rounded bg-white/80 px-1 text-[11px] font-medium text-slate-600'
        }
      >
        {formatLength(len, unit)}
        {angle !== null && <span className="ml-1 font-semibold opacity-70">{angle}°</span>}
      </div>
    </Html>
  )
}

function DraftDrawOverlay({
  drawMode,
  draftPoints,
  hoverPoint,
  draggingNodeIndex,
  onNodePointerDown,
  onNodeClick,
}) {
  const isWall = drawMode === 'wall'
  const showHover = Boolean(hoverPoint && draggingNodeIndex === null)
  const { unit } = useDimensionPrefs()

  // The corner angle at the last point, shown on the live segment when it is not square or straight.
  const liveAngle = (() => {
    if (!showHover || draftPoints.length < 2) return null
    const [px, pz] = draftPoints[draftPoints.length - 2]
    const [lx, lz] = draftPoints[draftPoints.length - 1]
    const ax = px - lx, az = pz - lz
    const bx = hoverPoint[0] - lx, bz = hoverPoint[1] - lz
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz)
    if (la < 1e-6 || lb < 0.05) return null
    const deg = (Math.acos(Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb)))) * 180) / Math.PI
    const r = Math.round(deg * 10) / 10
    return Math.abs(r - 90) < 0.5 || r > 179.5 ? null : r
  })()

  const previewPolygonPoints = useMemo(() => {
    if (isWall) return []
    if (!showHover) return draftPoints
    const last = draftPoints[draftPoints.length - 1]
    if (last && last[0] === hoverPoint[0] && last[1] === hoverPoint[1]) {
      return draftPoints
    }
    return [...draftPoints, hoverPoint]
  }, [isWall, draftPoints, hoverPoint, showHover])

  const previewGeometry = useMemo(() => {
    if (isWall || previewPolygonPoints.length < 3) return null
    const shape = new THREE.Shape()
    shape.moveTo(previewPolygonPoints[0][0], -previewPolygonPoints[0][1])
    for (let i = 1; i < previewPolygonPoints.length; i++) {
      shape.lineTo(previewPolygonPoints[i][0], -previewPolygonPoints[i][1])
    }
    shape.closePath()
    return new THREE.ShapeGeometry(shape)
  }, [isWall, previewPolygonPoints])

  useEffect(() => {
    return () => {
      if (previewGeometry) previewGeometry.dispose()
    }
  }, [previewGeometry])

  if (!draftPoints.length && !showHover) return null

  const linePts = draftPoints.map(([x, z]) => [x, 0.09, z])
  if (!isWall && draftPoints.length >= 3) {
    linePts.push([draftPoints[0][0], 0.09, draftPoints[0][1]])
  }

  const rubberBandPts =
    showHover && draftPoints.length > 0
      ? [
          [
            draftPoints[draftPoints.length - 1][0],
            0.095,
            draftPoints[draftPoints.length - 1][1],
          ],
          [hoverPoint[0], 0.095, hoverPoint[1]],
          ...(!isWall && draftPoints.length >= 2
            ? [[draftPoints[0][0], 0.095, draftPoints[0][1]]]
            : []),
        ]
      : []

  return (
    <group>
      {previewGeometry && (
        <mesh
          geometry={previewGeometry}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.05, 0]}
        >
          <meshBasicMaterial
            color="#f59e0b"
            transparent
            opacity={0.24}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {draftPoints.map(([x, z], idx) => {
        const isActive = draggingNodeIndex === idx
        const isClosableStart = !isWall && idx === 0 && draftPoints.length >= 3
        // The first point is green (click it to close the shape); the others take the tool's colour.
        return (
          <PointHandle
            key={`draft-node-${idx}`}
            position={[x, 0.12, z]}
            color={isActive || idx === 0 ? '#10b981' : isWall ? '#0284c7' : '#d97706'}
            radius={idx === 0 ? 7 : 6}
            hot={isActive}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.stopPropagation()
              if (onNodePointerDown) onNodePointerDown(idx)
            }}
            onClick={(e) => {
              e.stopPropagation()
              if (onNodeClick) onNodeClick(idx)
            }}
            onPointerOver={(e) => {
              e.stopPropagation()
              document.body.style.cursor = isActive
                ? 'grabbing'
                : isClosableStart
                ? 'pointer'
                : 'grab'
            }}
            onPointerOut={() => {
              if (draggingNodeIndex === null) document.body.style.cursor = 'auto'
            }}
          />
        )
      })}
      {showHover && (
        <PointHandle
          position={[hoverPoint[0], 0.1, hoverPoint[1]]}
          color={isWall ? '#0284c7' : '#d97706'}
          radius={3.5}
          filled
          opacity={0.7}
        />
      )}
      {linePts.length >= 2 && (
        <Line
          points={linePts}
          color={isWall ? '#0284c7' : '#d97706'}
          lineWidth={isWall ? 3.5 : 2.5}
        />
      )}
      {rubberBandPts.length >= 2 && (
        <Line
          points={rubberBandPts}
          color={isWall ? '#38bdf8' : '#f59e0b'}
          lineWidth={2}
          dashed
          dashSize={0.35}
          gapSize={0.2}
        />
      )}

      {/* Measurements: every placed segment, the floor's closing edge, and the live segment to the cursor. */}
      {draftPoints.slice(1).map((p, i) => (
        <SegmentLengthLabel key={`draft-len-${i}`} a={draftPoints[i]} b={p} unit={unit} />
      ))}
      {!isWall && !showHover && draftPoints.length >= 3 && (
        <SegmentLengthLabel a={draftPoints[draftPoints.length - 1]} b={draftPoints[0]} unit={unit} />
      )}
      {showHover && draftPoints.length > 0 && (
        <SegmentLengthLabel a={draftPoints[draftPoints.length - 1]} b={hoverPoint} live unit={unit} angle={liveAngle} />
      )}
      {showHover && !isWall && draftPoints.length >= 2 && (
        <SegmentLengthLabel a={hoverPoint} b={draftPoints[0]} unit={unit} />
      )}
      {!isWall && previewPolygonPoints.length >= 3 && (() => {
        const n = previewPolygonPoints.length
        const cx = previewPolygonPoints.reduce((s, p) => s + p[0], 0) / n
        const cz = previewPolygonPoints.reduce((s, p) => s + p[1], 0) / n
        return (
          <Html position={[cx, 0.1, cz]} center zIndexRange={[6, 0]}>
            <div className="pointer-events-none select-none whitespace-nowrap rounded bg-amber-50/90 px-1.5 py-0.5 text-[12px] font-semibold text-amber-700 shadow-sm">
              {formatArea(computePolygonArea(previewPolygonPoints), unit)}
            </div>
          </Html>
        )
      })()}
    </group>
  )
}

export default function SpaceCanvas3D({
  project,
  parentSpace,
  activeSpace,
  productsMap,
  floorMaterials,
  currency,
  selectedItemId,
  selectedItemIds = [],
  selectedElement,
  onSelectItem,
  onToggleSelectItem,
  onSelectItems,
  onMoveItems,
  onRotateItems,
  onDuplicateItems,
  onDeleteItems,
  onSelectElement,
  onMoveItem,
  onRotateItem,
  onDuplicateItem,
  onDeleteItem,
  onAddSubFloor,
  onUpdateSubFloor,
  onDeleteSubFloor,
  onAddWall,
  onUpdateWall,
  onMoveOpening,
  onDeleteWall,
  onDeleteWallSide,
  onOpenAddProduct,
  onOpenSurfaceTab,
  drawSignal,
  onDropProduct,
  onChangeItemSwatch,
  onResetItemSwatches,
  onBatchSwatchByProduct,
  hotkeysEnabled = true,
}) {
  const [viewMode, setViewMode] = useState('3d') // '3d' | '2d' | 'interior' (eye-level walk-through)
  const [lens, setLens] = useState(DEFAULT_LENS) // interior view focal length, mm
  const lockRef = useRef(null) // interior view: captures the mouse for first-person look
  const [mouseLook, setMouseLook] = useState(false)
  const [autoLook, setAutoLook] = useState(false)
  const [aimItemId, setAimItemId] = useState(null) // the product under the dot
  const aimRef = useRef(null) // crosshair actions for InteriorControls: down, up, context, move
  const carryRef = useRef(null) // the product being carried with the dot
  const aimRafRef = useRef(0) // pending once-per-frame aim update
  const [carrying, setCarrying] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [fitKey, setFitKey] = useState(0) // bumped by Shift+Z to re-frame the camera
  const [drawMode, setDrawMode] = useState(null) // null | 'subfloor' | 'wall'
  const [draftPoints, setDraftPoints] = useState([])
  const [snapMark, setSnapMark] = useState(null) // { x, z, kind } where the last drawing point snapped, or null
  const [hoverPoint, setHoverPoint] = useState(null)
  const [cursorPos, setCursorPos] = useState(null)
  const [drawNotice, setDrawNotice] = useState(null)
  const [draggingId, setDraggingId] = useState(null)

  // Called the moment a product or a drawing point is grabbed. The orbit controls listen to the same pointer
  // press, and the `enabled` prop below only turns them off after React re-renders, so the camera used to start
  // orbiting, store that spin, and play it out (damping) when the drag ended. Turn them off right now and throw
  // away any stored spin, keeping the camera exactly where it is.
  const freezeCamera = () => {
    const c = controlsRef.current
    if (!c) return
    c.enabled = false
    const pos = c.object.position.clone()
    const target = c.target.clone()
    const damping = c.enableDamping
    c.enableDamping = false
    c.update() // applies and clears any stored spin / pan
    c.object.position.copy(pos)
    c.target.copy(target)
    c.update() // nothing left to apply: the camera stays put
    c.enableDamping = damping
  }
  // Turns the controls back on when a product, rotate or node drag ends. freezeCamera() switches them off directly,
  // and the <OrbitControls enabled> prop cannot be relied on to switch them back: on a quick click the drag state goes
  // on and off within one render, the prop stays true -> true, React writes nothing, and the camera stayed locked
  // until some later render (e.g. clicking the product panel).
  const releaseCamera = () => {
    const c = controlsRef.current
    if (c) c.enabled = true
  }
  const [hoverSide, setHoverSide] = useState(null) // null | { wallId, seg }: the side pointed at in the wall card
  const [draggingNode, setDraggingNode] = useState(null) // null | { kind: 'draft', index } | { kind: 'subfloor', subFloorId, index } | { kind: 'wall', wallId, index }
  // Backstop: whenever no drag is active, the camera must be free.
  const anyDrag = Boolean(draggingId || draggingNode)
  useEffect(() => {
    // itemDragRef: a product, wall or sub-floor drag running on window listeners (it turns the camera back on itself).
    if (!anyDrag && !itemDragRef.current) releaseCamera()
  })
  const draftPointsRef = useRef([])
  const drawNoticeTimerRef = useRef(null)
  const justDraggedRef = useRef(false)
  const nodeMovedRef = useRef(false)
  const controlsRef = useRef()
  const captureRef = useRef(null)
  const dropRef = useRef(null)
  const glRef = useRef(null) // the 3D renderer, for the 2D plan's product pictures
  const viewBeforeDrawRef = useRef('3d')
  const planApiRef = useRef(null) // the 2D plan: toWorld(clientX, clientY), itemRect(id)
  const invalidateRef = useRef(null)
  const itemGroupsRef = useRef(new Map()) // instanceId -> three.js group, moved directly while dragging
  const itemDragRef = useRef(null)
  const wallGroupsRef = useRef(new Map()) // wall id -> three.js group, moved directly while dragging
  const registerWall = useMemo(
    () => (id, obj) => {
      if (obj) wallGroupsRef.current.set(id, obj)
      else wallGroupsRef.current.delete(id)
    },
    []
  )
  const [movingWallId, setMovingWallId] = useState(null)
  const [movingSubFloorId, setMovingSubFloorId] = useState(null) // hides its dimensions while it is dragged
  const { unit, show: showDimensions } = useDimensionPrefs()
  const subFloorGroupsRef = useRef(new Map()) // sub-floor id -> three.js group, moved directly while dragging
  const registerSubFloor = useMemo(
    () => (id, obj) => {
      if (obj) subFloorGroupsRef.current.set(id, obj)
      else subFloorGroupsRef.current.delete(id)
    },
    []
  )
  const registerGroup = useMemo(
    () => (id, obj) => {
      if (obj) itemGroupsRef.current.set(id, obj)
      else itemGroupsRef.current.delete(id)
    },
    []
  )
  const [dropHover, setDropHover] = useState(false)
  const [swatchMenu, setSwatchMenu] = useState(null) // { instanceId, x, y } in container pixels
  const rootRef = useRef(null)
  const rightDownPosRef = useRef(null)
  const finishHintRef = useRef(null) // "Right-click to change material finish", next to the pointer over a product
  const finishHintTimer = useRef(0)
  const rotateLabelRef = useRef(null) // angle readout next to the pointer while rotating from the ring
  const [isRenderOpen, setIsRenderOpen] = useState(false)
  const [isDrawMenuOpen, setIsDrawMenuOpen] = useState(false)
  const modelQuality = useModelQuality()
  const drawMenuRef = useRef(null)
  const isDrawMode = Boolean(drawMode)
  // Multi-selection: the selected ids that still exist in this space (undo can remove some).
  const spaceItems = activeSpace?.items
  const groupIds = useMemo(
    () => selectedItemIds.filter((id) => (spaceItems || []).some((it) => it.instanceId === id)),
    [selectedItemIds, spaceItems]
  )
  const isGroup = groupIds.length > 1
  const groupSet = useMemo(() => new Set(groupIds), [groupIds])
  // Shift+drag selection box (startMarquee), { x0, y0, x1, y1 } in client pixels. Declared here, above the
  // early return for "no space", so the hook order never changes.
  const [marquee, setMarquee] = useState(null)

  useEffect(() => {
    if (!isDrawMenuOpen) return
    const onPointerDown = (e) => {
      if (drawMenuRef.current && !drawMenuRef.current.contains(e.target)) {
        setIsDrawMenuOpen(false)
      }
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsDrawMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isDrawMenuOpen])

  const updateDraftPoints = (nextOrUpdater) => {
    setDraftPoints((prev) => {
      const next =
        typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater
      draftPointsRef.current = next
      return next
    })
  }

  const showDrawNotice = (message) => {
    setDrawNotice(message)
    if (drawNoticeTimerRef.current) {
      window.clearTimeout(drawNoticeTimerRef.current)
    }
    drawNoticeTimerRef.current = window.setTimeout(() => {
      setDrawNotice(null)
    }, 2500)
  }

  useEffect(() => {
    return () => {
      if (drawNoticeTimerRef.current) {
        window.clearTimeout(drawNoticeTimerRef.current)
      }
    }
  }, [])

  // Tool hotkeys, adapted from 2d_floorplan: M 3D/2D, W or L wall, Z sub-floor/deck, V or Esc leave drawing,
  // Enter apply, Backspace remove last point, G grid, Shift+Z fit. Plan and selection keys are in App.jsx.
  const toolKeysRef = useRef(null)
  useEffect(() => {
    const onKey = (e) => toolKeysRef.current?.(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Reset draw mode when switching spaces
  useEffect(() => {
    setSwatchMenu(null)
    setIsDrawMenuOpen(false)
    setDrawMode(null)
    updateDraftPoints([])
    setHoverPoint(null)
    setSnapMark(null)
    setDraggingId(null)
    setDraggingNode(null)
  }, [activeSpace?.id])

  // Dragging a wall or sub-floor point follows the pointer on window listeners, traced on the floor plane. The
  // scene's own pointer events cannot be used: once the pointer is over the wall or sub-floor itself, that object
  // keeps the moves and the plane underneath gets none, so a point could be pulled out but never pushed back in.
  const nodeMoveRef = useRef(null)
  const nodeUpRef = useRef(null)
  useEffect(() => {
    if (!draggingNode || draggingNode.kind === 'draft') return
    const move = (ev) => {
      const hit = dropRef.current?.(ev.clientX, ev.clientY)
      if (!hit) return
      nodeMoveRef.current?.({
        point: new THREE.Vector3(hit.x, 0, hit.z),
        camera: dropRef.current?.camera,
        clientX: ev.clientX,
        clientY: ev.clientY,
        altKey: ev.altKey,
        fromWindow: true,
        stopPropagation() {},
      })
    }
    const up = () => nodeUpRef.current?.()
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [draggingNode])

  // Leaving the room mid-drag cancels it (and so does unmounting).
  useEffect(() => () => itemDragRef.current?.cancel(), [activeSpace?.id])

  // The original floor plan drawing under the plan: the space's own, or its part of the zone's drawing.
  // A room shares show / opacity with its zone's full floor plan.
  const drawing = underlayFor(activeSpace, parentSpace)
  const [overlay, setOverlay] = useDrawingOverlay(activeSpace?.underlay ? activeSpace.id : parentSpace?.id)

  useEffect(() => () => clearTimeout(finishHintTimer.current), [])

  const startDrawMode = (mode) => {
    setIsDrawMenuOpen(false)
    if (!drawMode) viewBeforeDrawRef.current = viewMode === 'interior' ? '3d' : viewMode
    setViewMode('2d')
    setDrawMode(mode)
    updateDraftPoints([])
    setHoverPoint(null)
    setSnapMark(null)
    setDraggingNode(null)
    onSelectItem(null)
    onOpenSurfaceTab?.(mode === 'wall' ? 'wall' : 'floor')
    if (onSelectElement) onSelectElement(null)
  }

  const lastDrawSeqRef = useRef(drawSignal?.seq || 0)
  const startDrawModeRef = useRef(startDrawMode)
  startDrawModeRef.current = startDrawMode
  useEffect(() => {
    if (!drawSignal?.seq || drawSignal.seq === lastDrawSeqRef.current) return
    lastDrawSeqRef.current = drawSignal.seq
    if (drawSignal.mode && activeSpace) startDrawModeRef.current(drawSignal.mode)
  }, [drawSignal, activeSpace])

  if (!activeSpace) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-slate-100 p-6 text-center text-slate-500">
        <p className="text-sm font-medium text-slate-700">
          {project
            ? 'Select a space from the sidebar to inspect its 3D layout.'
            : 'No project loaded yet.'}
        </p>
        {!project && (
          <p className="mt-1 text-xs text-slate-500">
            Create a new project in the left sidebar, or open a saved project file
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
    ? computePolygonArea(floorPolygon)
    : width * depth

  const gridSize = Math.max(width, depth) * 1.45
  const cellSize = Math.max(width, depth) > 60 ? 5 : 1
  const sectionSize = Math.max(width, depth) > 60 ? 20 : 5

  const cancelDrawMode = () => {
    setDrawMode(null)
    updateDraftPoints([])
    setHoverPoint(null)
    setSnapMark(null)
    setDraggingNode(null)
    setViewMode(viewBeforeDrawRef.current) // back to the view drawing started from
  }

  toolKeysRef.current = (e) => {
    const tag = e.target?.tagName?.toUpperCase()
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return
    if (!hotkeysEnabled || isRenderOpen || e.ctrlKey || e.metaKey || e.altKey) return
    const key = e.key.toLowerCase()
    if (e.shiftKey && key === 'z') {
      e.preventDefault()
      setFitKey((n) => n + 1)
      return
    }
    if (e.shiftKey) return
    if (isDrawMode) {
      if (e.key === 'Escape' || key === 'v') { e.preventDefault(); cancelDrawMode(); return }
      if (e.key === 'Enter') { e.preventDefault(); applyDrawing(); return }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        e.stopImmediatePropagation()
        updateDraftPoints((p) => p.slice(0, -1))
        return
      }
    }
    if (viewMode === 'interior' && e.key === 'Escape') {
      if (swatchMenu || carrying || document.pointerLockElement) return
      e.preventDefault()
      setAutoLook(false)
      setViewMode('3d')
      return
    }
    if (viewMode === 'interior' && key === 'f') {
      e.preventDefault()
      toggleAutoLook(!autoLook)
      return
    }
    if (key === 'm') {
      if (!isDrawMode) setViewMode((v) => (v === '3d' ? '2d' : '3d'))
    } else if (key === 'i') {
      if (!isDrawMode) setViewMode((v) => (v === 'interior' ? '3d' : 'interior'))
    } else if (key === 'w' || key === 'l') {
      if (drawMode === 'wall') cancelDrawMode()
      else startDrawMode('wall')
    } else if (key === 'z') {
      if (drawMode === 'subfloor') cancelDrawMode()
      else startDrawMode('subfloor')
    } else if (key === 'g') {
      setShowGrid((v) => !v)
    } else if (key === 'h') {
      cycleWallsView()
    } else if (key === 'v') {
      onSelectItem(null)
    }
  }

  // Drawing snap, adapted from 2d_floorplan (editor2d.js snapPoint): first to the corners of walls, floors,
  // sub-floors and the points drawn so far; then onto the line of a wall or the floor's edge; then to the grid,
  // keeping a nearly straight line from the previous point straight. Hold Alt to place freely.
  //   skip: the point being dragged ({ kind: 'draft', index } or { kind: 'subfloor', subFloorId, index }), so it
  //   does not snap to where it was. ortho: lock to the previous draft point (only when adding a point).
  // Returns [x, z] and sets snapMark ({ x, z, kind: 'point' | 'line' } or null) for the green ring.
  const markSnap = (m) =>
    setSnapMark((prev) =>
      prev === m || (prev && m && prev.x === m.x && prev.z === m.z && prev.kind === m.kind) ? prev : m
    )
  const snapGeometry = () => {
    const pts = []
    const segs = []
    const corners =
      floorPolygon?.length >= 3
        ? floorPolygon
        : [[-width / 2, -depth / 2], [width / 2, -depth / 2], [width / 2, depth / 2], [-width / 2, depth / 2]]
    corners.forEach((p, i) => {
      pts.push({ p, skip: false })
      segs.push([p, corners[(i + 1) % corners.length]])
    })
    walls.forEach((w) => {
      const wp = w.points || []
      // A wall point being dragged snaps to neither itself nor the pieces it pulls along.
      const dragged = draggingNode?.kind === 'wall' && draggingNode.wallId === w.id
      const isDragged = (i) => dragged && (i === draggingNode.index || (wallClosed(wp) && (i === 0 || i === wp.length - 1) && (draggingNode.index === 0 || draggingNode.index === wp.length - 1)))
      wp.forEach((p, i) => {
        pts.push({ p, skip: isDragged(i) })
        if (i > 0 && !isDragged(i) && !isDragged(i - 1)) segs.push([wp[i - 1], p])
      })
    })
    subFloors.forEach((sf) => {
      ;(sf.points || []).forEach((p, i) => {
        pts.push({ p, skip: draggingNode?.kind === 'subfloor' && draggingNode.subFloorId === sf.id && draggingNode.index === i })
      })
    })
    draftPointsRef.current.forEach((p, i) => {
      pts.push({ p, skip: draggingNode?.kind === 'draft' && draggingNode.index === i })
    })
    return { pts: pts.filter((c) => !c.skip).map((c) => c.p), segs }
  }

  const getSnappedPoint = (e, { ortho = false } = {}) => {
    const big = Math.max(width, depth) > 60
    const grid = big ? 0.5 : 0.1
    const halfW = width / 2
    const halfD = depth / 2
    const clamp = (x, z) => [Math.max(-halfW, Math.min(halfW, x)), Math.max(-halfD, Math.min(halfD, z))]
    const round2 = (v) => Number(v.toFixed(2))
    const [px, pz] = clamp(e.point.x, e.point.z)
    const free = Boolean(e.nativeEvent?.altKey ?? e.altKey)

    // About 12 screen pixels, in meters at the floor under the pointer.
    const cam = e.camera
    const dist = cam ? cam.position.distanceTo(e.point) : 10
    const fov = THREE.MathUtils.degToRad(cam?.fov || 50)
    const viewH = rootRef.current?.clientHeight || 800
    const tol = Math.max(0.05, ((2 * dist * Math.tan(fov / 2)) / viewH) * 12)

    const geom = free ? null : snapGeometry()
    if (geom) {
      let best = null
      for (const [x, z] of geom.pts) {
        const d = Math.hypot(x - px, z - pz)
        if (d < tol && (!best || d < best.d)) best = { d, x, z }
      }
      if (best) {
        markSnap({ x: best.x, z: best.z, kind: 'point' })
        return [round2(best.x), round2(best.z)]
      }
    }

    let x = px
    let z = pz
    if (geom) {
      x = Math.round(px / grid) * grid
      z = Math.round(pz / grid) * grid
      const prev = draftPointsRef.current[draftPointsRef.current.length - 1]
      if (ortho && prev) {
        const dx = px - prev[0], dz = pz - prev[1]
        const ang = Math.abs(Math.atan2(dz, dx)) % (Math.PI / 2)
        const off = Math.min(ang, Math.PI / 2 - ang)
        if (off < THREE.MathUtils.degToRad(4) && Math.hypot(dx, dz) > 0.2) {
          if (Math.abs(dx) > Math.abs(dz)) z = prev[1]
          else x = prev[0]
        }
      }
      // Onto a wall line or the floor's edge (a T-junction), when one passes close by.
      let near = null
      for (const [a, b] of geom.segs) {
        const sx = b[0] - a[0], sz = b[1] - a[1]
        const l2 = sx * sx + sz * sz
        if (l2 < 1e-6) continue
        const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (z - a[1]) * sz) / l2))
        const qx = a[0] + sx * t, qz = a[1] + sz * t
        const d = Math.hypot(qx - x, qz - z)
        if (d < tol * 0.7 && (!near || d < near.d)) near = { d, x: qx, z: qz }
      }
      if (near) {
        markSnap({ x: near.x, z: near.z, kind: 'line' })
        const [cx, cz] = clamp(near.x, near.z)
        return [round2(cx), round2(cz)]
      }
    }
    markSnap(null)
    const [cx, cz] = clamp(x, z)
    return [round2(cx), round2(cz)]
  }

  const applyDrawing = (pointsOverride = null) => {
    const pts = pointsOverride || draftPointsRef.current
    if (drawMode === 'subfloor') {
      if (pts.length < 3) return
      if (onAddSubFloor) onAddSubFloor(pts)
      updateDraftPoints([])
      setDraggingNode(null)
      showDrawNotice('Sub-floor added')
    } else if (drawMode === 'wall') {
      if (pts.length < 2) return
      if (onAddWall) onAddWall(pts)
      updateDraftPoints([])
      setDraggingNode(null)
      showDrawNotice('Wall added')
    }
  }

  const handlePlaneClick = (e) => {
    e.stopPropagation()
    if (justDraggedRef.current || wasCameraDrag(e)) return
    if (viewMode === 'interior' && !isDrawMode) {
      return
    }
    if (isDrawMode) {
      if (e.button !== 0) return
      const [sx, sz] = getSnappedPoint(e, { ortho: true })
      updateDraftPoints((prev) => {
        const last = prev[prev.length - 1]
        if (last && last[0] === sx && last[1] === sz) return prev
        return [...prev, [sx, sz]]
      })
      return
    }
    onSelectItem(null)
    if (onSelectElement) onSelectElement(null)
  }

  const handlePlaneDoubleClick = (e) => {
    e.stopPropagation()
    if (justDraggedRef.current) return
    if (!isDrawMode) return
    if (e.button !== 0) return
    const [sx, sz] = getSnappedPoint(e, { ortho: true })
    const current = draftPointsRef.current
    const last = current[current.length - 1]
    const nextPts =
      last && last[0] === sx && last[1] === sz ? current : [...current, [sx, sz]]
    if (drawMode === 'wall' && nextPts.length >= 2) {
      applyDrawing(nextPts)
    } else if (drawMode === 'subfloor' && nextPts.length >= 3) {
      applyDrawing(nextPts)
    }
  }

  // Product drag, adapted from 2d_floorplan: the pointer is traced on the flat floor plane (so passing over other
  // products or off the floor keeps working), the product keeps the spot where it was grabbed instead of jumping
  // to its center, and it moves directly in the scene each frame. The position is saved once on release, as one
  // undo step, instead of updating the whole planner on every mouse move. Esc cancels the drag.
  // Shift+drag on empty floor draws a selection box (like 2d_floorplan); products whose floor centre is inside it
  // are added to the selection. The press never reaches the camera, so the view stays still.
  const startMarquee = (ev) => {
    freezeCamera()
    const box = { x0: ev.clientX, y0: ev.clientY, x1: ev.clientX, y1: ev.clientY }
    let dragged = false
    const onMove = (e) => {
      box.x1 = e.clientX
      box.y1 = e.clientY
      if (!dragged && Math.hypot(box.x1 - box.x0, box.y1 - box.y0) > 4) dragged = true
      if (dragged) setMarquee({ ...box })
    }
    const finish = (commit) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      setMarquee(null)
      releaseCamera()
      if (!dragged || !commit) return
      justDraggedRef.current = true
      window.setTimeout(() => { justDraggedRef.current = false }, 0)
      const l = Math.min(box.x0, box.x1), r = Math.max(box.x0, box.x1)
      const t = Math.min(box.y0, box.y1), b = Math.max(box.y0, box.y1)
      const hits = []
      for (const [id, obj] of itemGroupsRef.current) {
        const p = dropRef.current?.screenPoint?.(obj)
        if (p && p.x >= l && p.x <= r && p.y >= t && p.y <= b) hits.push(id)
      }
      if (hits.length) onSelectItems([...selectedItemIds, ...hits])
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      finish(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
  }

  // Dragging any product of a multi-selection moves the whole group, like 2d_floorplan. Same pattern as a single
  // drag: moved directly in the scene, saved once on release as one undo step, Esc puts the group back.
  const startGroupDrag = (hit, ev) => {
    freezeCamera()
    const members = items
      .filter((it) => groupIds.includes(it.instanceId))
      .map((it) => ({ id: it.instanceId, x: it.x, z: it.z, y: (Number(it.y) || 0) + (Number(it.lift) || 0), lift: Number(it.lift) || 0 }))
    const halfW = width / 2 - 0.35
    const halfD = depth / 2 - 0.35
    const xs = members.map((m) => m.x), zs = members.map((m) => m.z)
    // How far the group may shift before its first product leaves the space.
    const lim = { x0: -halfW - Math.min(...xs), x1: halfW - Math.max(...xs), z0: -halfD - Math.min(...zs), z1: halfD - Math.max(...zs) }
    const d = { startX: ev.clientX, startY: ev.clientY, dx: 0, dz: 0, moved: false, raf: 0, last: null }
    const place = () => {
      d.raf = 0
      const p = d.last && dropRef.current?.(d.last.clientX, d.last.clientY)
      if (!p) return
      d.dx = Math.max(lim.x0, Math.min(lim.x1, p.x - hit.x))
      d.dz = Math.max(lim.z0, Math.min(lim.z1, p.z - hit.z))
      for (const m of members) {
        const x = m.x + d.dx, z = m.z + d.dz
        itemGroupsRef.current.get(m.id)?.position.set(x, getSurfaceElevationAt(x, z, subFloors) + m.lift, z)
      }
      invalidateRef.current?.()
    }
    const onMove = (e) => {
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return
        d.moved = true
        justDraggedRef.current = true
      }
      d.last = { clientX: e.clientX, clientY: e.clientY }
      if (!d.raf) d.raf = requestAnimationFrame(place)
    }
    const finish = (commit) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      if (d.raf) { cancelAnimationFrame(d.raf); place() }
      itemDragRef.current = null
      if (d.moved && commit) {
        onMoveItems(members.map((m) => ({ id: m.id, x: Number((m.x + d.dx).toFixed(3)), z: Number((m.z + d.dz).toFixed(3)) })))
      } else if (d.moved) {
        for (const m of members) itemGroupsRef.current.get(m.id)?.position.set(m.x, m.y, m.z)
        invalidateRef.current?.()
      }
      setDraggingId(null)
      releaseCamera()
      document.body.style.cursor = 'auto'
      window.setTimeout(() => { justDraggedRef.current = false }, 0)
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      finish(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    itemDragRef.current = { cancel: onCancel }
    setDraggingId(members[0]?.id || null)
    document.body.style.cursor = 'grabbing'
  }

  const startItemDrag = (id, ev) => {
    const item = items.find((it) => it.instanceId === id)
    const hit = ev && dropRef.current?.(ev.clientX, ev.clientY)
    if (!item || !hit) return
    // A click without moving still ends up selecting just this product (the click handler runs after release).
    if (isGroup && groupIds.includes(id) && onMoveItems) return startGroupDrag(hit, ev)
    freezeCamera()
    if (selectedItemId !== id) onSelectItem(id)
    const halfW = width / 2 - 0.35
    const halfD = depth / 2 - 0.35
    const d = {
      id,
      dx: item.x - hit.x,
      dz: item.z - hit.z,
      startX: ev.clientX,
      startY: ev.clientY,
      orig: { x: item.x, y: (Number(item.y) || 0) + (Number(item.lift) || 0), z: item.z },
        lift: Number(item.lift) || 0,
      x: item.x,
      z: item.z,
      moved: false,
      raf: 0,
      last: null,
    }
    const place = () => {
      d.raf = 0
      const p = d.last && dropRef.current?.(d.last.clientX, d.last.clientY)
      const obj = itemGroupsRef.current.get(id)
      if (!p || !obj) return
      d.x = Math.max(-halfW, Math.min(halfW, p.x + d.dx))
      d.z = Math.max(-halfD, Math.min(halfD, p.z + d.dz))
      obj.position.set(d.x, getSurfaceElevationAt(d.x, d.z, subFloors) + d.lift, d.z)
      invalidateRef.current?.()
    }
    const onMove = (e) => {
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return
        d.moved = true
        justDraggedRef.current = true
      }
      d.last = { clientX: e.clientX, clientY: e.clientY }
      if (!d.raf) d.raf = requestAnimationFrame(place)
    }
    const finish = (commit) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      if (d.raf) { cancelAnimationFrame(d.raf); place() }
      itemDragRef.current = null
      if (d.moved && commit) {
        onMoveItem(id, Number(d.x.toFixed(3)), Number(d.z.toFixed(3)), null)
      } else if (d.moved) {
        itemGroupsRef.current.get(id)?.position.set(d.orig.x, d.orig.y, d.orig.z)
        invalidateRef.current?.()
      }
      setDraggingId(null)
      releaseCamera()
      document.body.style.cursor = 'auto'
      window.setTimeout(() => { justDraggedRef.current = false }, 0)
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      finish(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    itemDragRef.current = { cancel: onCancel }
    setDraggingId(id)
    document.body.style.cursor = 'grabbing'
  }

  // Moving a selected wall: drag it. Its points snap onto another wall's end (a corner) or line (a T) when one
  // comes within about 12 screen pixels, otherwise the move goes in 10 cm steps (Alt for free). It stays inside
  // the space, moves directly in the scene, and is saved once on release; Esc cancels. The corners are re-cut
  // (wallJoints) when it lands, so joined walls meet without overlapping.
  const startWallMove = (id, ev) => {
    const wall = walls.find((w) => w.id === id)
    const hit = ev && dropRef.current?.(ev.clientX, ev.clientY)
    const pts = wall?.points || []
    if (!wall || pts.length < 2 || !hit || !onUpdateWall) return
    freezeCamera()
    setMovingWallId(id)
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1])
    const lim = {
      x0: -width / 2 - Math.min(...xs), x1: width / 2 - Math.max(...xs),
      z0: -depth / 2 - Math.min(...zs), z1: depth / 2 - Math.max(...zs),
    }
    const grid = Math.max(width, depth) > 60 ? 0.5 : 0.1
    // What the moving wall can snap to: the other walls' points and straight pieces.
    const others = walls.filter((w) => w.id !== id && (w.points || []).length >= 2)
    const targetPts = others.flatMap((w) => w.points)
    const targetSegs = others.flatMap((w) => w.points.slice(1).map((p, i) => [w.points[i], p]))
    const d = { startX: ev.clientX, startY: ev.clientY, hit, dx: 0, dz: 0, moved: false, raf: 0, last: null }

    const snapDelta = (dx, dz, tol) => {
      let best = null
      for (const [px, pz] of pts) {
        const x = px + dx, z = pz + dz
        for (const [qx, qz] of targetPts) {
          const dist = Math.hypot(qx - x, qz - z)
          if (dist < tol && (!best || dist < best.dist)) best = { dist, dx: qx - px, dz: qz - pz, x: qx, z: qz, kind: 'point' }
        }
      }
      if (best) return best
      for (const [px, pz] of pts) {
        const x = px + dx, z = pz + dz
        for (const [a, b] of targetSegs) {
          const sx = b[0] - a[0], sz = b[1] - a[1]
          const l2 = sx * sx + sz * sz
          if (l2 < 1e-6) continue
          const t = ((x - a[0]) * sx + (z - a[1]) * sz) / l2
          if (t <= 0 || t >= 1) continue
          const qx = a[0] + sx * t, qz = a[1] + sz * t
          const dist = Math.hypot(qx - x, qz - z)
          if (dist < tol && (!best || dist < best.dist)) best = { dist, dx: qx - px, dz: qz - pz, x: qx, z: qz, kind: 'line' }
        }
      }
      return best
    }

    const place = () => {
      d.raf = 0
      const L = d.last
      const p = L && dropRef.current?.(L.clientX, L.clientY)
      const obj = wallGroupsRef.current.get(id)
      if (!p || !obj) return
      let dx = p.x - d.hit.x, dz = p.z - d.hit.z
      let mark = null
      if (!L.altKey) {
        // About 12 screen pixels, in meters on the floor.
        const p2 = dropRef.current?.(L.clientX + 12, L.clientY)
        const tol = p2 ? Math.max(0.05, Math.hypot(p2.x - p.x, p2.z - p.z)) : 0.3
        const s = snapDelta(dx, dz, tol)
        if (s) {
          dx = s.dx; dz = s.dz
          mark = { x: s.x, z: s.z, kind: s.kind }
        } else {
          dx = Math.round(dx / grid) * grid
          dz = Math.round(dz / grid) * grid
        }
      }
      d.dx = Math.max(lim.x0, Math.min(lim.x1, dx))
      d.dz = Math.max(lim.z0, Math.min(lim.z1, dz))
      if (d.dx !== dx || d.dz !== dz) mark = null // pushed back by the space's edge: no longer on the target
      markSnap(mark)
      obj.position.set(d.dx, 0, d.dz)
      invalidateRef.current?.()
    }
    const onMove = (e) => {
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return
        d.moved = true
        justDraggedRef.current = true
        document.body.style.cursor = 'grabbing'
      }
      d.last = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey }
      if (!d.raf) d.raf = requestAnimationFrame(place)
    }
    const finish = (commit) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      if (d.raf) { cancelAnimationFrame(d.raf); place() }
      itemDragRef.current = null
      wallGroupsRef.current.get(id)?.position.set(0, 0, 0) // the saved points carry the move from here
      if (d.moved && commit && (d.dx || d.dz)) {
        const r3 = (v) => Number(v.toFixed(3))
        onUpdateWall(id, { points: pts.map(([x, z]) => [r3(x + d.dx), r3(z + d.dz)]) })
      }
      markSnap(null)
      setMovingWallId(null)
      invalidateRef.current?.()
      releaseCamera()
      document.body.style.cursor = 'auto'
      window.setTimeout(() => { justDraggedRef.current = false }, 0)
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      finish(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    itemDragRef.current = { cancel: onCancel }
  }

  // Moving a selected sub-floor: drag its surface. Like a product drag, it follows the pointer on the floor plane,
  // moves directly in the scene, and is saved once on release (one undo step); Esc cancels. The move snaps to the
  // 10 cm grid (Alt for free) and keeps the whole sub-floor inside the space.
  const startSubFloorMove = (id, ev) => {
    const sf = subFloors.find((s) => s.id === id)
    const hit = ev && dropRef.current?.(ev.clientX, ev.clientY)
    const pts = sf?.points || []
    if (!sf || pts.length < 3 || !hit || !onUpdateSubFloor) return
    freezeCamera()
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1])
    // How far it may go each way before an edge leaves the space.
    const lim = {
      x0: -width / 2 - Math.min(...xs), x1: width / 2 - Math.max(...xs),
      z0: -depth / 2 - Math.min(...zs), z1: depth / 2 - Math.max(...zs),
    }
    const grid = Math.max(width, depth) > 60 ? 0.5 : 0.1
    const d = { startX: ev.clientX, startY: ev.clientY, hit, dx: 0, dz: 0, moved: false, raf: 0, last: null }
    const place = () => {
      d.raf = 0
      const p = d.last && dropRef.current?.(d.last.clientX, d.last.clientY)
      const obj = subFloorGroupsRef.current.get(id)
      if (!p || !obj) return
      let dx = p.x - d.hit.x, dz = p.z - d.hit.z
      if (!d.last.altKey) { dx = Math.round(dx / grid) * grid; dz = Math.round(dz / grid) * grid }
      d.dx = Math.max(lim.x0, Math.min(lim.x1, dx))
      d.dz = Math.max(lim.z0, Math.min(lim.z1, dz))
      obj.position.set(d.dx, 0, d.dz)
      invalidateRef.current?.()
    }
    const onMove = (e) => {
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return
        d.moved = true
        justDraggedRef.current = true
        document.body.style.cursor = 'grabbing'
        setMovingSubFloorId(id)
      }
      d.last = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey }
      if (!d.raf) d.raf = requestAnimationFrame(place)
    }
    const finish = (commit) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      if (d.raf) { cancelAnimationFrame(d.raf); place() }
      itemDragRef.current = null
      setMovingSubFloorId(null)
      subFloorGroupsRef.current.get(id)?.position.set(0, 0, 0) // the saved points carry the move from here
      if (d.moved && commit && (d.dx || d.dz)) {
        const r2 = (v) => Number(v.toFixed(2))
        onUpdateSubFloor(id, { points: pts.map(([x, z]) => [r2(x + d.dx), r2(z + d.dz)]) })
      }
      invalidateRef.current?.()
      releaseCamera()
      document.body.style.cursor = 'auto'
      window.setTimeout(() => { justDraggedRef.current = false }, 0)
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      finish(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    itemDragRef.current = { cancel: onCancel }
  }

  // Rotate drag from the selection ring (like 2d_floorplan's rotate handle): the product turns by the angle the
  // pointer sweeps around its center on the floor, snapped to 15° (hold Shift for 1°). It turns directly in the
  // scene while dragging and is saved once on release, as one undo step. Esc cancels.
  const startItemRotate = (id, ev) => {
    const item = items.find((it) => it.instanceId === id)
    const obj = itemGroupsRef.current.get(id)
    const hit = ev && dropRef.current?.(ev.clientX, ev.clientY)
    if (!item || !obj || !hit || !onRotateItem) return
    freezeCamera()
    if (selectedItemId !== id) onSelectItem(id)
    const cx = obj.position.x
    const cz = obj.position.z
    const angleAt = (p) => Math.atan2(p.x - cx, p.z - cz)
    const orig = item.rotation || 0
    const d = { start: angleAt(hit), rot: orig, moved: false, raf: 0, last: null, sx: ev.clientX, sy: ev.clientY }
    const label = rotateLabelRef.current
    const apply = () => {
      d.raf = 0
      const e = d.last
      const p = e && dropRef.current?.(e.clientX, e.clientY)
      if (!p) return
      const step = ((e.shiftKey ? 1 : 15) * Math.PI) / 180
      d.rot = Math.round((orig + angleAt(p) - d.start) / step) * step
      obj.rotation.y = d.rot
      invalidateRef.current?.()
      if (label) {
        const r = rootRef.current?.getBoundingClientRect()
        const deg = Math.round((Math.atan2(Math.sin(d.rot), Math.cos(d.rot)) * 180) / Math.PI)
        label.textContent = `${deg}°`
        label.style.left = `${e.clientX - (r?.left || 0) + 16}px`
        label.style.top = `${e.clientY - (r?.top || 0) + 16}px`
        label.style.display = 'block'
      }
    }
    const onMove = (e) => {
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 3) return
        d.moved = true
        justDraggedRef.current = true
      }
      d.last = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey }
      if (!d.raf) d.raf = requestAnimationFrame(apply)
    }
    const finish = (commit) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      if (d.raf) { cancelAnimationFrame(d.raf); apply() }
      itemDragRef.current = null
      if (label) label.style.display = 'none'
      if (d.moved && commit) {
        const norm = Math.atan2(Math.sin(d.rot), Math.cos(d.rot))
        onRotateItem(id, { rotation: Number(norm.toFixed(4)) })
      } else if (d.moved) {
        obj.rotation.y = orig
        invalidateRef.current?.()
      }
      setDraggingId(null)
      releaseCamera()
      document.body.style.cursor = 'auto'
      window.setTimeout(() => { justDraggedRef.current = false }, 0)
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      finish(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    itemDragRef.current = { cancel: onCancel }
    setDraggingId(id)
  }

  // A door or window follows the pointer along its wall or onto another one (utils/plan2d.js moveOpening). Its handle
  // floats at the wall's full height: while the pointer follows it along the wall, the door stays on that wall.
  // Anywhere else it goes to the wall seen under the pointer (some are cut low by the walls view), if any.
  const dragOpening = (e) => {
    const { wallId, index, opening } = draggingNode
    const w = walls.find((x) => x.id === wallId)
    if (!w?.openings?.[index] || !onMoveOpening) return
    const top = (w.height ?? 3.0) + 0.05
    const cam = e.camera?.position
    const k = cam && cam.y > top + 0.3 ? (cam.y - top) / cam.y : null
    const atTop = k ? [cam.x + (e.point.x - cam.x) * k, cam.z + (e.point.z - cam.z) * k] : null
    const seg = w.openings[index].seg | 0
    const following = atTop && segmentDistance(atTop, w.points[seg], w.points[seg + 1]).d < 0.25
    const seen = following ? null : dropRef.current?.wallPoint(e.clientX, e.clientY, wallGroupsRef.current)
    const p = seen || atTop || [e.point.x, e.point.z]
    const next = moveOpening(walls, wallId, index, opening, p, { free: Boolean(e.altKey), otherWalls: Boolean(seen) })
    if (!next?.changed) return
    nodeMovedRef.current = true
    onMoveOpening(next.walls, next.wallId)
    if (next.wallId !== wallId || next.oi !== index) setDraggingNode({ ...draggingNode, wallId: next.wallId, index: next.oi })
  }

  const handlePlanePointerMove = (e) => {
    if (draggingNode) {
      e.stopPropagation()
      // Wall and sub-floor points are moved by the window listener above (nodeMoveRef), not the plane.
      if (draggingNode.kind !== 'draft' && !e.fromWindow) return
      if (draggingNode.kind === 'opening') {
        dragOpening(e)
        justDraggedRef.current = true
        return
      }
      justDraggedRef.current = true
      nodeMovedRef.current = true
      const [sx, sz] = getSnappedPoint(e)
      if (draggingNode.kind === 'draft') {
        updateDraftPoints((prev) =>
          prev.map((pt, idx) => (idx === draggingNode.index ? [sx, sz] : pt))
        )
      } else if (draggingNode.kind === 'wall' && onUpdateWall) {
        const target = walls.find((w) => w.id === draggingNode.wallId)
        const pts = target?.points
        const i = draggingNode.index
        if (Array.isArray(pts) && pts[i] && (pts[i][0] !== sx || pts[i][1] !== sz)) {
          // A closed wall's first and last points are the same corner: they move together.
          const closed = wallClosed(pts)
          const last = pts.length - 1
          const nextPoints = pts.map((pt, idx) =>
            idx === i || (closed && ((i === 0 && idx === last) || (i === last && idx === 0))) ? [sx, sz] : pt
          )
          onUpdateWall(target.id, { points: nextPoints })
        }
      } else if (draggingNode.kind === 'subfloor' && onUpdateSubFloor) {
        const target = subFloors.find((sf) => sf.id === draggingNode.subFloorId)
        if (target && Array.isArray(target.points)) {
          const cur = target.points[draggingNode.index]
          if (!cur || cur[0] !== sx || cur[1] !== sz) {
            const nextPoints = target.points.map((pt, idx) =>
              idx === draggingNode.index ? [sx, sz] : pt
            )
            onUpdateSubFloor(target.id, { points: nextPoints })
          }
        }
      }
      return
    }
    if (isDrawMode) {
      const [sx, sz] = getSnappedPoint(e, { ortho: true })
      setHoverPoint((prev) => (prev && prev[0] === sx && prev[1] === sz ? prev : [sx, sz]))
      return
    }
    if (draggingId) e.stopPropagation() // the product drag runs on window listeners (startItemDrag)
  }

  nodeMoveRef.current = handlePlanePointerMove
  nodeUpRef.current = () => handlePointerUp()
  const handlePointerUp = () => {
    if (draggingId || draggingNode) {
      setDraggingId(null)
      setDraggingNode(null)
      if (draggingNode?.kind === 'wall') setSnapMark(null)
      releaseCamera()
      document.body.style.cursor = 'auto'
      window.setTimeout(() => {
        justDraggedRef.current = false
        nodeMovedRef.current = false
      }, 0)
    }
  }

  const showFinishTooltip =
    isDrawMode &&
    !draggingNode &&
    Boolean(cursorPos) &&
    ((drawMode === 'subfloor' && draftPoints.length >= 3) ||
      (drawMode === 'wall' && draftPoints.length >= 2))

  // Finish hint: shown after a short pause over a product that has finishes to pick, hidden on leave,
  // press, right-click and while dragging or drawing.
  const hideFinishHint = () => {
    clearTimeout(finishHintTimer.current)
    if (finishHintRef.current) finishHintRef.current.style.display = 'none'
  }
  // First-person crosshair (interior view, mouse captured): the dot acts like the pointer. Hold left-click on a
  // product to carry it, keeping the spot where it was grabbed; release to put it down, Esc puts it back.
  // Right-click a product for its finishes (the mouse is let go so the menu can be used).
  const aimPoint = () => dropRef.current?.center?.()
  const aimPick = () => {
    const c = aimPoint()
    return c ? dropRef.current.pick(c.clientX, c.clientY, itemGroupsRef.current) : null
  }
  const dropCarry = (commit) => {
    const d = carryRef.current
    if (!d) return
    carryRef.current = null
    itemDragRef.current = null
    setCarrying(false)
    if (d.moved && commit) onMoveItem(d.id, Number(d.x.toFixed(3)), Number(d.z.toFixed(3)), null)
    else if (d.moved) {
      itemGroupsRef.current.get(d.id)?.position.set(d.orig.x, d.orig.y, d.orig.z)
      invalidateRef.current?.()
    }
  }
  aimRef.current = {
    down: () => {
      if (carryRef.current) return
      const id = aimPick()
      const item = id && items.find((it) => it.instanceId === id)
      const c = aimPoint()
      const hit = item && c && dropRef.current(c.clientX, c.clientY)
      if (!item) return
      if (selectedItemId !== id) onSelectItem(id)
      if (!hit) return
      carryRef.current = {
        id,
        dx: item.x - hit.x,
        dz: item.z - hit.z,
        orig: { x: item.x, y: (Number(item.y) || 0) + (Number(item.lift) || 0), z: item.z },
        lift: Number(item.lift) || 0,
        x: item.x,
        z: item.z,
        moved: false,
      }
      itemDragRef.current = { cancel: () => dropCarry(false) }
      setCarrying(true)
    },
    up: () => dropCarry(true),
    context: () => {
      const id = aimPick()
      if (!id || !onChangeItemSwatch) return
      const it = items.find((i) => i.instanceId === id)
      if (!variantEntriesOf(it && productsMap[it.productId]).length) return
      const c = aimPoint()
      const r = rootRef.current?.getBoundingClientRect()
      onSelectItem(id)
      document.exitPointerLock()
      setSwatchMenu({ instanceId: id, x: c.clientX - (r?.left || 0) + 12, y: c.clientY - (r?.top || 0) + 12 })
    },
    // Mouse moves can arrive several times per frame; aim at most once per frame.
    move: () => {
      if (aimRafRef.current) return
      aimRafRef.current = requestAnimationFrame(() => {
        aimRafRef.current = 0
        aimRef.current?.moveNow()
      })
    },
    moveNow: () => {
      const d = carryRef.current
      if (!d) {
        const id = aimPick()
        if (id !== aimItemId) setAimItemId(id)
        return
      }
      const c = aimPoint()
      const p = c && dropRef.current(c.clientX, c.clientY)
      const obj = itemGroupsRef.current.get(d.id)
      if (!p || !obj) return // looking above the horizon: the product stays where it is
      const halfW = width / 2 - 0.35, halfD = depth / 2 - 0.35
      d.x = Math.max(-halfW, Math.min(halfW, p.x + d.dx))
      d.z = Math.max(-halfD, Math.min(halfD, p.z + d.dz))
      d.moved = true
      obj.position.set(d.x, getSurfaceElevationAt(d.x, d.z, subFloors) + d.lift, d.z)
      invalidateRef.current?.()
    },
  }
  const toggleAutoLook = (next) => {
    setAutoLook(next)
    if (next) {
      lockRef.current?.()
    } else if (document.pointerLockElement) {
      document.exitPointerLock?.()
    }
  }
  const onMouseLook = (on) => {
    setMouseLook(on)
    setAutoLook(on)
    if (!on) {
      dropCarry(false) // Esc while carrying puts the product back
      setAimItemId(null)
    }
  }

  const handleItemHover = (id) => {
    hideFinishHint()
    if (!id || !onChangeItemSwatch || isDrawMode || draggingId || swatchMenu) return
    const it = items.find((i) => i.instanceId === id)
    if (!variantEntriesOf(it && productsMap[it.productId]).length) return
    finishHintTimer.current = setTimeout(() => {
      if (finishHintRef.current && !itemDragRef.current) finishHintRef.current.style.display = 'flex'
    }, 350)
  }
  const moveFinishHint = (e) => {
    const el = finishHintRef.current
    const r = rootRef.current?.getBoundingClientRect()
    if (!el || !r) return
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    const w = el.offsetWidth || 230
    el.style.left = `${x + 14 + w > r.width - 8 ? x - w - 10 : x + 14}px`
    el.style.top = `${Math.min(y + 18, r.height - 34)}px`
  }

  const handleContainerPointerMove = (e) => {
    moveFinishHint(e)
    if (!isDrawMode) return
    const rect = e.currentTarget.getBoundingClientRect()
    setCursorPos({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    })
  }

  const isWalkthrough = viewMode === 'interior'

  return (
    <div
      className={`${
        isWalkthrough ? 'fixed inset-0 z-40' : 'relative isolate flex-1'
      } ${isWalkthrough && (mouseLook || autoLook) ? 'cursor-none' : ''} bg-slate-100 overflow-hidden transition-colors`}
      ref={rootRef}
      onPointerUp={handlePointerUp}
      onPointerDownCapture={(e) => {
        hideFinishHint()
        rightDownPosRef.current = e.button === 2 ? { x: e.clientX, y: e.clientY } : null
        // Shift+drag on the canvas, not over a product: selection box (Shift+click on a product toggles it instead).
        if (
          e.button === 0 && e.shiftKey && onSelectItems && !isDrawMode && !isWalkthrough && viewMode !== '2d' &&
          e.target.tagName === 'CANVAS' && dropRef.current &&
          !dropRef.current.pick(e.clientX, e.clientY, itemGroupsRef.current)
        ) {
          e.stopPropagation()
          startMarquee(e.nativeEvent)
        }
      }}
      onContextMenuCapture={hideFinishHint}
      // The browser menu never opens over the plan; right-click cancels drawing, or opens the finish pop-up on a product.
      onContextMenu={(e) => {
        e.preventDefault()
        if (!isDrawMode) return
        const down = rightDownPosRef.current
        rightDownPosRef.current = null
        if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 5) {
          cancelDrawMode()
        }
      }}
      // Products dragged from the inspector's library land where they are dropped on the floor.
      onDragOver={(e) => {
        if (!onDropProduct || isDrawMode || !e.dataTransfer.types.includes(PRODUCT_DRAG_TYPE)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        if (!dropHover) setDropHover(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDropHover(false)
      }}
      onDrop={(e) => {
        setDropHover(false)
        const raw = e.dataTransfer.getData(PRODUCT_DRAG_TYPE)
        if (!raw || !onDropProduct) return
        e.preventDefault()
        const p = viewMode === '2d' ? planApiRef.current?.toWorld(e.clientX, e.clientY) : dropRef.current?.(e.clientX, e.clientY)
        if (!p) return
        const hw = width / 2 - 0.3, hd = depth / 2 - 0.3
        const at = { x: Number(Math.max(-hw, Math.min(hw, p.x)).toFixed(2)), z: Number(Math.max(-hd, Math.min(hd, p.z)).toFixed(2)) }
        try { onDropProduct(JSON.parse(raw), at) } catch { /* not a product */ }
      }}
      onPointerMove={handleContainerPointerMove}
      onPointerLeave={() => { setCursorPos(null); hideFinishHint() }}
    >
      {/* Cursor Tooltip when ready to finish drawing */}
      {showFinishTooltip && (
        <div
          className="pointer-events-none absolute z-30 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-[11px] font-medium text-white shadow-lg backdrop-blur-sm whitespace-nowrap"
          style={{
            left: cursorPos.x + 14,
            top: cursorPos.y + 14,
          }}
        >
          Double-click to finish
        </div>
      )}
      {/* Top-Left Space Breadcrumb & Area HUD (plus Walkthrough key guide in full-page mode) */}
      <div className="pointer-events-none absolute top-2 left-2 z-10 flex flex-col gap-1.5">
        <div className="pointer-events-auto inline-flex flex-col gap-1.5 rounded-xl bg-white/90 backdrop-blur-md border border-slate-200 px-3.5 py-2 shadow-md">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span>{project?.name}</span>
              <span>/</span>
              {parentSpace && (
                <>
                  <span>{parentSpace.name}</span>
                  <span>/</span>
                </>
              )}
              <span className="font-semibold text-slate-900">
                {activeSpace.name}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
              {formatLength(width, unit)} × {formatLength(depth, unit)}{unit === 'mm' ? ' mm' : unit === 'cm' ? ' cm' : ''} · {formatArea(areaSqm, unit)}
            </span>
            {multiplier > 1 && (
              <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 border border-amber-300">
                × {multiplier} Units
              </span>
            )}
            {floorPolygon && (
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 border border-emerald-200">
                Custom floor
              </span>
            )}
          </div>
        </div>
        {isWalkthrough && (
          <div className="pointer-events-auto self-start flex flex-col gap-2 rounded-xl bg-white/90 backdrop-blur-md border border-slate-200 px-3 py-2 text-[11px] text-slate-700 shadow-md">
            <div className="flex items-center gap-3">
              <div className="flex flex-col items-center gap-0.5">
                <kbd className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-300 bg-slate-100 font-mono text-[10px] font-bold">W</kbd>
                <div className="flex items-center gap-0.5">
                  <kbd className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-300 bg-slate-100 font-mono text-[10px] font-bold">A</kbd>
                  <kbd className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-300 bg-slate-100 font-mono text-[10px] font-bold">S</kbd>
                  <kbd className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-300 bg-slate-100 font-mono text-[10px] font-bold">D</kbd>
                </div>
              </div>
              <span className="text-slate-400 text-[10px] font-medium">or</span>
              <div className="flex flex-col items-center gap-0.5">
                <kbd className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-300 bg-slate-100 font-mono text-[10px] font-bold">↑</kbd>
                <div className="flex items-center gap-0.5">
                  <kbd className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-300 bg-slate-100 font-mono text-[10px] font-bold">←</kbd>
                  <kbd className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-300 bg-slate-100 font-mono text-[10px] font-bold">↓</kbd>
                  <kbd className="inline-flex h-5 w-5 items-center justify-center rounded border border-slate-300 bg-slate-100 font-mono text-[10px] font-bold">→</kbd>
                </div>
              </div>
              <div className="h-8 w-px bg-slate-200" />
              <div className="flex flex-col leading-tight text-[10.5px] text-slate-500">
                <span className="font-semibold text-slate-800">Walk &amp; Strafe</span>
                <span>Space: Run · Left-drag: Look</span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-200/80 pt-1.5">
              <span className="text-[10.5px] text-slate-500">
                {autoLook ? 'Auto Look: Mouse moves screen' : 'Manual: Hold left-click to look'}
              </span>
              <button
                type="button"
                onClick={() => toggleAutoLook(!autoLook)}
                aria-pressed={autoLook || mouseLook}
                title="Toggle FPS Auto Look (F): hides cursor and rotates freely with mouse"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition cursor-pointer ${
                  autoLook || mouseLook
                    ? 'border-amber-400 bg-amber-100 text-amber-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-amber-400'
                }`}
              >
                <kbd className="rounded border border-slate-300 bg-white px-1 py-0.2 font-mono text-[9.5px] font-bold">F</kbd>
                <span>{autoLook || mouseLook ? 'Auto Look: On' : 'Auto Look: Off'}</span>
              </button>
            </div>
          </div>
        )}
        {drawing && !isWalkthrough && (
          <DrawingOverlayControl
            overlay={overlay}
            onChange={setOverlay}
            className="pointer-events-auto self-start rounded-xl bg-white/90 backdrop-blur-md border border-slate-200 px-3 py-1.5 text-xs shadow-md"
          />
        )}
      </div>

      {swatchMenu && (() => {
        const it = items.find((i) => i.instanceId === swatchMenu.instanceId)
        const pr = it && productsMap[it.productId]
        if (!it || !pr) return null
        return (
          <SwatchPopup
            x={swatchMenu.x}
            y={swatchMenu.y}
            placement={swatchMenu.placement}
            xAlt={swatchMenu.xAlt}
            item={it}
            product={pr}
            onChange={onChangeItemSwatch}
            onReset={onResetItemSwatches}
            onApplyAll={onBatchSwatchByProduct}
            onClose={() => setSwatchMenu(null)}
          />
        )
      })()}

      {dropHover && (
        <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-amber-400 bg-amber-400/10">
          <span className="rounded-lg bg-white/95 px-3 py-1.5 text-xs font-semibold text-amber-700 shadow">
            Drop to place in {activeSpace.name}
          </span>
        </div>
      )}

      {/* Top-Right Canvas Controls */}
      <div className="absolute top-2 right-2 z-20 flex items-center gap-2">
        {isWalkthrough ? (
          <>
            <button
              type="button"
              onClick={() => setIsRenderOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-white/90 backdrop-blur-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:border-amber-400 hover:text-amber-700 transition shadow-md cursor-pointer"
              title="Generate a photorealistic render of this view"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              AI Render
            </button>
            <button
              type="button"
              onClick={() => { setAutoLook(false); setViewMode('3d') }}
              title="Exit Walkthrough and return to 3D view (Esc)"
              className="flex items-center gap-2 rounded-xl bg-white/90 backdrop-blur-md border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-amber-400 hover:text-amber-700 transition shadow-md cursor-pointer"
            >
              <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                Esc
              </kbd>
              <span>Exit Walkthrough</span>
              <X className="h-3.5 w-3.5" />
            </button>
          </>
        ) : (
        <>
        {/* 3D / 2D Plan Switcher */}
        <div className="flex items-center rounded-xl bg-white/90 backdrop-blur-md border border-slate-200 p-1 shadow-md">
          <button
            onClick={() => setViewMode('3d')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
              viewMode === '3d'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            3D
          </button>
          <button
            onClick={() => setViewMode('2d')}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
              viewMode === '2d'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            2D
          </button>
          <button
            onClick={() => setViewMode('interior')}
            disabled={isDrawMode}
            title="Interior: stand in the room at eye height and walk around (I)"
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
              viewMode === 'interior'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Footprints className="h-3.5 w-3.5" />
            Walkthrough
          </button>
        </div>

        {/* Dimensions: show / hide and unit */}
        <DimensionsMenu />

        {/* Model quality: Auto / High / Medium / Fastest */}
        <QualityMenu />

        {/* Draw Tools Dropdown (Walls view, Floor, Wall) */}
        {!isDrawMode ? (
          <div className="relative" ref={drawMenuRef}>
            <button
              type="button"
              onClick={() => setIsDrawMenuOpen((o) => !o)}
              aria-expanded={isDrawMenuOpen}
              aria-haspopup="menu"
              className={`flex items-center gap-1.5 rounded-xl bg-white/90 backdrop-blur-md border px-3 py-2 text-xs font-medium transition shadow-md cursor-pointer ${
                isDrawMenuOpen
                  ? 'border-amber-400 text-amber-700'
                  : 'border-slate-200 text-slate-700 hover:border-amber-400 hover:text-amber-700'
              }`}
              title="Draw tools & wall visibility"
            >
              <PenTool className="h-3.5 w-3.5" />
              Draw
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  isDrawMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isDrawMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 min-w-[150px] overflow-hidden rounded-xl border border-slate-200 bg-white/95 backdrop-blur-md p-1 shadow-xl"
              >
                {viewMode === '3d' && walls.length > 0 && (
                  <>
                    <WallsViewButton className="w-full justify-start rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100" />
                    <div className="my-1 h-px bg-slate-200/80" />
                  </>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => startDrawMode('subfloor')}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-amber-700 transition cursor-pointer"
                  title="Draw a floor or deck on this space"
                >
                  <PenTool className="h-3.5 w-3.5" />
                  Floor
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => startDrawMode('wall')}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-amber-700 transition cursor-pointer"
                  title="Draw partition or curtain walls on this space"
                >
                  <PenTool className="h-3.5 w-3.5" />
                  Wall
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={cancelDrawMode}
            className="flex items-center gap-1.5 rounded-xl bg-amber-100 border border-amber-400 px-3 py-2 text-xs font-semibold text-amber-800 transition shadow-md cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            Stop drawing {drawMode === 'wall' ? 'walls' : 'floors'}
          </button>
        )}

        {/* AI Render of the current 3D view */}
        {!isDrawMode && (
          <button
            onClick={() => setIsRenderOpen(true)}
            disabled={viewMode === '2d'}
            className="flex items-center gap-1.5 rounded-xl bg-white/90 backdrop-blur-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:border-amber-400 hover:text-amber-700 transition shadow-md cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            title={viewMode !== '2d' ? 'Generate a photorealistic render of this view' : 'Switch to 3D or Interior to render'}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            AI Render
          </button>
        )}

        {/* Add Product Trigger */}
        <button
          onClick={onOpenAddProduct}
          className="flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-3.5 py-2 text-xs transition shadow-md shadow-amber-500/25 cursor-pointer"
        >
          <Plus className="h-4 w-4 stroke-[2.5]" />
          Add Product
        </button>
        </>
        )}
      </div>

      {/* Applied Toast Notification */}
      {drawNotice && (
        <div className="pointer-events-none absolute bottom-20 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50/95 backdrop-blur-md px-4 py-2 text-xs font-semibold text-emerald-800 shadow-lg">
          <Check className="h-4 w-4 text-emerald-600" />
          <span>{drawNotice}</span>
        </div>
      )}

      {viewMode === 'interior' && (mouseLook || autoLook) && (
        <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2">
          <div
            className={`rounded-full ring-2 transition-all ${
              aimItemId ? 'h-3 w-3 bg-amber-400 ring-slate-900/60' : 'h-1.5 w-1.5 bg-white ring-slate-900/50'
            }`}
          />
          {aimItemId && (() => {
            const it = items.find((i) => i.instanceId === aimItemId)
            const product = it && productsMap[it.productId]
            if (!product) return null
            const finishes = onChangeItemSwatch && variantEntriesOf(product).length > 0
            return (
              <div className="absolute left-1/2 top-5 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900/80 px-2.5 py-1 text-center text-[11px] text-white shadow-lg">
                <div className="font-semibold">{product.name}</div>
                <div className="text-slate-300">
                  {carrying ? 'Release to put down · Esc to put back' : `Hold left-click to move${finishes ? ' · Right-click for finishes' : ''}`}
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {/* Bottom Helper Bar */}
      {isDrawMode ? (
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-3 rounded-2xl bg-white/95 backdrop-blur-md border border-amber-300 px-4 py-2.5 shadow-xl">
          <span className="text-xs text-slate-700 whitespace-nowrap">
            {drawMode === 'wall'
              ? `Click points to draw wall · Drag nodes to adjust · Double-click to apply, or click the green node to close · Right-click: cancel · Alt: no snap (${draftPoints.length} pts)`
              : `Click points to draw sub-floor · Drag nodes to adjust · Click green node or double-click to apply · Right-click: cancel · Alt: no snap (${draftPoints.length} pts)`}
          </span>
          <div className="h-4 w-px bg-slate-200" />
          <button
            onClick={() => updateDraftPoints((p) => p.slice(0, -1))}
            disabled={draftPoints.length === 0}
            className="flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:text-slate-950 disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button
            onClick={cancelDrawMode}
            className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            Cancel
          </button>
        </div>
      ) : viewMode === 'interior' ? (
        <div className="absolute bottom-4 left-4 z-10 flex items-center gap-3 rounded-xl bg-white/90 backdrop-blur border border-slate-200 px-3 py-1.5 text-[11px] text-slate-600 shadow-xs">
          <span>
            {mouseLook
              ? 'Move the mouse to look · W A S D to walk · Space to run · Aim the dot at a product: hold left-click to move it, right-click for finishes · Esc to free the mouse'
              : autoLook
                ? 'Move the mouse to look · W A S D to walk · Space to run · Press F for manual left-drag'
                : 'Hold left-click & drag to look · W A S D to walk · Space to run · Press F for auto look'}
          </span>
          <div className="h-4 w-px bg-slate-200" />
          <div className="flex items-center gap-1" role="group" aria-label="Lens">
            <span className="mr-0.5">Lens</span>
            {LENSES.map((mm) => (
              <button
                key={mm}
                onClick={() => setLens(mm)}
                title={STRAIGHT_LENSES.has(mm) ? `${mm} mm lens with straight verticals: walls stay upright when you look up or down` : `${mm} mm lens`}
                aria-pressed={lens === mm}
                className={`rounded-md px-1.5 py-0.5 font-medium transition cursor-pointer ${
                  lens === mm
                    ? 'bg-slate-900 text-white'
                    : 'hover:text-slate-900'
                }`}
              >
                {mm}mm
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="pointer-events-none absolute bottom-4 left-4 z-10 flex items-center gap-2 rounded-lg bg-white/85 backdrop-blur px-3 py-1.5 text-[11px] text-slate-600 border border-slate-200 shadow-xs">
          <span>Click a product, sub-floor or wall to select it · Shift+click or Shift+drag to select several</span>
          <span>·</span>
          <span>Drag a product to move it</span>
          <span>·</span>
          <span>{viewMode === '3d' ? 'Scroll to zoom · Right-drag to pan' : 'Scroll to zoom · Drag empty floor to pan'}</span>
        </div>
      )}

      <div
        ref={finishHintRef}
        role="tooltip"
        style={{ display: 'none' }}
        className="pointer-events-none absolute z-30 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900/90 px-2 py-1 text-[11px] font-medium text-white shadow-md"
      >
        <MousePointerClick className="h-3 w-3 text-amber-400" />
        Right-click to change material finish
      </div>

      <div
        ref={rotateLabelRef}
        style={{ display: 'none' }}
        className="pointer-events-none absolute z-30 rounded-md bg-slate-900/90 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-white shadow-md"
      />

      {marquee && (() => {
        const r = rootRef.current?.getBoundingClientRect()
        if (!r) return null
        return (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-20 rounded-sm border-[1.5px] border-dashed border-emerald-500 bg-emerald-500/10"
            style={{
              left: Math.min(marquee.x0, marquee.x1) - r.left,
              top: Math.min(marquee.y0, marquee.y1) - r.top,
              width: Math.abs(marquee.x1 - marquee.x0),
              height: Math.abs(marquee.y1 - marquee.y0),
            }}
          />
        )
      })()}

      {/* Multi-selection: group card in place of the single product card */}
      {isGroup && !isDrawMode && !isWalkthrough && (
        <SelectedGroupCard
          items={items.filter((i) => groupSet.has(i.instanceId))}
          productsMap={productsMap}
          onRotate={(angle) => onRotateItems?.(groupIds, angle)}
          onDuplicate={() => onDuplicateItems?.(groupIds)}
          onDelete={() => { setSwatchMenu(null); onDeleteItems?.(groupIds) }}
          onClose={() => { setSwatchMenu(null); onSelectItem(null) }}
        />
      )}

      {/* Selected product and its current finishes (top-right below Add Product, fades in/out with the selection) */}
      {(() => {
        const sel = selectedItemId ? items.find((i) => i.instanceId === selectedItemId) : null
        return <SelectedProductCard item={sel} product={sel ? productsMap[sel.productId] : null} currency={currency} hidden={isDrawMode || isWalkthrough}
            onRotate={onRotateItem ? (id, rotation) => onRotateItem(id, { rotation: Number(rotation.toFixed(4)) }) : undefined}
            onConfigure={onChangeItemSwatch ? (id, rect) => {
              // Toggle the finish pop-up beside the product on screen (same pop-up as right-click); if the product is
              // off screen, below the Configure button instead.
              if (swatchMenu?.instanceId === id && swatchMenu.fromCard) return setSwatchMenu(null)
              const r = rootRef.current?.getBoundingClientRect()
              const ox = r?.left || 0, oy = r?.top || 0
              const p = viewMode === '2d'
                ? planApiRef.current?.itemRect(id)
                : dropRef.current?.screenRect?.(itemGroupsRef.current.get(id))
              const onScreen = p && r && p.right > r.left && p.left < r.right && p.bottom > r.top && p.top < r.bottom
              setSwatchMenu(onScreen
                ? { instanceId: id, x: p.right - ox + 12, xAlt: p.left - ox - 12, y: (p.top + p.bottom) / 2 - oy - 120, placement: 'beside', fromCard: true }
                : { instanceId: id, x: rect.left - ox, y: rect.bottom - oy + 8, placement: 'cursor', fromCard: true })
            } : undefined}
            configuring={Boolean(sel && swatchMenu?.instanceId === sel.instanceId)}
            onLift={onRotateItem && isPillowProduct(sel && productsMap[sel.productId])
              ? (id, lift) => onRotateItem(id, { lift: Number(lift.toFixed(3)) })
              : undefined}
            onDuplicate={onDuplicateItem}
            onDelete={onDeleteItem ? (id) => { setSwatchMenu(null); onDeleteItem(id) } : undefined}
            onClose={() => { setSwatchMenu(null); onSelectItem(null) }}
          />
      })()}

      {/* Selected drawn Wall or Sub-Floor controls (bottom-right, mirrors SelectedProductCard) */}
      {(() => {
        const selectedSubFloor =
          selectedElement?.type === 'subfloor'
            ? subFloors.find((sf) => sf.id === selectedElement.id) || null
            : null
        const selectedWall =
          selectedElement?.type === 'wall'
            ? walls.find((w) => w.id === selectedElement.id) || null
            : null
        return (
          <SelectedElementCard
            selectedSubFloor={selectedSubFloor}
            selectedWall={selectedWall}
            hidden={isDrawMode || isWalkthrough}
            onUpdateSubFloor={onUpdateSubFloor}
            onDeleteSubFloor={onDeleteSubFloor}
            onUpdateWall={onUpdateWall}
            onDeleteWall={onDeleteWall}
            onDeleteWallSide={onDeleteWallSide}
            onHoverWallSide={setHoverSide}
            onClose={() => onSelectElement && onSelectElement(null)}
          />
        )
      })()}

      {/* Interactive 3D / 2D Canvas */}
      {/* 2D: a flat drawing (PlanCanvas2D). The 3D view stays mounted underneath, hidden and not drawing, so
          switching back is instant and its loaded products give the plan their top-view pictures. */}
      {viewMode === '2d' && (
        <PlanCanvas2D
          space={activeSpace}
          productsMap={productsMap}
          floorMaterials={floorMaterials}
          selectedItemId={selectedItemId}
          groupIds={groupIds}
          selectedElement={selectedElement}
          showGrid={showGrid}
          fitKey={fitKey}
          drawMode={drawMode}
          draftPoints={draftPoints}
          setDraftPoints={updateDraftPoints}
          onApplyDrawing={applyDrawing}
          drawing={drawing}
          overlay={overlay}
          itemGroupsRef={itemGroupsRef}
          glRef={glRef}
          apiRef={planApiRef}
          rootRef={rootRef}
          rotateLabelRef={rotateLabelRef}
          onSelectItem={onSelectItem}
          onToggleSelectItem={onToggleSelectItem}
          onSelectItems={onSelectItems}
          onSelectElement={onSelectElement}
          onMoveItem={onMoveItem}
          onMoveItems={onMoveItems}
          onRotateItem={onRotateItem && !isGroup ? onRotateItem : undefined}
          onUpdateWall={onUpdateWall}
          onMoveOpening={onMoveOpening}
          hoverSide={hoverSide}
          onUpdateSubFloor={onUpdateSubFloor}
          onItemHover={handleItemHover}
          onItemContextMenu={
            onChangeItemSwatch
              ? (id, cx, cy) => {
                  const r = rootRef.current?.getBoundingClientRect()
                  onSelectItem(id)
                  setSwatchMenu({ instanceId: id, x: cx - (r?.left || 0) + 6, y: cy - (r?.top || 0) + 6 })
                }
              : undefined
          }
        />
      )}
      <Canvas
        {...canvasPropsFor(modelQuality)}
        // Draw only when something changes, and cap the pixel ratio, like 2d_floorplan (view3d.js). Not at all
        // while the 2D plan is shown.
        frameloop={viewMode === '2d' ? 'never' : 'demand'}
        style={viewMode === '2d' ? { visibility: 'hidden', pointerEvents: 'none' } : undefined}
        camera={{ fov: 42, near: 0.2, far: 1200, position: [14, 14, 16] }}
        onPointerMissed={(e) => {
          // Shift keeps the selection (Shift+click adds; Shift+drag draws a selection box); so does the click
          // that ends a drag.
          if (e?.shiftKey || justDraggedRef.current) return
          if (!isDrawMode) {
            onSelectItem(null)
            if (onSelectElement) onSelectElement(null)
          }
        }}
      >
        <color attach="background" args={['#eef2f6']} />
        <ambientLight intensity={0.85} />
        <hemisphereLight
          args={['#ffffff', '#cbd5e1', 0.6]}
        />
        <directionalLight
          position={[Math.max(width, 20) * 0.6, Math.max(width, depth, 20) * 0.9, Math.max(depth, 20) * 0.5]}
          intensity={1.05}
          castShadow
          shadow-mapSize={[1024, 1024]}
        />

        <CameraRig
          width={width}
          depth={depth}
          spaceKey={`${activeSpace.id}:${fitKey}`}
          viewMode={viewMode}
          controlsRef={controlsRef}
        />

        {viewMode === 'interior' ? (
          <InteriorControls
            spaceKey={activeSpace.id}
            width={width}
            depth={depth}
            walls={walls}
            subFloors={subFloors}
            lens={lens}
            lockRef={lockRef}
            onLockChange={onMouseLook}
            aimRef={aimRef}
            isBusy={() => Boolean(itemDragRef.current)}
            autoLook={autoLook}
            enabled={!isRenderOpen && !swatchMenu}
          />
        ) : (
        <OrbitControls
          ref={controlsRef}
          makeDefault
          enabled={!draggingId && !draggingNode}
          enableRotate={viewMode === '3d' && !isDrawMode}
          enablePan
          // 2D plan: dragging with the left button (or one finger) pans across it; there is nothing to orbit.
          mouseButtons={viewMode === '2d' ? PLAN_MOUSE : ORBIT_MOUSE}
          touches={viewMode === '2d' ? PLAN_TOUCH : ORBIT_TOUCH}
          maxPolarAngle={Math.PI / 2 - 0.04}
          minDistance={3}
          maxDistance={Math.max(width, depth) * 3.2}
        />
        )}

        {/* Subtle Architectural Reference Grid */}
        {showGrid && (
        <Grid
          position={[0, 0.008, 0]}
          args={[gridSize, gridSize]}
          cellSize={cellSize}
          cellThickness={0.5}
          cellColor="#cbd5e1"
          sectionSize={sectionSize}
          sectionThickness={1}
          sectionColor="#94a3b8"
          fadeDistance={Math.max(width, depth) * 2.5}
          fadeStrength={1}
        />
        )}

        {/* Invisible interaction plane for floor clicks, drawing, and dragging furniture */}
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.01, 0]}
          onClick={handlePlaneClick}
          onDoubleClick={handlePlaneDoubleClick}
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
            draggingNodeIndex={
              draggingNode?.kind === 'subfloor' && draggingNode.subFloorId === sf.id
                ? draggingNode.index
                : null
            }
            onSelect={(el) => {
              if (justDraggedRef.current) return
              if (onSelectElement) onSelectElement(el)
            }}
            onNodePointerDown={(subFloorId, idx) => {
              nodeMovedRef.current = false
              freezeCamera()
              setDraggingNode({ kind: 'subfloor', subFloorId, index: idx })
              document.body.style.cursor = 'grabbing'
            }}
            onMoveStart={onUpdateSubFloor ? startSubFloorMove : undefined}
            registerGroup={registerSubFloor}
          />
        ))}

        {/* Drawn Custom Walls on top of the space */}
        <DrawnWalls
          walls={walls}
          selectedId={selectedElement?.type === 'wall' ? selectedElement.id : null}
          isDrawMode={isDrawMode}
          onSelect={(el) => {
            if (justDraggedRef.current) return
            if (onSelectElement) onSelectElement(el)
          }}
          onMoveStart={onUpdateWall ? startWallMove : undefined}
          registerGroup={registerWall}
          draggingNode={draggingNode}
          hoverSide={hoverSide}
          onOpeningPointerDown={
            onUpdateWall
              ? (wallId, idx) => {
                  nodeMovedRef.current = false
                  freezeCamera()
                  setDraggingNode({ kind: 'opening', wallId, index: idx, opening: walls.find((w) => w.id === wallId)?.openings?.[idx] })
                  document.body.style.cursor = 'grabbing'
                }
              : undefined
          }
          onNodePointerDown={
            onUpdateWall
              ? (wallId, idx) => {
                  nodeMovedRef.current = false
                  freezeCamera()
                  setDraggingNode({ kind: 'wall', wallId, index: idx })
                  document.body.style.cursor = 'grabbing'
                }
              : undefined
          }
        />

        {/* Architectural dimensions: everything in 2D; the space and the selected wall or floor in 3D. */}
        {showDimensions && viewMode === '3d' && (() => {
          const s = dimensionScale(width, depth)
          const base = DIM_COLOR.base
          const is2d = viewMode === '2d'
          const hasPolygon = floorPolygon?.length >= 3
          const selWall = selectedElement?.type === 'wall' ? selectedElement.id : null
          const selFloor = selectedElement?.type === 'subfloor' ? selectedElement.id : null
          return (
            <DimensionLayer>
              <OverallDimensions width={width} depth={depth} offset={s * (is2d && hasPolygon ? 9 : 5)} y={0.03} scale={s} color={base} unit={unit} xray={is2d} />
              {is2d && hasPolygon && (
                <ChainDimensions points={floorPolygon} offset={s * 4} y={0.03} scale={s} color={base} unit={unit} xray />
              )}
              {subFloors.map((sf) => {
                const sel = sf.id === selFloor
                if ((!is2d && !sel) || sf.id === movingSubFloorId) return null
                return (
                  <ChainDimensions
                    key={`dim-sf-${sf.id}`}
                    points={sf.points}
                    offset={s * 3}
                    y={(sf.elevation ?? 0.06) + 0.02}
                    scale={s}
                    color={sel ? DIM_COLOR.accent : base}
                    emphasized={sel}
                    unit={unit}
                    xray={is2d}
                  />
                )
              })}
              {walls.map((w) => {
                const sel = w.id === selWall
                if ((!is2d && !sel) || w.id === movingWallId) return null
                const pts = w.points || []
                const loop = pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
                return (
                  <ChainDimensions
                    key={`dim-wall-${w.id}`}
                    points={loop ? pts.slice(0, -1) : pts}
                    closed={loop}
                    offset={(w.thickness ?? 0.16) / 2 + s * 3}
                    y={0.04}
                    scale={s}
                    color={sel ? DIM_COLOR.accent : base}
                    emphasized={sel}
                    unit={unit}
                    xray={is2d}
                  />
                )
              })}
            </DimensionLayer>
          )
        })()}

        {/* Active Sub-Floor / Wall Drawing Preview */}
        {isDrawMode && viewMode !== '2d' && (
          <DraftDrawOverlay
            drawMode={drawMode}
            draftPoints={draftPoints}
            hoverPoint={hoverPoint}
            draggingNodeIndex={
              draggingNode?.kind === 'draft' ? draggingNode.index : null
            }
            onNodePointerDown={(idx) => {
              nodeMovedRef.current = false
              freezeCamera()
              setDraggingNode({ kind: 'draft', index: idx })
              document.body.style.cursor = 'grabbing'
            }}
            onNodeClick={(idx) => {
              if (idx !== 0 || draftPointsRef.current.length < 3 || nodeMovedRef.current) return
              if (drawMode === 'subfloor') applyDrawing(draftPointsRef.current)
              // A wall closes into a loop when its first point is clicked again.
              else if (drawMode === 'wall') applyDrawing([...draftPointsRef.current, draftPointsRef.current[0]])
            }}
          />
        )}
        {/* Where the drawing point snapped: a ring on a corner, a smaller one on a wall or floor edge. */}
        {viewMode !== '2d' && snapMark && (isDrawMode ? hoverPoint : movingWallId || draggingNode?.kind === 'wall') && (
          <PointHandle
            position={[snapMark.x, 0.11, snapMark.z]}
            color="#16a34a"
            radius={snapMark.kind === 'point' ? 11 : 8}
            ring
          />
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
                isSelected={selectedItemId === item.instanceId || groupSet.has(item.instanceId)}
                isDrawMode={isDrawMode}
                onSelect={(id, shift) => (shift && onToggleSelectItem ? onToggleSelectItem(id) : onSelectItem(id))}
                onDragStart={startItemDrag}
                // A product in a group shows a plain ring: turning works on the whole group (card, R, < >).
                onRotateStart={onRotateItem && !isGroup ? startItemRotate : undefined}
                onHover={handleItemHover}
                registerGroup={registerGroup}
                onContextMenu={
                  onChangeItemSwatch
                    ? (id, cx, cy) => {
                        const r = rootRef.current?.getBoundingClientRect()
                        onSelectItem(id)
                        setSwatchMenu({ instanceId: id, x: cx - (r?.left || 0) + 6, y: cy - (r?.top || 0) + 6 })
                      }
                    : undefined
                }
              />
            )
          })}
        </Suspense>
        <CaptureBridge captureRef={captureRef} />
        {drawing && overlay.show && <DrawingPlane underlay={drawing} opacity={overlay.opacity} />}
        <WallsViewController enabled={viewMode === '3d'} />
        <QualityController />
        <GlRefBridge glRef={glRef} />
        <DropBridge dropRef={dropRef} invalidateRef={invalidateRef} />
        <RedrawOnLoad />
      </Canvas>

      <AiRenderModal
        isOpen={isRenderOpen}
        onClose={() => setIsRenderOpen(false)}
        capture={() => captureRef.current?.() || null}
        scene={() => describeSceneForRender({ project, parentSpace, activeSpace, productsMap, floorMat, subFloors, walls, floorMaterials })}
      />
    </div>
  )
}

// Text that tells the render model what is in the picture: the space, every product with its finish, and surfaces.
function describeSceneForRender({ project, parentSpace, activeSpace, productsMap, floorMat, subFloors, walls, floorMaterials }) {
  const items = activeSpace?.items || []
  const counts = new Map()
  for (const item of items) {
    const product = productsMap[item.productId]
    if (!product) continue
    const label = `${product.name} (${getItemFinishSummary(item, product)})`
    counts.set(label, (counts.get(label) || 0) + 1)
  }
  const products = [...counts].map(([label, n]) => (n > 1 ? `${n}x ${label}` : label))
  const decks = (subFloors || []).map((sf) => `${sf.name}: ${findFloorMaterial(sf.material, floorMaterials)?.name || sf.material}`)
  const wallMats = [...new Set((walls || []).map((w) => findWallMaterial(w.material)?.name).filter(Boolean))]

  const summary = [
    project?.name ? `Project "${project.name}"` : '',
    activeSpace ? `Space "${activeSpace.name}"${parentSpace ? ` in ${parentSpace.name}` : ''}, ${activeSpace.width} x ${activeSpace.depth} m` : '',
    items.length ? `${items.length} placed furniture pieces` : '',
  ].filter(Boolean).join('. ')
  const materials = [
    products.length ? `Products & finishes: ${products.join(' | ')}` : '',
    floorMat?.name ? `Floor: ${floorMat.name}` : '',
    decks.length ? `Decks / sub-floors: ${decks.join(', ')}` : '',
    wallMats.length ? `Walls: ${wallMats.join(', ')}` : '',
  ].filter(Boolean).join(String.fromCharCode(10))
  const fileName = [project?.name, activeSpace?.name].filter(Boolean).join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
  const hasWalls = (walls || []).length > 0
  const size = activeSpace ? `${activeSpace.width} x ${activeSpace.depth} m` : ''
  return { summary, materials, fileName, hasWalls, size }
}
