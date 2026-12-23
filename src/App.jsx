import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { removeWallSide } from './utils/plan2d'
import { getDefaultSwatchesForProduct } from './utils/materialUtils'
import { track } from './services/analytics'
import { loadPlannerFromBucket, savePlannerToBucket } from './services/plannerCloudService'
import AuthModal from './components/AuthModal'
import StartupModal from './components/StartupModal'
import TopBar from './components/TopBar'
import SpacesSidebar from './components/SpacesSidebar'
import SpaceCanvas3D from './components/SpaceCanvas3D'
import InspectorPanel from './components/InspectorPanel'
import CreateProjectModal from './components/CreateProjectModal'
import EditProjectModal from './components/EditProjectModal'
import CreateSpaceModal from './components/CreateSpaceModal'
import EditSpaceModal from './components/EditSpaceModal'
import FulfillmentModal from './components/FulfillmentModal'
import ModelLoadingBar from './components/ModelLoadingBar'
import ZoneOverview from './components/ZoneOverview'
import ShortcutsDialog from './components/ShortcutsDialog'
import { loadProductForPlanner } from './components/ProductLibrary'
import { useUndoHistory } from './hooks/useUndoHistory'
import { usePlannerDraft } from './hooks/usePlannerDraft'
import DraftModal from './components/DraftModal'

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
  // Dark mode was removed: forget a saved theme from older versions.
  useEffect(() => {
    window.localStorage.removeItem('tcv-theme')
  }, [])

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
        await tryAutoLoadCloudPlanner(token, () => cancelled)
        if (cancelled) return
        setDraftOffer(draft.start(userProfile?.id))
      } catch (err) {
        if (cancelled) return
        clearStoredAuthToken()
        setAuthToken('')
        setAuthUser(null)
        console.error(err)
        setAuthError('Your session has expired. Sign in again.')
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
      setDemoPlannerError(null)
      const loadedFromCloud = await tryAutoLoadCloudPlanner(token)
      if (!loadedFromCloud) {
        setShowStartupModal(true)
      }
      setDraftOffer(draft.start(userProfile?.id))
    } catch (err) {
      setAuthError(err.message || 'Invalid username or password.')
    } finally {
      setAuthLoading(false)
    }
  }

  const handleLogout = () => {
    draft.stop()
    setDraftOffer(null)
    setCloudSavedAt(null)
    clearStoredAuthToken()
    clearProductApiCache()
    setAuthToken('')
    setAuthUser(null)
    setAuthError(null)
    setProductsMap({})
    history.reset()
    setProjects([])
    setSelectedProjectId(null)
    setSelectedSpaceId(null)
    setSelectedItemId(null)
    setSelectedElement(null)
    setShowStartupModal(true)
    setDemoPlannerError(null)
    setIsFulfillmentOpen(false)
  }

  // Dynamic products catalog map hydrated directly from GoPro 3D Configurator API
  const [productsMap, setProductsMap] = useState({})

  // Start empty by default; user chooses "New Project" or "Demo Rio Planner" after login
  const [projects, setProjects] = useState([])
  const history = useUndoHistory(projects, setProjects)
  const draft = usePlannerDraft({
    projects,
    buildPayload: () => buildCurrentPlannerPayload(),
    onError: () => showPlannerStatus('error', "This browser can't keep a draft of your changes. Use Save planner before you leave."),
  })
  const [draftOffer, setDraftOffer] = useState(null) // unsaved work found at startup, until the user chooses
  const [cloudSavedAt, setCloudSavedAt] = useState(null)
  const [selectedProjectId, setSelectedProjectId] = useState(null)
  const [selectedSpaceId, setSelectedSpaceId] = useState(null)
  // Selected products, like 2d_floorplan: one id is a normal selection, more is a multi-selection (Shift+click,
  // Shift+drag box). selectedItemId is the single selection only, so single-product controls hide for a group.
  const [selectedItemIds, setSelectedItemIds] = useState([])
  const selectedItemId = selectedItemIds.length === 1 ? selectedItemIds[0] : null
  const setSelectedItemId = useCallback((id) => setSelectedItemIds(id ? [id] : []), [])
  const [selectedElement, setSelectedElement] = useState(null) // { type: 'subfloor' | 'wall', id: string } | null

  // Post-login startup confirmation popup ("New Project" vs "Demo Rio Planner")
  const [showStartupModal, setShowStartupModal] = useState(true)
  const [loadingDemoPlanner, setLoadingDemoPlanner] = useState(false)
  const [demoPlannerError, setDemoPlannerError] = useState(null)

  // Modal states & right-sidebar triggers
  const [openLibrarySignal, setOpenLibrarySignal] = useState(0)
  const [surfaceSignal, setSurfaceSignal] = useState({ tab: null, seq: 0 })
  const [drawSignal, setDrawSignal] = useState({ mode: null, seq: 0 })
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

    history.silent() // filling in product details is not an undo step
    draft.skipNext()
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

  const buildCurrentPlannerPayload = () =>
    buildPlannerFilePayload({
      projects,
      selectedProjectId,
      selectedSpaceId,
      productsMap,
      floorMaterials: mockData.floorMaterials,
    })

  const handleDownloadPlanner = () => {
    try {
      const payload = buildCurrentPlannerPayload()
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

      showPlannerStatus('success', `Downloaded ${filename}`)
    } catch (err) {
      console.error(err)
      showPlannerStatus('error', "The project couldn't be downloaded. Try again, or check that your browser allows downloads.")
    }
  }

  const handleSavePlanner = async () => {
    try {
      const payload = buildCurrentPlannerPayload()

      if (authToken) {
        const { fileName: cloudFile } = await savePlannerToBucket(authToken, payload)
        draft.clear(projects)
        showPlannerStatus('success', `Saved to cloud (${cloudFile})`)
        return
      }

      handleDownloadPlanner()
    } catch (err) {
      console.error('[planner-cloud] save failed:', err)
      showPlannerStatus('error', `Cloud save failed: ${err.message}`)
    }
  }

  // isUserWork: a file the user opened is not in the cloud yet, so it is kept as a draft.
  const applyLoadedPlannerPayload = (rawJson, sourceName, { tokenOverride = null, isUserWork = false } = {}) => {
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

    history.reset() // a loaded file starts a fresh undo history
    if (!isUserWork) draft.skipNext()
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

    if (tokenOverride || authToken) {
      hydrateSkusForProjects(parsed.projects)
    }
  }

  const tryAutoLoadCloudPlanner = async (token, isCancelled = () => false) => {
    try {
      const result = await loadPlannerFromBucket(token)
      if (isCancelled()) return false
      if (result.found && result.data) {
        applyLoadedPlannerPayload(result.data, result.fileName, { tokenOverride: token })
        setCloudSavedAt(result.data.savedAt || null)
        return true
      }
    } catch (err) {
      console.warn('[planner-cloud] auto-load skipped:', err?.message || err)
    }
    return false
  }

  const handleRestoreDraft = () => {
    try {
      applyLoadedPlannerPayload(draftOffer, 'your unsaved changes')
      setDraftOffer(null)
    } catch (err) {
      console.error(err)
      showPlannerStatus('error', "The unsaved changes couldn't be opened.")
    }
  }

  const handleDiscardDraft = () => {
    draft.clear()
    setDraftOffer(null)
  }

  const handleLoadPlannerFile = async (file) => {
    try {
      const text = await file.text()
      const rawJson = JSON.parse(text)
      applyLoadedPlannerPayload(rawJson, file.name, { isUserWork: true })
    } catch (err) {
      console.error(err)
      showPlannerStatus('error', "This file can't be opened. Choose a .json file saved with Save planner.")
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
      setDemoPlannerError("The demo project couldn't load. Start a new project instead, or try again.")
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

  // A zone (space with sub-spaces) selected in the sidebar shows its full floor plan instead of the 3D view.
  const overviewZone = useMemo(
    () => selectedProject?.spaces.find((s) => s.hasSubSpaces && s.id === selectedSpaceId) || null,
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
    setSelectedItemIds((ids) => ids.filter((i) => i !== instanceId))
  }

  // ---- Multi-selection (group) operations; each one is a single undo step ----
  const handleToggleSelectItem = (instanceId) => {
    setSelectedItemIds((ids) =>
      ids.includes(instanceId) ? ids.filter((i) => i !== instanceId) : [...ids, instanceId]
    )
    setSelectedElement(null)
  }

  const handleSelectItems = (ids) => {
    const unique = [...new Set(ids)]
    setSelectedItemIds(unique)
    if (unique.length) setSelectedElement(null)
  }

  // moves: [{ id, x, z }]
  const handleMoveItems = (moves) => {
    const byId = new Map(moves.map((m) => [m.id, m]))
    mutateActiveSpace((space) => ({
      ...space,
      items: space.items.map((item) => {
        const m = byId.get(item.instanceId)
        return m ? { ...item, x: m.x, z: m.z, y: getSurfaceElevationAt(m.x, m.z, space.subFloors) } : item
      }),
    }))
  }

  // Turns the products around the middle of their positions; each also turns itself, so the set keeps its shape.
  // Same sense as an item's own rotation (three.js Y rotation).
  const handleRotateItems = (ids, angle) => {
    mutateActiveSpace((space) => {
      const group = space.items.filter((i) => ids.includes(i.instanceId))
      if (!group.length) return space
      const xs = group.map((i) => i.x), zs = group.map((i) => i.z)
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2
      const cz = (Math.min(...zs) + Math.max(...zs)) / 2
      const c = Math.cos(angle), s = Math.sin(angle)
      const r3 = (v) => Number(v.toFixed(3))
      return {
        ...space,
        items: space.items.map((item) => {
          if (!ids.includes(item.instanceId)) return item
          const dx = item.x - cx, dz = item.z - cz
          const x = r3(cx + dx * c + dz * s)
          const z = r3(cz - dx * s + dz * c)
          const turned = (item.rotation || 0) + angle
          return {
            ...item,
            x,
            z,
            y: getSurfaceElevationAt(x, z, space.subFloors),
            rotation: Number(Math.atan2(Math.sin(turned), Math.cos(turned)).toFixed(4)),
          }
        }),
      }
    })
  }

  // Copies placed to the right of the group, then selected.
  const handleDuplicateItems = (ids) => {
    const group = (activeSpace?.items || []).filter((i) => ids.includes(i.instanceId))
    if (!group.length) return
    const xs = group.map((i) => i.x)
    const shift = Math.max(...xs) - Math.min(...xs) + 1.2
    const copies = group.map((src) => {
      const x = Number((src.x + shift).toFixed(2))
      return {
        ...src,
        swatches: src.swatches ? { ...src.swatches } : null,
        instanceId: uid('furn'),
        x,
        y: getSurfaceElevationAt(x, src.z, activeSpace.subFloors),
      }
    })
    mutateActiveSpace((space) => ({ ...space, items: [...space.items, ...copies] }))
    setSelectedItemIds(copies.map((c) => c.instanceId))
  }

  const handleDeleteItems = (ids) => {
    mutateActiveSpace((space) => ({
      ...space,
      items: space.items.filter((i) => !ids.includes(i.instanceId)),
    }))
    setSelectedItemIds([])
  }

  // at: { x, z } in the space's meters, e.g. where a product was dropped on the floor; otherwise the center.
  const handleAddProductToSpace = (product, quantity, at = null) => {
    if (!activeSpace || !product) return

    // Usage log: what was added, and what the project already held at the time.
    const inPlan = (selectedProject?.spaces || [])
      .flatMap((sp) => (sp.hasSubSpaces ? sp.subSpaces || [] : [sp]))
      .flatMap((leaf) => leaf.items || [])
      .map((it) => ({ sku: it.productId, cat: productsMap[it.productId]?.categorySlug ?? null }))
    track('product_placed', {
      sku: product.sku || product.id || null,
      cat: product.categorySlug ?? null,
      qty: quantity,
      inPlan,
    })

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
      const rawX = (at?.x || 0) + (col - (cols - 1) / 2) * stepX
      const rawZ = (at?.z || 0) + (row - (Math.ceil(quantity / cols) - 1) / 2) * stepZ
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

  // A catalog card dropped on the floor: fetch the full product, then place it at the drop point.
  const handleDropProduct = async (prod, at) => {
    try {
      const product = await loadProductForPlanner(prod, authUser?.currency)
      handleAddProductToSpace(product, 1, at)
    } catch (err) {
      console.error(err)
      showPlannerStatus('error', err.userFacing ? err.message : "This product couldn't be added. Check your connection and try again.")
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
    importedSpace,
  }) => {
    let firstSpace
    let selectedLeafId
    if (importedSpace) {
      firstSpace = importedSpace
      selectedLeafId = importedSpace.hasSubSpaces
        ? importedSpace.subSpaces?.[0]?.id || importedSpace.id
        : importedSpace.id
    } else {
      const firstSpaceId = uid('space')
      firstSpace = {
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
      }
      selectedLeafId = firstSpaceId
    }

    const newProj = {
      id: uid('proj'),
      name,
      client,
      location,
      status: 'In Design',
      spaces: [firstSpace],
    }
    setProjects((prev) => [...prev, newProj])
    setSelectedProjectId(newProj.id)
    setSelectedSpaceId(selectedLeafId)
    setSelectedItemId(null)
    setShowStartupModal(false)
    if (importedSpace) {
      showPlannerStatus(
        'success',
        importedSpace.hasSubSpaces
          ? `Created ${name} with ${importedSpace.subSpaces.length} spaces from the floor plan`
          : `Created ${name} with ${importedSpace.name} from the floor plan`
      )
    }
  }

  // Import Drawing: the zone of rooms built from a drawing joins the open project, or starts a new one.
  // An imported plan: a zone of sub-spaces, or one direct space (hasSubSpaces false).
  const handleImportDrawing = (space) => {
    const firstLeafId = space.hasSubSpaces ? space.subSpaces?.[0]?.id || null : space.id
    if (selectedProject) {
      setProjects((prev) =>
        prev.map((proj) =>
          proj.id === selectedProject.id ? { ...proj, spaces: [...proj.spaces, space] } : proj
        )
      )
    } else {
      const newProj = {
        id: uid('proj'),
        name: space.name,
        client: '',
        location: '',
        status: 'In Design',
        spaces: [space],
      }
      setProjects((prev) => [...prev, newProj])
      setSelectedProjectId(newProj.id)
    }
    setSelectedSpaceId(firstLeafId)
    setSelectedItemId(null)
    setShowStartupModal(false)
    showPlannerStatus(
      'success',
      space.hasSubSpaces
        ? `Added ${space.subSpaces.length} spaces from the floor plan`
        : `Added ${space.name} from the floor plan`
    )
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
      name: `Sub-floor ${existing.length + 1}`,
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

  // A door or window was dragged, maybe from one wall to another: both walls change in one step, and the wall it is
  // on now is the selected one.
  const handleMoveOpening = (walls, wallId) => {
    if (!activeSpace) return
    handleUpdateSpaceProps({ walls })
    handleSelectElement({ type: 'wall', id: wallId })
  }

  const handleDeleteWall = (wallId) => {
    if (!activeSpace || !wallId) return
    const next = (activeSpace.walls || []).filter((w) => w.id !== wallId)
    handleUpdateSpaceProps({ walls: next })
    if (selectedElement?.type === 'wall' && selectedElement.id === wallId) {
      setSelectedElement(null)
    }
  }

  // Deletes one side of a wall. A middle side leaves two walls: the first keeps the id and name.
  const handleDeleteWallSide = (wallId, seg) => {
    const walls = activeSpace?.walls || []
    const wall = walls.find((w) => w.id === wallId)
    if (!wall) return
    const parts = removeWallSide(wall, seg)
    if (!parts.length) { handleDeleteWall(wallId); return }
    const next = parts.map((part, i) => ({
      ...wall,
      ...part,
      ...(i > 0 && { id: uid('wall'), name: `Wall ${walls.length + i}` }),
    }))
    handleUpdateSpaceProps({ walls: walls.flatMap((w) => (w.id === wallId ? next : [w])) })
  }

  useEffect(() => {
    setSelectedElement(null)
  }, [selectedSpaceId])

  // A dialog is open: product, project, space and fulfillment dialogs, and the startup screen.
  // Hotkeys are off then, so a key never changes the plan hidden behind a dialog.
  const anyDialogOpen = Boolean(
    draftOffer ||
      showStartupModal ||
      isNewProjectOpen ||
      editingProject ||
      editingSpace ||
      addSpaceParentId !== undefined ||
      isFulfillmentOpen
  )
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false)

  // Keyboard shortcuts, adapted from 2d_floorplan (full list: ? key or the shortcuts button).
  // Tool keys (M, W, Z, G, Shift+Z, Enter) live in SpaceCanvas3D; these act on the plan and the selection.
  const hotkeyRef = useRef(null)
  hotkeyRef.current = (e) => {
    const target = e.target
    const tag = target?.tagName?.toUpperCase()
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return
    const mod = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()

    if (e.key === '?' || (e.shiftKey && e.key === '/')) {
      e.preventDefault()
      setIsShortcutsOpen((v) => !v)
      return
    }
    if (e.key === 'Escape' && isShortcutsOpen) {
      setIsShortcutsOpen(false)
      return
    }
    if (anyDialogOpen || isShortcutsOpen) return

    // Undo / redo
    if (mod && key === 'z') {
      e.preventDefault()
      const done = e.shiftKey ? history.redo() : history.undo()
      if (done) showPlannerStatus('success', e.shiftKey ? 'Redone' : 'Undone')
      return
    }
    if (mod && key === 'y') {
      e.preventDefault()
      if (history.redo()) showPlannerStatus('success', 'Redone')
      return
    }

    const item = selectedItemId ? activeSpace?.items?.find((i) => i.instanceId === selectedItemId) : null
    const groupIds = selectedItemIds.length > 1
      ? selectedItemIds.filter((id) => activeSpace?.items?.some((i) => i.instanceId === id))
      : []
    const group = groupIds.length > 1 ? groupIds : null

    // Duplicate
    if (mod && key === 'd') {
      if (group) {
        e.preventDefault()
        handleDuplicateItems(group)
        return
      }
      if (!item) return
      e.preventDefault()
      handleDuplicateItem(item.instanceId)
      return
    }
    if (mod || e.altKey) return

    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        if (group) {
          e.preventDefault()
          handleDeleteItems(group)
        } else if (item) {
          e.preventDefault()
          handleDeleteItem(item.instanceId)
        } else if (selectedElement?.type === 'subfloor') {
          e.preventDefault()
          handleDeleteSubFloor(selectedElement.id)
        } else if (selectedElement?.type === 'wall') {
          e.preventDefault()
          handleDeleteWall(selectedElement.id)
        }
        return
      case 'Escape':
        if (group || item || selectedElement) {
          handleSelectItem(null)
          handleSelectElement(null)
        }
        return
      case 'r':
      case 'R':
      case ',':
      case '<':
      case '.':
      case '>': {
        if (!item && !group) return
        e.preventDefault()
        // R turns 90° clockwise seen from above, < and > turn 45°, like 2d_floorplan.
        const step = key === 'r' ? -Math.PI / 2 : e.key === ',' || e.key === '<' ? Math.PI / 4 : -Math.PI / 4
        if (group) {
          handleRotateItems(group, step)
          return
        }
        const turned = (item.rotation || 0) + step
        const norm = Math.atan2(Math.sin(turned), Math.cos(turned))
        handleUpdateItemTransform(item.instanceId, { rotation: Number(norm.toFixed(4)) })
        return
      }
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!activeSpace) return
        // 5 cm per press, 50 cm with Shift; kept inside the space.
        const step = e.shiftKey ? 0.5 : 0.05
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dz = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        const hw = activeSpace.width / 2, hd = activeSpace.depth / 2
        if (group) {
          e.preventDefault()
          // The group moves together and stops where its first product would leave the space.
          const members = activeSpace.items.filter((i) => group.includes(i.instanceId))
          const xs = members.map((i) => i.x), zs = members.map((i) => i.z)
          const mx = Math.max(-hw - Math.min(...xs), Math.min(hw - Math.max(...xs), dx))
          const mz = Math.max(-hd - Math.min(...zs), Math.min(hd - Math.max(...zs), dz))
          if (Math.abs(mx) < 1e-4 && Math.abs(mz) < 1e-4) return
          handleMoveItems(members.map((i) => ({
            id: i.instanceId,
            x: Number((i.x + mx).toFixed(2)),
            z: Number((i.z + mz).toFixed(2)),
          })))
          return
        }
        if (!item) {
          const el = selectedElement?.type === 'subfloor'
            ? (activeSpace.subFloors || []).find((sf) => sf.id === selectedElement.id)
            : selectedElement?.type === 'wall'
              ? (activeSpace.walls || []).find((w) => w.id === selectedElement.id)
              : null
          const pts = el?.points || []
          if (!pts.length) return
          e.preventDefault()
          // The whole shape moves; it stops where its first edge would leave the space.
          const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1])
          const mx = Math.max(-hw - Math.min(...xs), Math.min(hw - Math.max(...xs), dx))
          const mz = Math.max(-hd - Math.min(...zs), Math.min(hd - Math.max(...zs), dz))
          if (Math.abs(mx) < 1e-4 && Math.abs(mz) < 1e-4) return
          const r = (v) => Number(v.toFixed(3))
          const points = pts.map(([px, pz]) => [r(px + mx), r(pz + mz)])
          if (selectedElement.type === 'subfloor') handleUpdateSubFloor(el.id, { points })
          else handleUpdateWall(el.id, { points })
          return
        }
        e.preventDefault()
        const x = Number(Math.min(hw, Math.max(-hw, (item.x || 0) + dx)).toFixed(2))
        const z = Number(Math.min(hd, Math.max(-hd, (item.z || 0) + dz)).toFixed(2))
        handleMoveItem(item.instanceId, x, z)
        return
      }
      case 'a':
      case 'A':
        if (activeSpace && !e.shiftKey) {
          e.preventDefault()
          setOpenLibrarySignal((n) => n + 1)
        }
        return
      default:
    }
  }

  useEffect(() => {
    const onKey = (e) => hotkeyRef.current?.(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const modalParentSpace =
    typeof addSpaceParentId === 'string'
      ? selectedProject?.spaces.find((s) => s.id === addSpaceParentId) || null
      : null

  if (authChecking) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-slate-50 text-slate-600">
        <Loader2 className="h-8 w-8 animate-spin text-amber-500" />
        <p className="mt-3 text-xs font-medium">
          Checking your sign-in…
        </p>
      </div>
    )
  }

  if (!authUser) {
    return (
      <AuthModal
        loading={authLoading}
        error={authError}
        onLogin={handleLogin}
      />
    )
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-50 text-slate-900 transition-colors duration-200">
      <TopBar
        user={authUser}
        onOpenFulfillment={() => setIsFulfillmentOpen(true)}
        fulfillmentSummary={fulfillmentSummary}
        onSavePlanner={handleSavePlanner}
        onDownloadPlanner={handleDownloadPlanner}
        onLoadPlannerFile={handleLoadPlannerFile}
        plannerFileStatus={plannerFileStatus}
        onLogout={handleLogout}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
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

        {overviewZone ? (
          <ZoneOverview
            zone={overviewZone}
            projectName={selectedProject?.name}
            productsMap={productsMap}
            onSelectSpace={handleSelectSpace}
            hotkeysEnabled={!anyDialogOpen && !isShortcutsOpen}
          />
        ) : (
        <SpaceCanvas3D
          project={selectedProject}
          parentSpace={parentSpace}
          activeSpace={activeSpace}
          productsMap={productsMap}
          floorMaterials={mockData.floorMaterials}
          currency={authUser.currency}
          selectedItemId={selectedItemId}
          selectedItemIds={selectedItemIds}
          selectedElement={selectedElement}
          onSelectItem={handleSelectItem}
          onToggleSelectItem={handleToggleSelectItem}
          onSelectItems={handleSelectItems}
          onMoveItems={handleMoveItems}
          onRotateItems={handleRotateItems}
          onDuplicateItems={handleDuplicateItems}
          onDeleteItems={handleDeleteItems}
          onSelectElement={handleSelectElement}
          onMoveItem={handleMoveItem}
          onRotateItem={handleUpdateItemTransform}
          onDuplicateItem={handleDuplicateItem}
          onDeleteItem={handleDeleteItem}
          onAddSubFloor={handleAddSubFloor}
          onUpdateSubFloor={handleUpdateSubFloor}
          onDeleteSubFloor={handleDeleteSubFloor}
          onAddWall={handleAddWall}
          onUpdateWall={handleUpdateWall}
          onMoveOpening={handleMoveOpening}
          onDeleteWall={handleDeleteWall}
          onDeleteWallSide={handleDeleteWallSide}
          onOpenAddProduct={() => setOpenLibrarySignal((n) => n + 1)}
          onOpenSurfaceTab={(tab) => setSurfaceSignal((s) => ({ tab, seq: s.seq + 1 }))}
          drawSignal={drawSignal}
          onDropProduct={handleDropProduct}
          onChangeItemSwatch={handleChangeItemSwatch}
          onResetItemSwatches={handleResetItemSwatches}
          onBatchSwatchByProduct={handleBatchSwatchByProduct}
          hotkeysEnabled={!anyDialogOpen && !isShortcutsOpen}
        />
        )}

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
          onUpdateSpaceProps={handleUpdateSpaceProps}
          onUpdateSubFloor={handleUpdateSubFloor}
          onDeleteSubFloor={handleDeleteSubFloor}
          onUpdateWall={handleUpdateWall}
          onDeleteWall={handleDeleteWall}
          onOpenEditSpace={setEditingSpace}
          openLibrarySignal={openLibrarySignal}
          surfaceSignal={surfaceSignal}
          onStartDraw={(mode) => setDrawSignal((s) => ({ mode, seq: s.seq + 1 }))}
          onAddProduct={handleAddProductToSpace}
        />
      </div>

      {/* Interactive Modals */}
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
        onImportDrawing={handleImportDrawing}
        onClose={() => setAddSpaceParentId(undefined)}
      />

      <EditSpaceModal
        space={editingSpace}
        floorMaterials={mockData.floorMaterials}
        onSaveSpace={handleUpdateSpace}
        onClose={() => setEditingSpace(null)}
      />

      <ModelLoadingBar />

      <ShortcutsDialog isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />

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
          setIsNewProjectOpen(true)
        }}
        onLoadDemoPlanner={handleLoadDemoPlanner}
      />

      <DraftModal
        draft={draftOffer}
        cloudSavedAt={cloudSavedAt}
        onRestore={handleRestoreDraft}
        onDiscard={handleDiscardDraft}
      />
    </div>
  )
}
