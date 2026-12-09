import React, { Suspense, useEffect, useMemo, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import GlbFurnitureMesh from './GlbFurnitureMesh'
import { findFloorMaterial, getSurfaceTexture } from '../utils/surfaceMaterials'
import { WallsViewController } from './WallsView'
import CaptureBridge from './CaptureBridge'
import RedrawOnLoad from './RedrawOnLoad'
import { DrawingPlane } from './DrawingOverlay'
import { EDGE_KINDS, isSolidWall, wallCutouts, wallLength } from '../utils/zoneShell'

// 3D view of a whole zone: every room's floor in place, the imported walls with real door and window openings
// (adapted from 2d_floorplan view3d.js buildWall), and the products placed in each room.
// Read-only: click a room's floor to open it for furnishing.

const wallMat = new THREE.MeshStandardMaterial({ color: '#ece8df', roughness: 0.9 })
const capMat = new THREE.MeshStandardMaterial({ color: '#3f3a34', roughness: 0.8 })
const doorMat = new THREE.MeshStandardMaterial({ color: '#7a4e2d', roughness: 0.65 })
const trimMat = new THREE.MeshStandardMaterial({ color: '#f5f2ea', roughness: 0.5 })
const glassMat = new THREE.MeshStandardMaterial({ color: '#bfe3f2', transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.1 })
const frameLine = new THREE.LineBasicMaterial({ color: '#5b4636' })

function edgeMesh(w, len, kind) {
  const spec = EDGE_KINDS[kind] || EDGE_KINDS.railing
  const g = new THREE.Group()
  const mat = spec.glass ? glassMat : new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.6 })
  const panel = new THREE.Mesh(new THREE.BoxGeometry(len, spec.glass ? spec.height : 0.05, spec.thickness), mat)
  panel.position.set(len / 2, spec.glass ? spec.height / 2 : spec.height, 0)
  g.add(panel)
  if (!spec.glass) {
    // posts every ~1.2 m under the top rail
    const posts = Math.max(2, Math.round(len / 1.2) + 1)
    for (let i = 0; i < posts; i++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, spec.height, 0.05), mat)
      post.position.set((len * i) / (posts - 1), spec.height / 2, 0)
      g.add(post)
    }
  }
  return g
}

// One wall as a group placed in the drawing frame; openings are holes with a door leaf or a glazed window.
function buildWall(shell, wi, height) {
  const w = shell.walls[wi]
  const len = wallLength(w)
  if (len < 0.05) return null
  const angle = Math.atan2(-(w.b.y - w.a.y), w.b.x - w.a.x)
  let g
  if (!isSolidWall(w)) {
    g = edgeMesh(w, len, w.kind)
  } else {
    const H = height, T = w.thickness || 0.15
    const ext = T / 2, L = len + 2 * ext
    const shape = new THREE.Shape([[0, 0], [L, 0], [L, H], [0, H]].map(([x, y]) => new THREE.Vector2(x, y)))
    const cutouts = wallCutouts(shell, wi, H)
    for (const k of cutouts) {
      const c = k.c + ext
      shape.holes.push(new THREE.Path([[c - k.half, k.sill], [c + k.half, k.sill], [c + k.half, k.top], [c - k.half, k.top]].map(([x, y]) => new THREE.Vector2(x, y))))
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false })
    geo.translate(-ext, 0, -T / 2)
    const mesh = new THREE.Mesh(geo, wallMat)
    mesh.castShadow = mesh.receiveShadow = true
    const cap = new THREE.Mesh(new THREE.BoxGeometry(L, 0.03, T + 0.006), capMat)
    cap.position.set(L / 2 - ext, H + 0.015, 0)
    g = new THREE.Group()
    g.add(mesh, cap)
    for (const k of cutouts) {
      const ow = k.half * 2, oh = k.top - k.sill, cx = k.c, cy = k.sill + oh / 2
      if (k.type === 'window') {
        const pane = new THREE.Mesh(new THREE.BoxGeometry(ow, oh, 0.02), glassMat)
        pane.position.set(cx, cy, 0)
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(ow, oh, T + 0.015)), frameLine)
        edges.position.set(cx, cy, 0)
        const mullV = new THREE.Mesh(new THREE.BoxGeometry(0.03, oh, 0.045), doorMat)
        mullV.position.set(cx, cy, 0)
        const mullH = new THREE.Mesh(new THREE.BoxGeometry(ow, 0.03, 0.045), doorMat)
        mullH.position.set(cx, cy, 0)
        const sill = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.06, 0.035, T + 0.05), trimMat)
        sill.position.set(cx, k.sill, 0)
        g.add(pane, edges, mullV, mullH, sill)
      } else {
        const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(ow, oh, T + 0.015)), frameLine)
        frame.position.set(cx, cy, 0)
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(ow - 0.04, oh - 0.02, 0.045), doorMat)
        leaf.position.set(cx, cy, 0)
        leaf.castShadow = true
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), trimMat)
        knob.position.set(cx + ow * 0.34, Math.min(cy - 0.05, 1.0), 0.04)
        g.add(frame, leaf, knob)
      }
    }
  }
  g.position.set(w.a.x, 0, w.a.y)
  g.rotation.y = angle
  // For the walls view (WallsView.jsx): middle in the plan, facing direction; railings and fences never block.
  const ux = (w.b.x - w.a.x) / len, uy = (w.b.y - w.a.y) / len
  g.userData.wallView = { mid: [(w.a.x + w.b.x) / 2, (w.a.y + w.b.y) / 2], n: [-uy, ux], low: !isSolidWall(w) }
  return g
}

