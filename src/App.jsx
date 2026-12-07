import React, { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import mockData from './data/mockData.json'
import {
  buildPlannerFilePayload,
  computeProjectFulfillment,
  getSurfaceElevationAt,
  parsePlannerFilePayload,
  uid,
} from './utils/spaceUtils'
import {
  clearProductApiCache,
  fetchProductBySku,
} from './services/productApi'
import {
  clearStoredAuthToken,
  fetchMyUser,
  getStoredAuthToken,
  loginWithCredentials,
  normalizeToken,
  setStoredAuthToken,
} from './services/authService'
import { getDefaultSwatchesForProduct } from './utils/materialUtils'
import AuthModal from './components/AuthModal'
import StartupModal from './components/StartupModal'
import TopBar from './components/TopBar'
import SpacesSidebar from './components/SpacesSidebar'
import SpaceCanvas3D from './components/SpaceCanvas3D'
import InspectorPanel from './components/InspectorPanel'
import AddProductModal from './components/AddProductModal'
import CreateProjectModal from './components/CreateProjectModal'
import EditProjectModal from './components/EditProjectModal'
import CreateSpaceModal from './components/CreateSpaceModal'
import EditSpaceModal from './components/EditSpaceModal'
import FulfillmentModal from './components/FulfillmentModal'

function findFirstLeafSpaceId(project) {
  if (!project) return null
  for (const space of project.spaces) {
    if (space.hasSubSpaces) {
      if (space.subSpaces.length > 0) return space.subSpaces[0].id
    } else {
      return space.id
    }
  }
  return null
}

function findLeafSpaceContext(project, spaceId) {
  if (!project || !spaceId) return { parentSpace: null, activeSpace: null }
  for (const space of project.spaces) {
    if (space.hasSubSpaces) {
      const sub = space.subSpaces.find((s) => s.id === spaceId)
      if (sub) return { parentSpace: space, activeSpace: sub }
    } else if (space.id === spaceId) {
      return { parentSpace: null, activeSpace: space }
    }
  }
  return { parentSpace: null, activeSpace: null }
}

function collectProjectSkus(projects = []) {
  const skus = new Set()
  for (const proj of projects) {
    for (const space of proj.spaces || []) {
      const leaves = space.hasSubSpaces ? space.subSpaces || [] : [space]
      for (const leaf of leaves) {
        for (const item of leaf.items || []) {
          if (item.productId) skus.add(item.productId)
        }
      }
    }
  }
  return Array.from(skus)
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    const saved = window.localStorage.getItem('tcv-theme')
    return saved === 'dark' ? 'dark' : 'light'
  })

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    window.localStorage.setItem('tcv-theme', theme)
  }, [theme])

  const [isSidebarOpen, setIsSidebarOpen] = useState(true)

  // Authentication state (Authorization: Token <key> via /api/v-space/myuser)
  const [authToken, setAuthToken] = useState('')
  const [authUser, setAuthUser] = useState(null)
  const [authChecking, setAuthChecking] = useState(true)
  const [authLoading, setAuthLoading] = useState(false)
  const [authError, setAuthError] = useState(null)

  useEffect(() => {
    let cancelled = false

    const initAuth = async () => {
      const params = new URLSearchParams(window.location.search)
      const urlToken = normalizeToken(params.get('token') || '')
      if (urlToken) {
        setStoredAuthToken(urlToken)
        params.delete('token')
        const nextUrl = `${window.location.pathname}${
          params.toString() ? `?${params.toString()}` : ''
        }${window.location.hash}`
        window.history.replaceState({}, '', nextUrl)
      }

      const token = urlToken || getStoredAuthToken()
      if (!token) {
        if (!cancelled) setAuthChecking(false)
        return
      }

      try {
        const userProfile = await fetchMyUser(token)
        if (cancelled) return
        setAuthToken(token)
        setAuthUser(userProfile)
        setAuthError(null)
      } catch (err) {
        if (cancelled) return
        clearStoredAuthToken()
        setAuthToken('')
        setAuthUser(null)
        setAuthError(err.message || 'Session expired. Please enter a valid token.')
      } finally {
        if (!cancelled) setAuthChecking(false)
      }
    }

    initAuth()
    return () => {
      cancelled = true
    }
  }, [])

  const handleLogin = async (username, password) => {
    setAuthLoading(true)
    setAuthError(null)
    try {
      const { token, user: userProfile } = await loginWithCredentials(
        username,
        password
      )
      clearProductApiCache()
      setStoredAuthToken(token)
      setAuthToken(token)
      setAuthUser(userProfile)
      setShowStartupModal(true)
      setDemoPlannerError(null)
    } catch (err) {
      setAuthError(err.message || 'Invalid username or password.')
    } finally {
      setAuthLoading(false)
    }
  }

  const handleLogout = () => {
    clearStoredAuthToken()
    clearProductApiCache()
    setAuthToken('')
    setAuthUser(null)
    setAuthError(null)
    setProductsMap({})
    setProjects([])
    setSelectedProjectId(null)
    setSelectedSpaceId(null)
    setSelectedItemId(null)
    setSelectedElement(null)
    setShowStartupModal(true)
    setDemoPlannerError(null)
    setIsAddProductOpen(false)
    setIsFulfillmentOpen(false)
  }

  // Dynamic products catalog map hydrated directly from GoPro 3D Configurator API
  const [productsMap, setProductsMap] = useState({})

  // Start empty by default; user chooses "New Project" or "Demo Rio Planner" after login
  const [projects, setProjects] = useState([])
  const [selectedProjectId, setSelectedProjectId] = useState(null)
  const [selectedSpaceId, setSelectedSpaceId] = useState(null)
  const [selectedItemId, setSelectedItemId] = useState(null)
  const [selectedElement, setSelectedElement] = useState(null) // { type: 'subfloor' | 'wall', id: string } | null

  // Post-login startup confirmation popup ("New Project" vs "Demo Rio Planner")
  const [showStartupModal, setShowStartupModal] = useState(true)
  const [loadingDemoPlanner, setLoadingDemoPlanner] = useState(false)
  const [demoPlannerError, setDemoPlannerError] = useState(null)

  // Modal states
  const [isAddProductOpen, setIsAddProductOpen] = useState(false)
  const [isNewProjectOpen, setIsNewProjectOpen] = useState(false)
  const [editingProject, setEditingProject] = useState(null)
  const [editingSpace, setEditingSpace] = useState(null)
  const [addSpaceParentId, setAddSpaceParentId] = useState(undefined) // undefined = closed, null = root space, string = parent space id
  const [isFulfillmentOpen, setIsFulfillmentOpen] = useState(false)
  const [plannerFileStatus, setPlannerFileStatus] = useState(null)

  const showPlannerStatus = (type, message) => {
    setPlannerFileStatus({ type, message })
    window.clearTimeout(window.__tcvPlannerStatusTimer)
    window.__tcvPlannerStatusTimer = window.setTimeout(() => {
      setPlannerFileStatus(null)
    }, 3500)
  }

  const hydrateSkusForProjects = async (targetProjects, isCancelled = () => false) => {
    const skus = collectProjectSkus(targetProjects)
    if (skus.length === 0) return

    const results = await Promise.allSettled(
      skus.map((sku) => fetchProductBySku(sku))
    )
    if (isCancelled()) return

    const hydratedById = {}

    setProductsMap((prev) => {
      const next = { ...prev }
      results.forEach((res, idx) => {
        const sku = skus[idx]
        if (res.status === 'fulfilled' && res.value) {
          const merged = {
            ...prev[sku],
            ...res.value,
            id: sku,
            sku,
          }
          next[sku] = merged
          hydratedById[sku] = merged
        }
      })
      return next
    })

    // Initialize default variant swatches only on items that don't already have saved swatches
    const initItems = (items = []) =>
      items.map((item) => {
        if (item.swatches) return item
        const defaults = getDefaultSwatchesForProduct(hydratedById[item.productId])
        if (!defaults) return item
        return {
          ...item,
          swatches: { ...defaults },
        }
      })

    setProjects((prev) =>
      prev.map((proj) => ({
        ...proj,
        spaces: proj.spaces.map((space) =>
          space.hasSubSpaces
            ? {
                ...space,
                subSpaces: space.subSpaces.map((sub) => ({
                  ...sub,
                  items: initItems(sub.items),
                })),
              }
            : {
                ...space,
                items: initItems(space.items),
              }
        ),
      }))
    )
  }

  // Hydrate all SKUs placed in current projects directly from GoPro 3D Configurator API
  useEffect(() => {
    if (!authToken) return
    let cancelled = false
    hydrateSkusForProjects(projects, () => cancelled)
    return () => {
      cancelled = true
    }
  }, [authToken])

  const handleSavePlanner = () => {
    try {
      const payload = buildPlannerFilePayload({
        projects,
        selectedProjectId,
        selectedSpaceId,
        productsMap,
        floorMaterials: mockData.floorMaterials,
      })

      const activeProj =
        projects.find((p) => p.id === selectedProjectId) || projects[0]
      const slug = (activeProj?.name || 'planner')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
      const dateStr = new Date().toISOString().slice(0, 10)
      const filename = `tricov-planner-${slug || 'file'}-${dateStr}.json`

      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
      URL.revokeObjectURL(url)

      showPlannerStatus('success', `Saved ${filename}`)
    } catch (err) {
      console.error(err)
      showPlannerStatus('error', err.message || 'Failed to save planner file')
    }
  }

  const applyLoadedPlannerPayload = (rawJson, sourceName) => {
    const parsed = parsePlannerFilePayload(rawJson)

    const nextProject =
      parsed.projects.find((p) => p.id === parsed.selectedProjectId) ||
      parsed.projects[0] ||
      null
    const nextSpaceExists =
      nextProject &&
      parsed.selectedSpaceId &&
      Boolean(findLeafSpaceContext(nextProject, parsed.selectedSpaceId).activeSpace)
    const nextSpaceId = nextSpaceExists
      ? parsed.selectedSpaceId
      : findFirstLeafSpaceId(nextProject)

    setProjects(parsed.projects)
    setSelectedProjectId(nextProject?.id || null)
    setSelectedSpaceId(nextSpaceId)
    setSelectedItemId(null)
    setShowStartupModal(false)

    showPlannerStatus(
      'success',
      `Loaded ${parsed.projects.length} ${
        parsed.projects.length === 1 ? 'project' : 'projects'
      } from ${sourceName}`
    )

    if (authToken) {
      hydrateSkusForProjects(parsed.projects)
    }
  }

  const handleLoadPlannerFile = async (file) => {
    try {
      const text = await file.text()
      const rawJson = JSON.parse(text)
      applyLoadedPlannerPayload(rawJson, file.name)
    } catch (err) {
      console.error(err)
      showPlannerStatus(
        'error',
        err.message || 'Invalid planner JSON file'
      )
    }
  }

  const handleLoadDemoPlanner = async () => {
    setLoadingDemoPlanner(true)
    setDemoPlannerError(null)
    try {
      const demoUrl = `${import.meta.env.BASE_URL}files/rio-planner.json`
      const res = await fetch(demoUrl)
      if (!res.ok) {
        throw new Error(`Failed to fetch demo planner (${res.status})`)
      }
      const rawJson = await res.json()
      applyLoadedPlannerPayload(rawJson, 'rio-planner.json')
    } catch (err) {
      console.error(err)
      setDemoPlannerError(
        err.message || 'Failed to load Demo Rio Planner file.'
      )
    } finally {
      setLoadingDemoPlanner(false)
    }
  }

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || projects[0] || null,
    [projects, selectedProjectId]
  )

  const { parentSpace, activeSpace } = useMemo(
    () => findLeafSpaceContext(selectedProject, selectedSpaceId),
    [selectedProject, selectedSpaceId]
  )

  const selectedItem = useMemo(
    () => activeSpace?.items?.find((i) => i.instanceId === selectedItemId) || null,
    [activeSpace, selectedItemId]
  )

  const fulfillmentSummary = useMemo(
    () => computeProjectFulfillment(selectedProject, productsMap),
    [selectedProject, productsMap]
  )

  // Helper to update the currently active leaf space immutably
  const mutateActiveSpace = (updater) => {
    setProjects((prev) =>
      prev.map((proj) => {
        if (proj.id !== selectedProject?.id) return proj
        return {
          ...proj,
          spaces: proj.spaces.map((space) => {
            if (space.hasSubSpaces) {
              return {
                ...space,
                subSpaces: space.subSpaces.map((sub) =>
                  sub.id === selectedSpaceId ? updater(sub) : sub
                ),
              }
            }
            return space.id === selectedSpaceId ? updater(space) : space
          }),
        }
      })
    )
  }

  const handleSelectProject = (projectId) => {
    const target = projects.find((p) => p.id === projectId)
    setSelectedProjectId(projectId)
    setSelectedSpaceId(findFirstLeafSpaceId(target))
    setSelectedItemId(null)
  }

  const handleSelectSpace = (spaceId) => {
    setSelectedSpaceId(spaceId)
    setSelectedItemId(null)
  }

  const handleChangeItemSwatch = (instanceId, optionKey, swatch) => {
    mutateActiveSpace((space) => ({
      ...space,
      items: space.items.map((item) => {
        if (item.instanceId !== instanceId) return item
        const product = productsMap[item.productId]
        const baseSwatches =
          item.swatches || getDefaultSwatchesForProduct(product) || {}
        return {
          ...item,
          color: swatch?.hsl || item.color,
          swatches: {
            ...baseSwatches,
            [optionKey]: swatch,
          },
        }
      }),
    }))
  }

  const handleResetItemSwatches = (instanceId) => {
    mutateActiveSpace((space) => ({
      ...space,
      items: space.items.map((item) => {
        if (item.instanceId !== instanceId) return item
        const product = productsMap[item.productId]
        const defaults = getDefaultSwatchesForProduct(product)
        return {
          ...item,
          color: product?.defaultColor || item.color,
          swatches: defaults ? { ...defaults } : null,
        }
      }),
    }))
  }

  const handleBatchSwatchByProduct = (productId, swatches) => {
    const product = productsMap[productId]
    const resolvedSwatches =
      swatches || getDefaultSwatchesForProduct(product) || null
    mutateActiveSpace((space) => ({
      ...space,
      items: space.items.map((item) =>
        item.productId === productId
          ? {
              ...item,
              swatches: resolvedSwatches ? { ...resolvedSwatches } : null,
            }
          : item
      ),
    }))
  }

  const handleMoveItem = (instanceId, x, z, explicitY = null) => {
    mutateActiveSpace((space) => {
      const y =
        typeof explicitY === 'number' && Number.isFinite(explicitY)
          ? Number(explicitY.toFixed(3))
          : getSurfaceElevationAt(x, z, space.subFloors)
      return {
        ...space,
        items: space.items.map((item) =>
          item.instanceId === instanceId ? { ...item, x, y, z } : item
        ),
      }
    })
  }

  const handleUpdateItemTransform = (instanceId, patch) => {
    mutateActiveSpace((space) => ({
      ...space,
      items: space.items.map((item) =>
        item.instanceId === instanceId ? { ...item, ...patch } : item
      ),
    }))
  }

  const handleDuplicateItem = (instanceId) => {
    const source = activeSpace?.items?.find((i) => i.instanceId === instanceId)
    if (!source) return
    const nextX = Number(
      Math.min(activeSpace.width / 2 - 0.5, source.x + 1.0).toFixed(2)
    )
    const nextZ = Number(
      Math.min(activeSpace.depth / 2 - 0.5, source.z + 1.0).toFixed(2)
    )
    const copy = {
      ...source,
      swatches: source.swatches ? { ...source.swatches } : null,
      instanceId: uid('furn'),
      x: nextX,
      y: getSurfaceElevationAt(nextX, nextZ, activeSpace.subFloors),
      z: nextZ,
    }
    mutateActiveSpace((space) => ({
      ...space,
      items: [...space.items, copy],
    }))
    setSelectedItemId(copy.instanceId)
  }

  const handleDeleteItem = (instanceId) => {
    mutateActiveSpace((space) => ({
      ...space,
      items: space.items.filter((i) => i.instanceId !== instanceId),
    }))
    if (selectedItemId === instanceId) setSelectedItemId(null)
  }

  const handleAddProductToSpace = (product, quantity) => {
    if (!activeSpace || !product) return

    // Register or update the dynamically fetched API product in productsMap
    setProductsMap((prev) => ({
      ...prev,
      [product.id]: {
        ...prev[product.id],
        ...product,
      },
    }))

    const defaultSwatches = getDefaultSwatchesForProduct(product)
    const newItems = []
    const stepX = Math.max(1.2, (product.dimensions?.width || 1.2) + 0.5)
    const stepZ = Math.max(1.2, (product.dimensions?.depth || 1.0) + 0.5)
    const cols = Math.max(1, Math.ceil(Math.sqrt(quantity)))

    for (let i = 0; i < quantity; i++) {
      const col = i % cols
      const row = Math.floor(i / cols)
      const rawX = (col - (cols - 1) / 2) * stepX
      const rawZ = (row - (Math.ceil(quantity / cols) - 1) / 2) * stepZ
      const halfW = activeSpace.width / 2 - 0.6
      const halfD = activeSpace.depth / 2 - 0.6
      const px = Number(Math.max(-halfW, Math.min(halfW, rawX)).toFixed(2))
      const pz = Number(Math.max(-halfD, Math.min(halfD, rawZ)).toFixed(2))
      newItems.push({
        instanceId: uid('furn'),
        productId: product.id,
        x: px,
        y: getSurfaceElevationAt(px, pz, activeSpace.subFloors),
        z: pz,
        rotation: 0,
        color: product.defaultColor || '#C8B8A2',
        swatches: defaultSwatches ? { ...defaultSwatches } : null,
      })
    }

    mutateActiveSpace((space) => ({
      ...space,
      items: [...space.items, ...newItems],
    }))

    if (newItems.length > 0) {
      setSelectedItemId(newItems[0].instanceId)
    }
  }

  const handleUpdateSpaceProps = (patch) => {
    mutateActiveSpace((space) => ({
      ...space,
      ...patch,
    }))
  }

  const handleCreateProject = ({
    name,
    client,
    location,
    initialSpaceName,
    width,
    depth,
  }) => {
    const firstSpaceId = uid('space')
    const newProj = {
      id: uid('proj'),
      name,
      client,
      location,
      status: 'In Design',
      spaces: [
        {
          id: firstSpaceId,
          name: initialSpaceName,
          hasSubSpaces: false,
          width,
          depth,
          multiplier: 1,
          floorMaterial: 'pearl',
          floorPolygon: null,
          items: [],
          subSpaces: [],
        },
      ],
    }
    setProjects((prev) => [...prev, newProj])
    setSelectedProjectId(newProj.id)
    setSelectedSpaceId(firstSpaceId)
    setSelectedItemId(null)
  }

  const handleUpdateProject = (projectId, patch) => {
    setProjects((prev) =>
      prev.map((proj) => (proj.id === projectId ? { ...proj, ...patch } : proj))
    )
  }

  const handleUpdateSpace = (spaceId, patch) => {
    if (!selectedProject || !patch) return
    setProjects((prev) =>
      prev.map((proj) => {
        if (proj.id !== selectedProject.id) return proj
        return {
          ...proj,
          spaces: proj.spaces.map((space) => {
            if (space.id === spaceId) {
              return { ...space, ...patch }
            }
            if (space.hasSubSpaces) {
              return {
                ...space,
                subSpaces: space.subSpaces.map((sub) =>
                  sub.id === spaceId ? { ...sub, ...patch } : sub
                ),
              }
            }
            return space
          }),
        }
      })
    )
  }

  const handleCreateSpace = ({
    parentSpaceId,
    name,
    hasSubSpaces,
    firstSubName,
    width,
    depth,
    multiplier,
    floorMaterial,
  }) => {
    if (!selectedProject) return

    if (parentSpaceId) {
      const subId = uid('sub')
      const newSub = {
        id: subId,
        name,
        width,
        depth,
        multiplier,
        floorMaterial,
        floorPolygon: null,
        items: [],
      }
      setProjects((prev) =>
        prev.map((proj) =>
          proj.id !== selectedProject.id
            ? proj
            : {
                ...proj,
                spaces: proj.spaces.map((sp) =>
                  sp.id === parentSpaceId
                    ? { ...sp, subSpaces: [...sp.subSpaces, newSub] }
                    : sp
                ),
              }
        )
      )
      setSelectedSpaceId(subId)
      setSelectedItemId(null)
      return
    }

    if (hasSubSpaces) {
      const groupId = uid('space')
      const subId = uid('sub')
      const newGroup = {
        id: groupId,
        name,
        hasSubSpaces: true,
        subSpaces: [
          {
            id: subId,
            name: firstSubName,
            width,
            depth,
            multiplier,
            floorMaterial,
            floorPolygon: null,
            items: [],
          },
        ],
      }
      setProjects((prev) =>
        prev.map((proj) =>
          proj.id !== selectedProject.id
            ? proj
            : { ...proj, spaces: [...proj.spaces, newGroup] }
        )
      )
      setSelectedSpaceId(subId)
      setSelectedItemId(null)
    } else {
      const spaceId = uid('space')
      const newSpace = {
        id: spaceId,
        name,
        hasSubSpaces: false,
        width,
        depth,
        multiplier,
        floorMaterial,
        floorPolygon: null,
        items: [],
        subSpaces: [],
      }
      setProjects((prev) =>
        prev.map((proj) =>
          proj.id !== selectedProject.id
            ? proj
            : { ...proj, spaces: [...proj.spaces, newSpace] }
        )
      )
      setSelectedSpaceId(spaceId)
      setSelectedItemId(null)
    }
  }

  const handleSelectItem = (instanceId) => {
    setSelectedItemId(instanceId)
    if (instanceId) {
      setSelectedElement(null)
    }
  }

  const handleSelectElement = (element) => {
    setSelectedElement(element)
    if (element) {
      setSelectedItemId(null)
    }
  }

  const handleAddSubFloor = (points) => {
    if (!activeSpace || !Array.isArray(points) || points.length < 3) return
    const existing = activeSpace.subFloors || []
    const newSubFloor = {
      id: uid('subfloor'),
      name: `Sub-Floor / Deck ${existing.length + 1}`,
      points,
      material: 'deck-teak',
      elevation: 0.06,
    }
    const nextSubFloors = [...existing, newSubFloor]
    mutateActiveSpace((space) => ({
      ...space,
      subFloors: nextSubFloors,
      items: (space.items || []).map((item) => ({
        ...item,
        y: getSurfaceElevationAt(item.x, item.z, nextSubFloors),
      })),
    }))
    setSelectedItemId(null)
    setSelectedElement({ type: 'subfloor', id: newSubFloor.id })
  }

  const handleUpdateSubFloor = (subFloorId, patch) => {
    if (!activeSpace || !subFloorId || !patch) return
    const nextSubFloors = (activeSpace.subFloors || []).map((sf) =>
      sf.id === subFloorId ? { ...sf, ...patch } : sf
    )
    mutateActiveSpace((space) => ({
      ...space,
      subFloors: nextSubFloors,
      items: (space.items || []).map((item) => ({
        ...item,
        y: getSurfaceElevationAt(item.x, item.z, nextSubFloors),
      })),
    }))
  }

  const handleDeleteSubFloor = (subFloorId) => {
    if (!activeSpace || !subFloorId) return
    const nextSubFloors = (activeSpace.subFloors || []).filter(
      (sf) => sf.id !== subFloorId
    )
    mutateActiveSpace((space) => ({
      ...space,
      subFloors: nextSubFloors,
      items: (space.items || []).map((item) => ({
        ...item,
        y: getSurfaceElevationAt(item.x, item.z, nextSubFloors),
      })),
    }))
    if (selectedElement?.type === 'subfloor' && selectedElement.id === subFloorId) {
      setSelectedElement(null)
    }
  }

  const handleAddWall = (points) => {
    if (!activeSpace || !Array.isArray(points) || points.length < 2) return
    const existing = activeSpace.walls || []
    const newWall = {
      id: uid('wall'),
      name: `Wall ${existing.length + 1}`,
      points,
      material: 'wall-wpc-teak',
      height: 3.0,
      thickness: 0.16,
    }
    handleUpdateSpaceProps({ walls: [...existing, newWall] })
    setSelectedItemId(null)
    setSelectedElement({ type: 'wall', id: newWall.id })
  }

  const handleUpdateWall = (wallId, patch) => {
    if (!activeSpace || !wallId || !patch) return
    const next = (activeSpace.walls || []).map((w) =>
      w.id === wallId ? { ...w, ...patch } : w
    )
    handleUpdateSpaceProps({ walls: next })
  }

  const handleDeleteWall = (wallId) => {
    if (!activeSpace || !wallId) return
    const next = (activeSpace.walls || []).filter((w) => w.id !== wallId)
    handleUpdateSpaceProps({ walls: next })
    if (selectedElement?.type === 'wall' && selectedElement.id === wallId) {
      setSelectedElement(null)
    }
  }

  useEffect(() => {
    setSelectedElement(null)
  }, [selectedSpaceId])

  // Keyboard Delete / Backspace support for selected product, sub-floor, or wall
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      const target = e.target
      const tag = target?.tagName?.toUpperCase()
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return
      }

      if (selectedItemId) {
        e.preventDefault()
        handleDeleteItem(selectedItemId)
      } else if (selectedElement?.type === 'subfloor') {
        e.preventDefault()
        handleDeleteSubFloor(selectedElement.id)
      } else if (selectedElement?.type === 'wall') {
        e.preventDefault()
        handleDeleteWall(selectedElement.id)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedItemId, selectedElement, activeSpace])

  const modalParentSpace =
    typeof addSpaceParentId === 'string'
      ? selectedProject?.spaces.find((s) => s.id === addSpaceParentId) || null
      : null

  if (authChecking) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300">
        <Loader2 className="h-8 w-8 animate-spin text-amber-500" />
        <p className="mt-3 text-xs font-medium">
          Verifying authorization token...
        </p>
      </div>
    )
  }

  if (!authUser) {
    return (
      <AuthModal
        loading={authLoading}
        error={authError}
        theme={theme}
        onChangeTheme={setTheme}
        onLogin={handleLogin}
      />
    )
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors duration-200">
      <TopBar
        user={authUser}
        theme={theme}
        onChangeTheme={setTheme}
        onOpenFulfillment={() => setIsFulfillmentOpen(true)}
        fulfillmentSummary={fulfillmentSummary}
        onSavePlanner={handleSavePlanner}
        onLoadPlannerFile={handleLoadPlannerFile}
        plannerFileStatus={plannerFileStatus}
        onLogout={handleLogout}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <SpacesSidebar
          user={authUser}
          projects={projects}
          project={selectedProject}
          selectedSpaceId={selectedSpaceId}
          isOpen={isSidebarOpen}
          onToggleOpen={() => setIsSidebarOpen((prev) => !prev)}
          onSelectProject={handleSelectProject}
          onOpenNewProject={() => setIsNewProjectOpen(true)}
          onOpenEditProject={setEditingProject}
          onSelectSpace={handleSelectSpace}
          onOpenAddSpace={(parentId) => setAddSpaceParentId(parentId)}
          onOpenEditSpace={setEditingSpace}
        />

        <SpaceCanvas3D
          isDark={theme === 'dark'}
          project={selectedProject}
          parentSpace={parentSpace}
          activeSpace={activeSpace}
          productsMap={productsMap}
          floorMaterials={mockData.floorMaterials}
          selectedItemId={selectedItemId}
          selectedElement={selectedElement}
          onSelectItem={handleSelectItem}
          onSelectElement={handleSelectElement}
          onMoveItem={handleMoveItem}
          onAddSubFloor={handleAddSubFloor}
          onAddWall={handleAddWall}
          onOpenAddProduct={() => setIsAddProductOpen(true)}
        />

        <InspectorPanel
          parentSpace={parentSpace}
          activeSpace={activeSpace}
          productsMap={productsMap}
          floorMaterials={mockData.floorMaterials}
          currency={authUser.currency}
          selectedItem={selectedItem}
          selectedElement={selectedElement}
          onSelectItem={handleSelectItem}
          onSelectElement={handleSelectElement}
          onChangeItemSwatch={handleChangeItemSwatch}
          onResetItemSwatches={handleResetItemSwatches}
          onBatchSwatchByProduct={handleBatchSwatchByProduct}
          onUpdateItemTransform={handleUpdateItemTransform}
          onDuplicateItem={handleDuplicateItem}
          onDeleteItem={handleDeleteItem}
          onUpdateSpaceProps={handleUpdateSpaceProps}
          onUpdateSubFloor={handleUpdateSubFloor}
          onDeleteSubFloor={handleDeleteSubFloor}
          onUpdateWall={handleUpdateWall}
          onDeleteWall={handleDeleteWall}
          onOpenAddProduct={() => setIsAddProductOpen(true)}
        />
      </div>

      {/* Interactive Modals */}
      <AddProductModal
        key={authToken}
        isOpen={isAddProductOpen}
        activeSpaceName={activeSpace?.name || 'Space'}
        currency={authUser.currency}
        onAddProduct={handleAddProductToSpace}
        onClose={() => setIsAddProductOpen(false)}
      />

      <CreateProjectModal
        isOpen={isNewProjectOpen}
        onCreateProject={handleCreateProject}
        onClose={() => setIsNewProjectOpen(false)}
      />

      <EditProjectModal
        project={editingProject}
        onSaveProject={handleUpdateProject}
        onClose={() => setEditingProject(null)}
      />

      <CreateSpaceModal
        isOpen={addSpaceParentId !== undefined}
        parentSpace={modalParentSpace}
        floorMaterials={mockData.floorMaterials}
        onCreateSpace={handleCreateSpace}
        onClose={() => setAddSpaceParentId(undefined)}
      />

      <EditSpaceModal
        space={editingSpace}
        floorMaterials={mockData.floorMaterials}
        onSaveSpace={handleUpdateSpace}
        onClose={() => setEditingSpace(null)}
      />

      <FulfillmentModal
        isOpen={isFulfillmentOpen}
        project={selectedProject}
        user={authUser}
        fulfillment={fulfillmentSummary}
        onClose={() => setIsFulfillmentOpen(false)}
      />

      <StartupModal
        isOpen={showStartupModal}
        user={authUser}
        loadingDemo={loadingDemoPlanner}
        error={demoPlannerError}
        onNewProject={() => {
          setDemoPlannerError(null)
          setShowStartupModal(false)
        }}
        onLoadDemoPlanner={handleLoadDemoPlanner}
      />
    </div>
  )
}
