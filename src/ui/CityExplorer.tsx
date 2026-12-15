import { useCityStore } from '../store/useCityStore'
import { CITY } from '../data/city'
import { Icon, type IconName } from './Icon'
import { focusDistrict, focusOverview } from './focus'

// ---------------------------------------------------------------------------
// CityExplorer — collapsible left panel listing the city overview and the
// ten districts with icon, description and structure count.
// ---------------------------------------------------------------------------

const DISTRICT_ICON: Record<string, IconName> = {
  residential: 'd-home',
  government: 'd-civic',
  technology: 'd-chip',
  commercial: 'd-shop',
  financial: 'd-tower',
  healthcare: 'd-cross',
  education: 'd-book',
  entertainment: 'd-star',
  transport: 'd-transit',
  industrial: 'd-factory',
}

export function CityExplorer() {
  const open = useCityStore((s) => s.sidebarOpen)
  const setOpen = useCityStore((s) => s.setSidebarOpen)
  const selectedId = useCityStore((s) => s.selectedDistrictId)
  const selectDistrict = useCityStore((s) => s.selectDistrict)
  const setCameraMode = useCityStore((s) => s.setCameraMode)

  const totalBuildings = CITY.buildings.length

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mc-panel fixed left-0 top-11 z-30 flex h-[calc(100vh-7rem)] w-8 flex-col items-center gap-3 rounded-r-lg pt-4 text-white/55 transition-colors hover:text-white"
        title="Open city explorer"
      >
        <Icon name="chevronRight" size={14} className="rotate-180" />
        <span className="text-[9px] font-semibold tracking-[0.22em] uppercase" style={{ writingMode: 'vertical-rl' }}>
          Explorer
        </span>
      </button>
    )
  }

  return (
    <aside className="mc-panel pointer-events-auto fixed bottom-16 left-0 top-11 z-30 flex w-[292px] flex-col rounded-r-xl border-y-0 border-l-0">
      {/* header */}
      <div className="flex items-start justify-between px-4 pb-2 pt-3.5">
        <div>
          <h2 className="text-[10px] font-semibold tracking-[0.24em] text-white/60 uppercase">City Explorer</h2>
          <p className="mt-1 text-[11px] text-white/35">Ten Districts · {totalBuildings.toLocaleString()} structures</p>
        </div>
        <button
          onClick={() => setOpen(false)}
          className="rounded p-1 text-white/40 transition-colors hover:bg-white/[0.07] hover:text-white"
          title="Collapse"
        >
          <Icon name="chevronLeft" size={14} />
        </button>
      </div>

      <div className="mx-3 border-t border-white/[0.08]" />

      {/* scrollable list */}
      <div className="mc-scroll flex-1 overflow-y-auto px-2.5 py-2.5">
        {/* overview row */}
        <button
          onClick={() => {
            selectDistrict(null)
            focusOverview()
          }}
          className={`mb-1.5 flex w-full items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors ${
            selectedId === null
              ? 'border-teal-accent/40 bg-teal-accent/[0.09]'
              : 'border-transparent hover:bg-white/[0.05]'
          }`}
        >
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
              selectedId === null ? 'bg-teal-accent/20 text-teal-accent' : 'bg-white/[0.06] text-white/60'
            }`}
          >
            <Icon name="globe" size={15} />
          </span>
          <span className="min-w-0">
            <span className={`block text-[12.5px] font-medium ${selectedId === null ? 'text-teal-accent' : 'text-white/85'}`}>
              City Overview
            </span>
            <span className="block text-[10px] text-white/40">Full metropolitan extent</span>
          </span>
        </button>

        <div className="mx-1.5 mb-1.5 border-t border-white/[0.07]" />
        <div className="mb-1 px-2 text-[9px] font-semibold tracking-[0.18em] text-white/35 uppercase">Districts</div>

        {CITY.districts.map((d) => {
          const active = selectedId === d.id
          return (
            <button
              key={d.id}
              onClick={() => {
                setCameraMode('district')
                focusDistrict(d.id)
              }}
              className={`relative mb-0.5 flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors ${
                active ? 'bg-white/[0.075]' : 'hover:bg-white/[0.05]'
              }`}
            >
              {active && <span className="absolute inset-y-1 left-0 w-[2.5px] rounded-full bg-teal-accent" />}
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors"
                style={{
                  background: active ? `${d.accent}2e` : 'rgba(255,255,255,0.06)',
                  color: active ? d.accent : 'rgba(255,255,255,0.6)',
                }}
              >
                <Icon name={DISTRICT_ICON[d.id]} size={15} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-[12.5px] font-medium ${active ? 'text-white' : 'text-white/85'}`}>
                  {d.name}
                </span>
                <span className="block truncate text-[10px] text-white/40">{d.description}</span>
              </span>
              <span className={`shrink-0 text-[10px] tabular-nums ${active ? 'text-teal-accent/90' : 'text-white/35'}`}>
                {d.buildingCount}
              </span>
            </button>
          )
        })}
      </div>

      {/* footer stats */}
      <div className="border-t border-white/[0.08] px-4 py-2.5">
        <div className="flex items-center justify-between text-[10px] text-white/40">
          <span>Core area</span>
          <span className="tabular-nums text-white/60">2,600 × 2,600 m</span>
        </div>
        <div className="mt-1 flex items-center justify-between text-[10px] text-white/40">
          <span>Road network</span>
          <span className="tabular-nums text-white/60">{CITY.roadLines.length} corridors</span>
        </div>
      </div>
    </aside>
  )
}
