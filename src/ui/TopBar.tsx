import { useEffect, useMemo, useRef, useState } from 'react'
import { useCityStore } from '../store/useCityStore'
import { CITY } from '../data/city'
import { Icon } from './Icon'
import { focusDistrict, focusOverview, handleSearchSelect } from './focus'
import type { SearchItem } from '../data/types'

// ---------------------------------------------------------------------------
// MainNavigation — fixed translucent top bar: identity, search, phase,
// districts dropdown, home, registry and settings.
// ---------------------------------------------------------------------------

const KIND_ICON: Record<SearchItem['kind'], Parameters<typeof Icon>[0]['name']> = {
  district: 'district',
  building: 'grid',
  street: 'road',
  landmark: 'spark',
  park: 'home',
}

function search(query: string): SearchItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const scored: { item: SearchItem; score: number }[] = []
  for (const item of CITY.searchIndex) {
    const label = item.label.toLowerCase()
    let score = -1
    if (label.startsWith(q)) score = 0
    else if (label.includes(q)) score = 1
    else if (item.sub.toLowerCase().includes(q)) score = 2
    if (score >= 0) {
      const kindBias = item.kind === 'district' ? -3 : item.kind === 'landmark' ? -2 : item.kind === 'street' ? -1 : 0
      scored.push({ item, score: score + kindBias })
    }
  }
  scored.sort((a, b) => a.score - b.score || a.item.label.localeCompare(b.item.label))
  return scored.slice(0, 10).map((s) => s.item)
}

