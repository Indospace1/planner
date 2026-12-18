import React, { useEffect, useRef, useState } from 'react'
import {
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
  LayoutGrid,
  MapPin,
  PanelLeft,
  Pencil,
  Plus,
  Ruler,
} from 'lucide-react'

export default function SpacesSidebar({
  user,
  projects,
  project,
  selectedSpaceId,
  isOpen = true,
  onToggleOpen,
  onSelectProject,
  onOpenNewProject,
  onOpenEditProject,
  onSelectSpace,
  onOpenAddSpace,
  onOpenEditSpace,
}) {
  const [collapsed, setCollapsed] = useState({})
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef(null)

  useEffect(() => {
    const handleOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  const toggleGroup = (id) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const handleRoleButtonKeyDown = (e, action) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      action()
    }
  }

  if (!isOpen) {
    const flatSpaces = project
      ? (project.spaces || []).flatMap((sp) =>
          sp.hasSubSpaces ? sp.subSpaces || [] : [sp]
        )
      : []

    return (
      <aside className="flex w-14 shrink-0 flex-col items-center border-r border-slate-200 bg-slate-50/80 py-3 gap-2 transition-[width,background-color] duration-200 ease-out">
        {/* Open Sidebar Toggle (Gemini-style top rail button) */}
        <button
          type="button"
          onClick={onToggleOpen}
          title="Open sidebar"
          aria-label="Open sidebar"
          aria-expanded={false}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-200/75 text-slate-700 hover:bg-amber-100 hover:text-amber-700 transition cursor-pointer"
        >
          <PanelLeft className="h-[18px] w-[18px]" />
        </button>

        {/* New Project */}
        <button
          type="button"
          onClick={onOpenNewProject}
          title="New project"
          aria-label="New project"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 transition cursor-pointer"
        >
          <FolderPlus className="h-[18px] w-[18px]" />
        </button>

        {/* Active Project Indicator -> expands sidebar */}
        {project && (
          <button
            type="button"
            onClick={onToggleOpen}
            title={`Project: ${project.name}`}
            aria-label={`Project: ${project.name}`}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-amber-100/90 text-amber-700 border border-amber-300/70 hover:bg-amber-200/80 transition cursor-pointer"
          >
            <Building2 className="h-[17px] w-[17px]" />
          </button>
        )}

        {/* Add Space */}
        {project && (
          <button
            type="button"
            onClick={() => onOpenAddSpace(null)}
            title="Add space"
            aria-label="Add space"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-200/70 hover:text-amber-700 transition cursor-pointer"
          >
            <Plus className="h-[18px] w-[18px]" />
          </button>
        )}

        {/* Quick Space Icons */}
        {flatSpaces.length > 0 && (
          <>
            <div className="my-1 h-px w-6 bg-slate-200" />
            <div className="flex flex-1 min-h-0 flex-col items-center gap-1.5 overflow-y-auto px-1">
              {flatSpaces.map((sp) => {
                const isSelected = selectedSpaceId === sp.id
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => onSelectSpace(sp.id)}
                    title={sp.name}
                    aria-label={sp.name}
                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900'
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </button>
                )
              })}
            </div>
          </>
        )}
      </aside>
    )
  }

  if (!project) {
    return (
      <aside className="flex w-70 shrink-0 flex-col border-r border-slate-200 bg-white transition-[width,background-color] duration-200 ease-out">
        <div className="border-b border-slate-200 p-3.5 bg-slate-50/90">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                Your projects
              </span>
              <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                0
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={onOpenNewProject}
                className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-amber-500/60 hover:text-amber-700 transition cursor-pointer shadow-2xs"
              >
                <FolderPlus className="h-3 w-3" />
                New
              </button>
              {onToggleOpen && (
                <button
                  type="button"
                  onClick={onToggleOpen}
                  title="Close sidebar"
                  aria-label="Close sidebar"
                  aria-expanded={true}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition cursor-pointer"
                >
                  <PanelLeft className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 border border-amber-200/80">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="mt-3 text-xs font-bold text-slate-800">
            No projects yet
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            Create a new project, or open a saved project file from the top
            bar.
          </p>
          <button
            onClick={onOpenNewProject}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 transition cursor-pointer shadow-xs"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Create New Project
          </button>
        </div>
      </aside>
    )
  }

  return (
    <aside className="flex w-70 shrink-0 flex-col border-r border-slate-200 bg-white transition-[width,background-color] duration-200 ease-out">
      {/* Localized Project Switcher & New Project */}
      <div className="relative z-20 border-b border-slate-200 p-3.5 space-y-2.5 bg-slate-50/90">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Your projects
            </span>
            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-300/70">
              {projects.length}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={onOpenNewProject}
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-amber-500/60 hover:text-amber-700 transition cursor-pointer shadow-2xs"
            >
              <FolderPlus className="h-3 w-3" />
              New
            </button>
            {onToggleOpen && (
              <button
                type="button"
                onClick={onToggleOpen}
                title="Close sidebar"
                aria-label="Close sidebar"
                aria-expanded={true}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 transition cursor-pointer"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <div className="relative" ref={dropdownRef}>
          <div
            role="button"
            tabIndex={0}
            onClick={() => setDropdownOpen((o) => !o)}
            onKeyDown={(e) =>
              handleRoleButtonKeyDown(e, () => setDropdownOpen((o) => !o))
            }
            aria-expanded={dropdownOpen}
            aria-haspopup="listbox"
            className={`group/proj flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
              dropdownOpen
                ? 'border-amber-500 bg-amber-50/90 ring-2 ring-amber-400/40 shadow-md'
                : 'border-amber-300/90 bg-amber-50/60 hover:border-amber-400 shadow-sm'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-white shadow-xs">
                <Building2 className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 min-w-0">
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {project.name}
                  </span>
                  {onOpenEditProject && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setDropdownOpen(false)
                        onOpenEditProject(project)
                      }}
                      title="Edit project details"
                      aria-label={`Edit ${project.name}`}
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 opacity-0 group-hover/proj:opacity-100 focus:opacity-100 hover:bg-amber-200/70 hover:text-amber-700 transition cursor-pointer"
                    >
                      <Pencil className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
                <div className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500 truncate">
                  <MapPin className="h-2.5 w-2.5 shrink-0 text-amber-600/80" />
                  <span className="truncate">
                    {project.location || project.client || 'Switch project'}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1 rounded-lg bg-amber-100/90 border border-amber-300/70 px-1.5 py-1 text-amber-800 group-hover/proj:bg-amber-200/80 transition">
              <span className="text-[10px] font-bold">
                Switch
              </span>
              <ChevronsUpDown className="h-3 w-3" />
            </div>
          </div>

          {dropdownOpen && (
            <div className="absolute left-0 right-0 mt-1.5 overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-xl">
              <div className="border-b border-slate-100 bg-slate-50/80 px-3 py-2 flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-500">
                  Select project ({projects.length})
                </span>
                <span className="text-[10px] text-slate-400 truncate max-w-[110px]">
                  {user.name}
                </span>
              </div>

              <div className="max-h-64 overflow-y-auto p-1.5 space-y-1">
                {projects.map((proj) => {
                  const isActive = proj.id === project.id
                  const spaceTotal = proj.spaces.reduce(
                    (acc, s) => acc + (s.hasSubSpaces ? s.subSpaces.length : 1),
                    0
                  )
                  return (
                    <button
                      key={proj.id}
                      onClick={() => {
                        onSelectProject(proj.id)
                        setDropdownOpen(false)
                      }}
                      className={`w-full rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                        isActive
                          ? 'bg-amber-50 border border-amber-300'
                          : 'border border-transparent hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isActive && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-amber-600 stroke-[2.5]" />
                          )}
                          <span
                            className={`text-xs font-semibold truncate ${
                              isActive
                                ? 'text-amber-900'
                                : 'text-slate-800'
                            }`}
                          >
                            {proj.name}
                          </span>
                        </div>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 shrink-0">
                          {spaceTotal} {spaceTotal === 1 ? 'area' : 'areas'}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500">
                        <MapPin className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                        <span className="truncate">{proj.location || proj.client}</span>
                      </div>
                    </button>
                  )
                })}
              </div>

              <div className="border-t border-slate-100 p-1.5 bg-slate-50">
                <button
                  onClick={() => {
                    setDropdownOpen(false)
                    onOpenNewProject()
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300/70 px-3 py-1.5 text-xs font-semibold text-amber-700 transition cursor-pointer"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  Create New Project
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Spaces Section Header */}
      <div className="flex items-center justify-between px-3.5 pt-3 pb-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Project spaces
        </span>
        <button
          onClick={() => onOpenAddSpace(null)}
          className="flex items-center gap-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300/80 px-2.5 py-1 text-[11px] font-semibold text-amber-700 transition cursor-pointer"
        >
          <Plus className="h-3 w-3" />
          Space
        </button>
      </div>

      {/* Spaces & Sub-Spaces Tree */}
      <div className="flex-1 overflow-y-auto px-3 pb-3 pt-1.5 space-y-2.5">
        {project.spaces.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 p-5 text-center">
            <p className="text-xs text-slate-500">
              No spaces in this project yet.
            </p>
            <button
              onClick={() => onOpenAddSpace(null)}
              className="mt-3 inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add first space
            </button>
          </div>
        )}

        {project.spaces.map((space) => {
          if (space.hasSubSpaces) {
            const isCollapsed = collapsed[space.id]
            const zoneActive = selectedSpaceId === space.id
            // Clicking the zone name shows all its rooms as one floor plan (and opens the list);
            // the chevron only opens or closes the list.
            const openZone = () => {
              onSelectSpace(space.id)
              setCollapsed((prev) => ({ ...prev, [space.id]: false }))
            }
            return (
              <div
                key={space.id}
                className={`rounded-xl border overflow-hidden ${
                  zoneActive
                    ? 'border-amber-400 bg-slate-50/70'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div
                  className={`group/grp flex items-center justify-between gap-1 px-2 py-2.5 ${
                    zoneActive
                      ? 'bg-amber-50'
                      : 'bg-slate-100/80'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(space.id)}
                    aria-expanded={!isCollapsed}
                    aria-label={`${isCollapsed ? 'Show' : 'Hide'} spaces in ${space.name}`}
                    className="rounded p-0.5 shrink-0 hover:bg-slate-200/70 transition cursor-pointer"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-amber-600" />
                    )}
                  </button>
                  <div
                    role="button"
                    tabIndex={0}
                    aria-current={zoneActive ? 'true' : undefined}
                    title={`Show ${space.name} as one floor plan`}
                    onClick={openZone}
                    onKeyDown={(e) => handleRoleButtonKeyDown(e, openZone)}
                    className="flex flex-1 items-center gap-1.5 text-left min-w-0 cursor-pointer"
                  >
                    {isCollapsed ? (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    )}
                    <span className="text-xs font-semibold text-slate-800 truncate">
                      {space.name}
                    </span>
                    {onOpenEditSpace && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenEditSpace(space)
                        }}
                        title={`Edit ${space.name}`}
                        aria-label={`Edit ${space.name}`}
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 opacity-0 group-hover/grp:opacity-100 focus:opacity-100 hover:bg-slate-200 hover:text-amber-600 transition cursor-pointer"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                  <button
                    onClick={() => onOpenAddSpace(space.id)}
                    title={`Add sub-space to ${space.name}`}
                    className="rounded-md p-1 text-slate-500 hover:bg-slate-200/70 hover:text-amber-600 transition cursor-pointer shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {!isCollapsed && (
                  <div className="p-1.5 space-y-1">
                    {space.subSpaces.length === 0 && (
                      <div className="px-3 py-2 text-[11px] text-slate-400 italic">
                        No sub-spaces yet. Add one with +.
                      </div>
                    )}
                    {space.subSpaces.map((sub) => {
                      const active = selectedSpaceId === sub.id
                      return (
                        <div
                          key={sub.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => onSelectSpace(sub.id)}
                          onKeyDown={(e) =>
                            handleRoleButtonKeyDown(e, () =>
                              onSelectSpace(sub.id)
                            )
                          }
                          className={`group/space w-full rounded-lg px-2.5 py-2 text-left transition cursor-pointer ${
                            active
                              ? 'bg-amber-50 border border-amber-400/70 shadow-2xs'
                              : 'border border-transparent hover:bg-slate-200/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <LayoutGrid
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  active
                                    ? 'text-amber-600'
                                    : 'text-slate-400'
                                }`}
                              />
                              <span
                                className={`text-xs font-medium truncate ${
                                  active
                                    ? 'text-amber-900 font-semibold'
                                    : 'text-slate-700'
                                }`}
                              >
                                {sub.name}
                              </span>
                              {onOpenEditSpace && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    onOpenEditSpace(sub)
                                  }}
                                  title={`Edit ${sub.name}`}
                                  aria-label={`Edit ${sub.name}`}
                                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 opacity-0 group-hover/space:opacity-100 focus:opacity-100 hover:bg-amber-200/70 hover:text-amber-700 transition cursor-pointer"
                                >
                                  <Pencil className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </div>
                            {sub.multiplier > 1 && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 shrink-0">
                                ×{sub.multiplier}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                            <span className="flex items-center gap-1">
                              <Ruler className="h-2.5 w-2.5" />
                              {sub.width}×{sub.depth}m
                            </span>
                            <span>{sub.items?.length || 0} items</span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          }

          // Direct Floor Space (No Sub-Spaces)
          const active = selectedSpaceId === space.id
          return (
            <div
              key={space.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelectSpace(space.id)}
              onKeyDown={(e) =>
                handleRoleButtonKeyDown(e, () => onSelectSpace(space.id))
              }
              className={`group/space w-full rounded-xl p-3 text-left transition cursor-pointer ${
                active
                  ? 'bg-amber-50 border border-amber-400/70 shadow-2xs'
                  : 'border border-slate-200 bg-slate-50/70 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Layers
                    className={`h-4 w-4 shrink-0 ${
                      active
                        ? 'text-amber-600'
                        : 'text-slate-400'
                    }`}
                  />
                  <span
                    className={`text-xs font-semibold truncate ${
                      active
                        ? 'text-amber-900'
                        : 'text-slate-800'
                    }`}
                  >
                    {space.name}
                  </span>
                  {onOpenEditSpace && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpenEditSpace(space)
                      }}
                      title={`Edit ${space.name}`}
                      aria-label={`Edit ${space.name}`}
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 opacity-0 group-hover/space:opacity-100 focus:opacity-100 hover:bg-amber-200/70 hover:text-amber-700 transition cursor-pointer"
                    >
                      <Pencil className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
                {space.multiplier > 1 && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 shrink-0">
                    ×{space.multiplier}
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                <span className="flex items-center gap-1">
                  <Ruler className="h-3 w-3" />
                  {space.width}×{space.depth}m ({(space.width * space.depth).toLocaleString()} m²)
                </span>
                <span>{space.items?.length || 0} items</span>
              </div>
            </div>
          )
        })}
      </div>

      {/* Footer Hint */}
      <div className="border-t border-slate-200 p-3 bg-slate-50/80 text-[11px] text-slate-500">
        Select a space to open it in 3D.
      </div>
    </aside>
  )
}
