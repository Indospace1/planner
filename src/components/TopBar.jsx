import React, { useEffect, useRef, useState } from 'react'
import {
  Keyboard,
  AlertCircle,
  Building2,
  Check,
  ChevronDown,
  ClipboardList,
  Coins,
  Compass,
  Download,
  FolderOpen,
  LogOut,
  Mail,
  MapPin,
  Moon,
  Save,
  Sun,
} from 'lucide-react'

function UserAvatar({ user, sizeClass = 'h-7 w-7 text-xs rounded-lg' }) {
  const [imgError, setImgError] = useState(false)

  useEffect(() => {
    setImgError(false)
  }, [user?.userImage])

  if (user?.userImage && !imgError) {
    return (
      <img
        src={user.userImage}
        alt={user.fullname || user.name}
        onError={() => setImgError(true)}
        className={`${sizeClass} shrink-0 object-cover border border-amber-400/40 dark:border-slate-600/70 shadow-xs bg-slate-100 dark:bg-slate-800`}
      />
    )
  }

  return (
    <div
      className={`flex ${sizeClass} shrink-0 items-center justify-center bg-amber-500 dark:bg-slate-700 font-bold text-white dark:text-amber-300 border border-amber-400/40 dark:border-slate-600/70 shadow-xs`}
    >
      {user?.avatarInitials || 'U'}
    </div>
  )
}