export function TopBar() {
  const sidebarOpen = useCityStore((s) => s.sidebarOpen)
  const setSidebarOpen = useCityStore((s) => s.setSidebarOpen)
  const registryOpen = useCityStore((s) => s.sidePanel === 'registry')
  const setSidePanel = useCityStore((s) => s.setSidePanel)
  const searchQuery = useCityStore((s) => s.searchQuery)
  const setSearchQuery = useCityStore((s) => s.setSearchQuery)
  const selectedDistrictId = useCityStore((s) => s.selectedDistrictId)
  const selectDistrict = useCityStore((s) => s.selectDistrict)
  const liveOn = useCityStore((s) => s.liveOn)
  const [districtsMenu, setDistrictsMenu] = useState(false)
  const [settingsMenu, setSettingsMenu] = useState(false)
  const [focused, setFocused] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const settingsRef = useRef<HTMLDivElement>(null)

  const results = useMemo(() => search(searchQuery), [searchQuery])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setDistrictsMenu(false)
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) setSettingsMenu(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const shadows = useCityStore((s) => s.shadowsEnabled)
  const toggleShadows = useCityStore((s) => s.toggleShadows)
  const showLabels = useCityStore((s) => s.showLabels)
  const toggleLabels = useCityStore((s) => s.toggleLabels)
  const showBoundaries = useCityStore((s) => s.showBoundaries)
  const toggleBoundaries = useCityStore((s) => s.toggleBoundaries)

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen()
    else document.documentElement.requestFullscreen?.()
  }

  return (
    <header className="pointer-events-auto fixed inset-x-0 top-0 z-40 flex h-11 items-center gap-3 border-b border-white/[0.08] bg-[#0d1013]/88 px-3 backdrop-blur-md">
      {/* identity */}
      <button
        className="flex items-center gap-2.5 rounded-md px-1 py-1 transition-opacity hover:opacity-80"
        onClick={focusOverview}
        title="Return to city overview"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-teal-accent/50 bg-teal-accent/10">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
            <rect x="1" y="7" width="2.4" height="6" fill="#3fb6a8" />
            <rect x="4.2" y="4" width="2.4" height="9" fill="#3fb6a8" opacity="0.85" />
            <rect x="7.4" y="1.5" width="2.4" height="11.5" fill="#3fb6a8" />
            <rect x="10.6" y="5.5" width="2.4" height="7.5" fill="#3fb6a8" opacity="0.7" />
          </svg>
        </span>
        <span className="flex flex-col leading-none">
          <span className="text-[13px] font-semibold tracking-[0.26em] text-white/95">MERIDIAN</span>
          <span className="mt-[2px] text-[8px] tracking-[0.3em] text-white/45">METROPOLITAN DIGITAL TWIN</span>
        </span>
      </button>

      {/* search */}
      <div ref={wrapRef} className="relative mx-auto w-full max-w-[430px] min-w-[180px]">
        <div className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-white/40">
          <Icon name="search" size={14} />
        </div>
        <input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results[0]) handleSearchSelect(results[0])
            if (e.key === 'Escape') setSearchQuery('')
          }}
          placeholder="Search buildings, districts, places..."
          className="h-7.5 w-full rounded-md border border-white/[0.1] bg-white/[0.05] pl-8 pr-3 text-[12px] text-white/90 placeholder:text-white/35 outline-none transition-colors focus:border-teal-accent/50 focus:bg-white/[0.07]"
          style={{ height: 30 }}
        />
        {focused && searchQuery.trim() !== '' && (
          <div className="mc-panel absolute inset-x-0 top-9 overflow-hidden rounded-lg">
            {results.length === 0 ? (
              <div className="px-3 py-2.5 text-[11px] text-white/40">No matches in the city registry</div>
            ) : (
              <ul className="max-h-80 overflow-y-auto mc-scroll">
                {results.map((r) => (
                  <li key={r.id}>
                    <button
                      className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-white/[0.07]"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSearchSelect(r)}
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-white/[0.06] text-teal-accent/90">
                        <Icon name={KIND_ICON[r.kind]} size={13} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-medium text-white/90">{r.label}</span>
                        <span className="block truncate text-[10px] text-white/45">{r.sub}</span>
                      </span>
                      <span className="text-[9px] uppercase tracking-widest text-white/30">{r.kind}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* right cluster */}
      <div className="flex items-center gap-2">
        <span className="hidden items-center gap-1.5 rounded-full border border-white/[0.1] px-2.5 py-[3px] text-[9px] font-medium tracking-[0.18em] text-white/55 lg:flex">
          PHASE I <span className="text-teal-accent">•</span> ENVIRONMENT
        </span>

        {liveOn && (
          <span className="hidden items-center gap-1.5 rounded-full border border-teal-accent/45 bg-teal-accent/10 px-2.5 py-[3px] text-[9px] font-semibold tracking-[0.16em] text-teal-accent md:flex">
            <span className="mc-live-dot h-1.5 w-1.5 rounded-full bg-teal-accent" />
            LIVE · STANDBY
          </span>
        )}

        {/* districts dropdown */}
        <div className="relative">
          <button
            onClick={() => setDistrictsMenu((v) => !v)}
            className={`flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[10px] font-medium tracking-[0.14em] uppercase transition-colors ${
              selectedDistrictId
                ? 'border-teal-accent/50 bg-teal-accent/10 text-teal-accent'
                : 'border-white/[0.1] bg-white/[0.045] text-white/70 hover:bg-white/[0.09] hover:text-white'
            }`}
          >
            Districts
            <Icon name="chevronDown" size={11} />
          </button>
          {districtsMenu && (
            <div className="mc-panel absolute right-0 top-8 w-60 overflow-hidden rounded-lg py-1">
              <button
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12px] text-white/85 transition-colors hover:bg-white/[0.07]"
                onClick={() => {
                  setDistrictsMenu(false)
                  focusOverview()
                }}
              >
                <Icon name="globe" size={14} className="text-teal-accent" />
                City Overview
              </button>
              <div className="mx-3 my-1 border-t border-white/[0.08]" />
              {CITY.districts.map((d) => (
                <button
                  key={d.id}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors hover:bg-white/[0.07] ${
                    selectedDistrictId === d.id ? 'bg-teal-accent/10 text-teal-accent' : 'text-white/80'
                  }`}
                  onClick={() => {
                    setDistrictsMenu(false)
                    focusDistrict(d.id)
                  }}
                >
                  <span className="flex items-center gap-2 text-[12px]">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: d.accent }} />
                    {d.name}
                  </span>
                  <span className="text-[10px] text-white/40">{d.buildingCount}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={focusOverview}
          title="City overview"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] bg-white/[0.045] text-white/70 transition-colors hover:bg-white/[0.1] hover:text-white"
        >
          <Icon name="home" size={14} />
        </button>

        <button
          onClick={() => setSidePanel('registry')}
          title="City registry"
          className={`flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[10px] font-medium tracking-[0.14em] uppercase transition-colors ${
            registryOpen
              ? 'border-teal-accent/50 bg-teal-accent/10 text-teal-accent'
              : 'border-white/[0.1] bg-white/[0.045] text-white/70 hover:bg-white/[0.1] hover:text-white'
          }`}
        >
          <Icon name="book" size={13} />
          <span className="hidden sm:inline">Registry</span>
        </button>

        {/* settings */}
        <div ref={settingsRef} className="relative">
          <button
            onClick={() => setSettingsMenu((v) => !v)}
            title="Settings"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] bg-white/[0.045] text-white/70 transition-colors hover:bg-white/[0.1] hover:text-white"
          >
            <Icon name="settings" size={14} />
          </button>
          {settingsMenu && (
            <div className="mc-panel absolute right-0 top-8 w-56 rounded-lg p-2">
              <div className="mb-1.5 px-1 text-[9px] font-semibold tracking-[0.18em] text-white/40 uppercase">Display</div>
              {[
                { label: 'District labels', on: showLabels, toggle: toggleLabels },
                { label: 'District boundaries', on: showBoundaries, toggle: toggleBoundaries },
                { label: 'Shadows', on: shadows, toggle: toggleShadows },
              ].map((row) => (
                <button
                  key={row.label}
                  onClick={row.toggle}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-[12px] text-white/80 transition-colors hover:bg-white/[0.07]"
                >
                  {row.label}
                  <span
                    className={`h-3.5 w-6 rounded-full transition-colors ${row.on ? 'bg-teal-accent' : 'bg-white/15'}`}
                    style={{ position: 'relative' }}
                  >
                    <span
                      className="absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all"
                      style={{ left: row.on ? 12 : 2 }}
                    />
                  </span>
                </button>
              ))}
              <div className="mx-1 my-1.5 border-t border-white/[0.08]" />
              <button
                onClick={toggleFullscreen}
                className="w-full rounded px-2 py-1.5 text-left text-[12px] text-white/80 transition-colors hover:bg-white/[0.07]"
              >
                Toggle full screen
              </button>
              <button
                onClick={() => {
                  setSettingsMenu(false)
                  useCityStore.getState().resetAll()
                }}
                className="w-full rounded px-2 py-1.5 text-left text-[12px] text-white/80 transition-colors hover:bg-white/[0.07]"
              >
                Reset all settings
              </button>
            </div>
          )}
        </div>

        {/* sidebar toggle (mobile / compact) */}
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          title="Toggle city explorer"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] bg-white/[0.045] text-white/70 transition-colors hover:bg-white/[0.1] hover:text-white xl:hidden"
        >
          <Icon name="grid" size={14} />
        </button>
      </div>
    </header>
  )
}