function disposeTree(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose?.()
    if (o.material && ![wallMat, capMat, doorMat, trimMat, glassMat, frameLine].includes(o.material)) o.material.dispose?.()
  })
}

function Walls({ shell, height }) {
  const group = useMemo(() => {
    const g = new THREE.Group()
    shell.walls.forEach((_, wi) => {
      const m = buildWall(shell, wi, height)
      if (m) g.add(m)
    })
    return g
  }, [shell, height])
  useEffect(() => () => disposeTree(group), [group])
  return <primitive object={group} />
}

function RoomFloor({ room, hot, onHover, onOpen, isDark }) {
  const { space: s, cx, cz } = room
  const mat = findFloorMaterial(s.floorMaterial)
  const geometry = useMemo(() => {
    const pts = s.floorPolygon?.length >= 3
      ? s.floorPolygon
      : [[-s.width / 2, -s.depth / 2], [s.width / 2, -s.depth / 2], [s.width / 2, s.depth / 2], [-s.width / 2, s.depth / 2]]
    // Shape in (x, -z), laid flat by rotating -90° about X, so [x, z] lands on world (x, z).
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)))
    return new THREE.ShapeGeometry(shape)
  }, [s.floorPolygon, s.width, s.depth])
  const texture = useMemo(() => {
    if (!mat?.pattern) return null
    const tile = mat.tileSize || 1.5
    return getSurfaceTexture(mat, 1 / tile, 1 / tile)
  }, [mat])
  useEffect(() => () => { geometry.dispose(); texture?.dispose() }, [geometry, texture])

  return (
    <group position={[cx, 0, cz]}>
      <mesh
        geometry={geometry}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.005, 0]}
        receiveShadow
        onPointerOver={(e) => { e.stopPropagation(); onHover(s.id); document.body.style.cursor = 'pointer' }}
        onPointerOut={() => { onHover(null); document.body.style.cursor = '' }}
        onClick={(e) => {
          if (e.delta > 4) return // was a camera drag
          e.stopPropagation()
          onOpen(s.id)
        }}
      >
        <meshStandardMaterial
          map={texture}
          color={texture ? '#ffffff' : mat?.color || '#ddd5c7'}
          roughness={mat?.roughness ?? 0.65}
          metalness={mat?.metalness ?? 0.04}
          emissive={hot ? '#f59e0b' : '#000000'}
          emissiveIntensity={hot ? 0.25 : 0}
        />
      </mesh>
      <Html position={[0, 0.1, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <div
          className={`select-none whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-semibold shadow-sm ${
            hot
              ? 'border-amber-400 bg-amber-50 text-amber-900'
              : isDark
                ? 'border-slate-700 bg-slate-900/85 text-slate-100'
                : 'border-slate-200 bg-white/90 text-slate-800'
          }`}
        >
          {s.name}
        </div>
      </Html>
    </group>
  )
}