export default function TopBar({
  user,
  theme,
  onChangeTheme,
  onOpenFulfillment,
  fulfillmentSummary,
  onSavePlanner,
  onDownloadPlanner,
  onLoadPlannerFile,
  plannerFileStatus,
  onLogout,
  onOpenShortcuts,
}) {
  const [accountOpen, setAccountOpen] = useState(false)
  const accountRef = useRef(null)
  const fileInputRef = useRef(null)

  const handleFileChange = (e) => {
    const file = e.target.files?.[0]
    if (file && onLoadPlannerFile) {
      onLoadPlannerFile(file)
    }
    e.target.value = ''
  }

  useEffect(() => {
    const handleOutside = (e) => {
      if (accountRef.current && !accountRef.current.contains(e.target)) {
        setAccountOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  const displayName = user?.fullname || user?.name || 'User'
  const companyName = user?.company || user?.role || ''
  const currencyLabel = user?.currency
    ? `${user.currency.cur_code} (${user.currency.cur_symbol})`
    : null

  return (
    <header className="relative z-30 flex h-14 items-center justify-between border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-slate-950/95 px-4 backdrop-blur-md transition-colors">
      {/* Left: Brand */}
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 shadow-md shadow-amber-500/20">
          <Compass className="h-5 w-5 stroke-[2.2]" />
        </div>
        <div className="leading-tight">
          <div className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white">
            TRICOV
          </div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400/90">
            Space Planner Studio
          </div>
        </div>
      </div>

      {/* Right: Save/Load Planner File + Project Fulfillment Wishlist + Logged-in User Account Dropdown */}
      <div className="flex items-center gap-2.5">
        {plannerFileStatus && (
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
              plannerFileStatus.type === 'error'
                ? 'border-rose-200 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300'
                : 'border-emerald-200 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {plannerFileStatus.type === 'error' ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Check className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="max-w-[200px] truncate">
              {plannerFileStatus.message}
            </span>
          </span>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Open a saved project file"
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 hover:border-amber-400/70 dark:hover:border-amber-500/50 hover:text-amber-700 dark:hover:text-amber-300 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer shadow-2xs"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            <span className="hidden lg:inline">Load planner</span>
          </button>

          <button
            type="button"
            onClick={onSavePlanner}
            title="Save this project to cloud"
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 hover:border-amber-400/70 dark:hover:border-amber-500/50 hover:text-amber-700 dark:hover:text-amber-300 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer shadow-2xs"
          >
            <Save className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            <span className="hidden lg:inline">Save planner</span>
          </button>

          {onDownloadPlanner && (
            <button
              type="button"
              onClick={onDownloadPlanner}
              title="Download project JSON file"
              aria-label="Download project JSON file"
              className="flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 hover:border-amber-400/70 dark:hover:border-amber-500/50 hover:text-amber-700 dark:hover:text-amber-300 px-2.5 py-2 text-slate-600 dark:text-slate-300 transition cursor-pointer shadow-2xs"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenShortcuts}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            className="flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 hover:border-amber-400/70 dark:hover:border-amber-500/50 hover:text-amber-700 dark:hover:text-amber-300 px-2.5 py-2 text-slate-600 dark:text-slate-300 transition cursor-pointer shadow-2xs"
          >
            <Keyboard className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="h-6 w-px bg-slate-200 dark:bg-slate-800" />

        <button
          onClick={onOpenFulfillment}
          className="flex items-center gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-500/35 bg-emerald-50 dark:bg-emerald-500/10 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 transition cursor-pointer shadow-xs"
        >
          <ClipboardList className="h-4 w-4" />
          <span>Fulfillment wishlist</span>
          <span className="rounded-md bg-emerald-600/15 dark:bg-emerald-500/25 px-1.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
            {fulfillmentSummary.totalUnits.toLocaleString()} pcs
          </span>
        </button>

        <div className="h-6 w-px bg-slate-200 dark:bg-slate-800" />

        {/* Logged-in Consultant Account Dropdown */}
        <div className="relative" ref={accountRef}>
          <button
            onClick={() => setAccountOpen((o) => !o)}
            className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-slate-900/70 hover:border-amber-400/60 dark:hover:border-amber-500/40 px-3 py-1.5 transition cursor-pointer"
          >
            <UserAvatar user={user} sizeClass="h-7 w-7 text-xs rounded-lg" />
            <div className="hidden md:block text-left leading-tight max-w-[180px]">
              <div className="flex items-center gap-1 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                <span className="truncate">{displayName}</span>
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {companyName}
              </div>
            </div>
            <ChevronDown
              className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                accountOpen ? 'rotate-180 text-amber-500' : ''
              }`}
            />
          </button>

          {accountOpen && (
            <div className="absolute right-0 mt-2 w-70 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xl dark:shadow-2xl">
              {/* Account Profile Info */}
              <div className="border-b border-slate-100 dark:border-slate-800 p-4">
                <div className="flex items-center gap-3">
                  <UserAvatar
                    user={user}
                    sizeClass="h-11 w-11 text-sm rounded-xl"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">
                      {displayName}
                    </div>
                    {user?.username && (
                      <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate">
                        @{user.username}
                      </div>
                    )}
                    {(user?.businessType || user?.customerGroup) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {user.businessType && (
                          <span className="rounded bg-amber-100 dark:bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                            {user.businessType}
                          </span>
                        )}
                        {user.customerGroup && (
                          <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                            {user.customerGroup}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 space-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {user?.company && (
                    <div className="flex items-center gap-1.5 truncate font-medium text-slate-700 dark:text-slate-200">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      <span className="truncate">{user.company}</span>
                    </div>
                  )}
                  {user?.email && (
                    <div className="flex items-center gap-1.5 truncate">
                      <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{user.email}</span>
                    </div>
                  )}
                  {user?.location && user.location !== '—' && (
                    <div className="flex items-center gap-1.5 truncate">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{user.location}</span>
                    </div>
                  )}
                  {currencyLabel && (
                    <div className="flex items-center gap-1.5 truncate">
                      <Coins className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      <span className="truncate">Pricing currency: {currencyLabel}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Theme Switcher */}
              <div className="p-3.5 bg-slate-50/70 dark:bg-slate-950/50 space-y-3">
                <div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
                    Appearance theme
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 p-1">
                    <button
                      onClick={() => onChangeTheme('light')}
                      className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
                        theme === 'light'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <Sun className="h-3.5 w-3.5 text-amber-500" />
                      Light
                    </button>
                    <button
                      onClick={() => onChangeTheme('dark')}
                      className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
                        theme === 'dark'
                          ? 'bg-slate-900 text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <Moon className="h-3.5 w-3.5 text-indigo-400" />
                      Dark
                    </button>
                  </div>
                </div>

                {onLogout && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen(false)
                      onLogout()
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/80 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 transition cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