// 3D: an angled view of the whole plan. Top view (the 2D mode): straight down, high enough that the whole plan
// fits the window, refitted when the window resizes.
const FOV = 42
const TOP_FOV = 8
function FitCamera({ bounds, topView, height }) {
  const { camera, controls, size: viewport, invalidate } = useThree()
  const aspect = viewport.width / Math.max(1, viewport.height)
  useEffect(() => {
    // A narrow lens from far away in top view, so walls look flat like a drawn plan instead of looming.
    camera.fov = topView ? TOP_FOV : FOV
    camera.updateProjectionMatrix()
    if (topView) {
      const t = Math.tan(THREE.MathUtils.degToRad(TOP_FOV) / 2)
      const dist = Math.max(bounds.d / 2 / t, bounds.w / 2 / (t * aspect), 3) * 1.15 + height
      camera.position.set(0, dist, 0.001)
    } else {
      const size = Math.max(bounds.w, bounds.d, 6)
      camera.position.set(size * 0.55, size * 0.85, size * 0.95)
    }
    camera.lookAt(0, 0, 0)
    if (controls) { controls.target.set(0, 0, 0); controls.update() }
    invalidate()
  }, [bounds.w, bounds.d, topView, height, aspect, camera, controls, invalidate])
  return null
}

export default function ZonePlan3D({ rooms, shell, bounds, productsMap, isDark, onSelectSpace, captureRef, drawing, drawingOpacity = 0.5, topView = false }) {
  const [hoverId, setHoverId] = useState(null)
  const height = shell?.wallHeight || 2.7
  // Center the plan on the origin so the camera orbits around its middle.
  const ox = -(bounds.x0 + bounds.x1) / 2
  const oz = -(bounds.z0 + bounds.z1) / 2
  const size = Math.max(bounds.w, bounds.d, 6)

  return (
    <Canvas shadows frameloop="demand" dpr={[1, 1.75]} camera={{ fov: FOV, near: 0.1, far: 1000, position: [size, size, size] }}>
      <color attach="background" args={[isDark ? '#0b1120' : '#eef2f6']} />
      <ambientLight intensity={isDark ? 0.6 : 0.8} />
      <hemisphereLight args={[isDark ? '#f8fafc' : '#ffffff', isDark ? '#1e293b' : '#cbd5e1', isDark ? 0.45 : 0.6]} />
      <directionalLight position={[size * 0.6, size * 1.1, size * 0.4]} intensity={isDark ? 1.1 : 1.0} castShadow shadow-mapSize={[2048, 2048]}>
        <orthographicCamera attach="shadow-camera" args={[-size, size, size, -size, 0.1, size * 4]} />
      </directionalLight>
      {/* Top view is fixed: no orbit, no panning; the wheel still zooms in and out. */}
      <OrbitControls
        makeDefault
        enableRotate={!topView}
        enablePan={!topView}
        maxPolarAngle={Math.PI / 2 - 0.04}
        minDistance={2}
        maxDistance={topView ? size * 12 : size * 3}
      />
      <FitCamera bounds={bounds} topView={topView} height={height} />
      <WallsViewController enabled={!topView} />
      <RedrawOnLoad />
      {captureRef && <CaptureBridge captureRef={captureRef} />}

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <planeGeometry args={[size * 4, size * 4]} />
        <meshStandardMaterial color={isDark ? '#111827' : '#e5e7eb'} roughness={1} />
      </mesh>

      <group position={[ox, 0, oz]}>
        {rooms.map((r) => (
          <RoomFloor key={r.space.id} room={r} hot={hoverId === r.space.id} onHover={setHoverId} onOpen={onSelectSpace} isDark={isDark} />
        ))}
        {drawing && <DrawingPlane underlay={drawing} opacity={drawingOpacity} />}
        {shell?.walls?.length > 0 && <Walls shell={shell} height={height} />}
        {rooms.map(({ space: s, cx, cz }) => (
          <group key={`items-${s.id}`} position={[cx, 0, cz]}>
            {(s.items || []).map((item) => {
              const product = productsMap[item.productId]
              if (!product) return null
              return (
                <Suspense key={item.instanceId} fallback={null}>
                  <GlbFurnitureMesh item={item} product={product} isSelected={false} isDrawMode={false} onSelect={() => onSelectSpace(s.id)} onDragStart={() => {}} />
                </Suspense>
              )
            })}
          </group>
        ))}
      </group>
    </Canvas>
  )
}
