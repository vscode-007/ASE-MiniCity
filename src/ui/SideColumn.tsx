import { useMemo, useState, type ReactNode } from 'react'
import { useCityStore, type TimeOfDay } from '../store/useCityStore'
import { CITY } from '../data/city'
import { Icon, type IconName } from './Icon'
import { focusDistrict, focusBuilding, handleRegistrySelect, focusOverview } from './focus'
import { DISTRICTS, districtFocus } from '../data/districts'
import type { RegistryGroup } from '../data/types'

// ---------------------------------------------------------------------------
// Right-hand card column: Registry, Building Inspector, Environment and
// Camera controls — stacked, dismissible, never modal.
// ---------------------------------------------------------------------------

const PanelShell = ({
  title,
  icon,
  onClose,
  children,
  className = '',
}: {
  title: string
  icon: IconName
  onClose: () => void
  children: ReactNode
  className?: string
}) => (
  <div className={`mc-panel pointer-events-auto w-[318px] rounded-xl ${className}`}>
    <div className="flex items-center justify-between border-b border-white/[0.08] px-3.5 py-2.5">
      <span className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.2em] text-white/60 uppercase">
        <Icon name={icon} size={13} className="text-teal-accent/80" />
        {title}
      </span>
      <button onClick={onClose} className="rounded p-1 text-white/40 transition-colors hover:bg-white/[0.08] hover:text-white">
        <Icon name="close" size={12} />
      </button>
    </div>
    {children}
  </div>
)

// ---- Registry ---------------------------------------------------------------

const REGISTRY_ICONS: Record<string, IconName> = {
  buildings: 'grid',
  districts: 'district',
  infrastructure: 'road',
  public: 'home',
  transport: 'd-transit',
}

function RegistryPanel() {
  const setSidePanel = useCityStore((s) => s.setSidePanel)
  const [tab, setTab] = useState('districts')
  const group: RegistryGroup | undefined = useMemo(() => CITY.registry.find((g) => g.id === tab), [tab])

  return (
    <PanelShell title="City Registry" icon="book" onClose={() => setSidePanel('registry')}>
      <div className="flex flex-wrap gap-1 border-b border-white/[0.08] px-2.5 py-2">
        {CITY.registry.map((g) => (
          <button
            key={g.id}
            onClick={() => setTab(g.id)}
            className={`rounded px-2 py-1 text-[10px] font-medium tracking-wide transition-colors ${
              tab === g.id ? 'bg-teal-accent/15 text-teal-accent' : 'bg-white/[0.05] text-white/55 hover:bg-white/[0.1] hover:text-white/85'
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>
      <div className="mc-scroll max-h-[46vh] overflow-y-auto px-2 py-2">
        {group?.items.map((item) => (
          <button
            key={item.id}
            onClick={() => handleRegistrySelect(item.refId, item.sub, item.x, item.z)}
            className="mb-0.5 flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06]"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-white/[0.06] text-teal-accent/85">
              <Icon name={REGISTRY_ICONS[tab] ?? 'grid'} size={13} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-medium text-white/88">{item.label}</span>
              <span className="block truncate text-[10px] text-white/42">{item.sub}</span>
            </span>
          </button>
        ))}
        {group && group.items.length === 0 && <div className="px-2 py-3 text-[11px] text-white/40">No entries.</div>}
      </div>
      <div className="border-t border-white/[0.08] px-3.5 py-2 text-[10px] text-white/40">
        {CITY.registry.reduce((n, g) => n + g.items.length, 0)} registered entries · static Phase I data
      </div>
    </PanelShell>
  )
}

// ---- Building inspector -----------------------------------------------------

function BuildingPanel() {
  const id = useCityStore((s) => s.selectedBuildingId)
  const selectBuilding = useCityStore((s) => s.selectBuilding)
  const extended = useCityStore((s) => s.inspectorExtended)
  const setInspectorExtended = useCityStore((s) => s.setInspectorExtended)

  const b = useMemo(() => (id ? CITY.buildings.find((x) => x.id === id) ?? null : null), [id])
  if (!b) return null
  const district = DISTRICTS.find((d) => d.id === b.districtId)

  const rows: [string, string][] = [
    ['Building ID', b.id.toUpperCase()],
    ['Category', b.category],
    ['District', district ? `${district.name}` : '—'],
    ['Floors', `${b.floors}`],
    ['Height', `${b.h.toFixed(1)} m`],
    ['Occupancy cap.', b.occupancyCapacity.toLocaleString()],
    ['Status', b.constructionStatus],
    ['Usage', b.usage],
  ]

  return (
    <PanelShell title="Building Inspector" icon="grid" onClose={() => selectBuilding(null)}>
      <div className="px-3.5 pt-3">
        <h3 className="text-[14px] font-semibold leading-snug text-white/95">{b.name}</h3>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <span className="rounded border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[9px] tracking-wider text-white/55">
            {b.id.toUpperCase()}
          </span>
          <span className="rounded border border-teal-accent/40 bg-teal-accent/10 px-1.5 py-0.5 text-[9px] tracking-wider text-teal-accent">
            {b.category}
          </span>
        </div>

        <dl className="mt-3 divide-y divide-white/[0.06]">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-3 py-[5px]">
              <dt className="text-[10.5px] text-white/45">{k}</dt>
              <dd className="text-right text-[11.5px] tabular-nums text-white/88">{v}</dd>
            </div>
          ))}
        </dl>

        {!extended ? (
          <button
            onClick={() => setInspectorExtended(true)}
            className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-md border border-white/[0.12] bg-white/[0.05] py-1.5 text-[10.5px] font-medium tracking-wide text-white/75 transition-colors hover:bg-white/[0.1] hover:text-white"
          >
            Inspect details
            <Icon name="chevronDown" size={11} />
          </button>
        ) : (
          <div className="mt-2.5">
            <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-2.5">
              <div className="mb-1.5 text-[9px] font-semibold tracking-[0.18em] text-white/40 uppercase">Extended record</div>
              <dl className="divide-y divide-white/[0.05]">
                {([
                  ['Year built', `${b.yearBuilt}`],
                  ['Footprint', `${b.w.toFixed(0)} × ${b.d.toFixed(0)} m`],
                  ['Coordinates', `${b.x.toFixed(0)}, ${b.z.toFixed(0)}`],
                  ['GFA', `${Math.round(b.w * b.d * b.floors).toLocaleString()} m²`],
                ] as [string, string][]).map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between py-[4px]">
                    <dt className="text-[10.5px] text-white/45">{k}</dt>
                    <dd className="text-[11.5px] tabular-nums text-white/85">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="mt-2 rounded-lg border border-dashed border-white/[0.12] p-2.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.18em] text-teal-accent/80 uppercase">
                <span className="mc-live-dot h-1.5 w-1.5 rounded-full bg-teal-accent" />
                Live telemetry · Phase II
              </div>
              {['Current occupants', 'Employees on site', 'Energy consumption', 'Revenue (MTD)', 'Maintenance'].map((k) => (
                <div key={k} className="flex items-baseline justify-between py-[3px]">
                  <span className="text-[10.5px] text-white/40">{k}</span>
                  <span className="text-[11px] text-white/25">— pending</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="mt-3 border-t border-white/[0.08] px-3.5 py-2">
        <button
          onClick={() => district && focusDistrict(district.id)}
          className="w-full rounded-md border border-white/[0.1] bg-white/[0.045] py-1.5 text-[10.5px] tracking-wide text-white/70 transition-colors hover:bg-white/[0.1] hover:text-white"
        >
          Focus {district?.name} District
        </button>
      </div>
    </PanelShell>
  )
}

// ---- Environment ------------------------------------------------------------

function EnvironmentPanel() {
  const setSidePanel = useCityStore((s) => s.setSidePanel)
  const timeOfDay = useCityStore((s) => s.timeOfDay)
  const setTimeOfDay = useCityStore((s) => s.setTimeOfDay)
  const shadows = useCityStore((s) => s.shadowsEnabled)
  const toggleShadows = useCityStore((s) => s.toggleShadows)

  const options: { id: TimeOfDay; label: string; icon: IconName }[] = [
    { id: 'day', label: 'Day', icon: 'sun' },
    { id: 'evening', label: 'Evening', icon: 'evening' },
    { id: 'night', label: 'Night', icon: 'moon' },
  ]

  return (
    <PanelShell title="Environment" icon="bulb" onClose={() => setSidePanel('environment')}>
      <div className="px-3.5 py-3">
        <div className="mb-2 text-[9px] font-semibold tracking-[0.18em] text-white/40 uppercase">Time of day</div>
        <div className="grid grid-cols-3 gap-1.5">
          {options.map((o) => (
            <button
              key={o.id}
              onClick={() => setTimeOfDay(o.id)}
              className={`flex flex-col items-center gap-1 rounded-lg border py-2.5 text-[10.5px] font-medium transition-colors ${
                timeOfDay === o.id
                  ? 'border-teal-accent/55 bg-teal-accent/12 text-teal-accent'
                  : 'border-white/[0.1] bg-white/[0.04] text-white/60 hover:bg-white/[0.09] hover:text-white'
              }`}
            >
              <Icon name={o.icon} size={16} />
              {o.label}
            </button>
          ))}
        </div>

        <div className="mt-3 mb-1.5 text-[9px] font-semibold tracking-[0.18em] text-white/40 uppercase">Rendering</div>
        <button
          onClick={toggleShadows}
          className="flex w-full items-center justify-between rounded-md px-1 py-1.5 text-[12px] text-white/80"
        >
          Cast shadows
          <span className={`h-3.5 w-6 rounded-full transition-colors ${shadows ? 'bg-teal-accent' : 'bg-white/15'}`} style={{ position: 'relative' }}>
            <span className="absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all" style={{ left: shadows ? 12 : 2 }} />
          </span>
        </button>
        <p className="mt-2 text-[10px] leading-relaxed text-white/35">
          Sun position, sky, fog, window illumination and street lighting transition smoothly between presets.
        </p>
      </div>
    </PanelShell>
  )
}

// ---- Camera -----------------------------------------------------------------

function CameraPanel() {
  const setSidePanel = useCityStore((s) => s.setSidePanel)
  const cameraMode = useCityStore((s) => s.cameraMode)
  const setCameraMode = useCityStore((s) => s.setCameraMode)
  const selectedDistrictId = useCityStore((s) => s.selectedDistrictId)
  const requestFocus = useCityStore((s) => s.requestFocus)
  const requestZoom = useCityStore((s) => s.requestZoom)

  const modes: { id: 'overview' | 'district' | 'street' | 'free'; label: string; hint: string; icon: IconName }[] = [
    { id: 'overview', label: 'Overview', hint: 'Full metropolitan extent', icon: 'globe' },
    { id: 'district', label: 'District', hint: 'Follow selected district', icon: 'district' },
    { id: 'street', label: 'Street', hint: 'Low-altitude exploration', icon: 'road' },
    { id: 'free', label: 'Free orbit', hint: 'Manual navigation', icon: 'camera' },
  ]

  return (
    <PanelShell title="Camera & View" icon="camera" onClose={() => setSidePanel('camera')}>
      <div className="grid grid-cols-2 gap-1.5 px-3.5 py-3">
        {modes.map((m) => (
          <button
            key={m.id}
            onClick={() => {
              if (m.id === 'district') {
                const d = DISTRICTS.find((x) => x.id === selectedDistrictId)
                if (d) {
                  const f = districtFocus(d)
                  setCameraMode('district')
                  requestFocus(f.pos, f.target, 'district')
                } else {
                  focusOverview()
                }
              } else if (m.id === 'overview') {
                focusOverview()
              } else {
                setCameraMode(m.id)
              }
            }}
            className={`flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-colors ${
              cameraMode === m.id
                ? 'border-teal-accent/55 bg-teal-accent/12 text-teal-accent'
                : 'border-white/[0.1] bg-white/[0.04] text-white/65 hover:bg-white/[0.09] hover:text-white'
            }`}
          >
            <Icon name={m.icon} size={15} />
            <span className="text-[11px] font-medium">{m.label}</span>
            <span className="text-[9px] leading-tight text-white/40">{m.hint}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 border-t border-white/[0.08] px-3.5 py-2.5">
        <button
          onClick={() => requestZoom(1)}
          className="mc-btn flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px]"
        >
          <Icon name="plus" size={12} /> Zoom in
        </button>
        <button
          onClick={() => requestZoom(-1)}
          className="mc-btn flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px]"
        >
          <Icon name="minus" size={12} /> Zoom out
        </button>
        <button
          onClick={focusOverview}
          className="mc-btn flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px]"
        >
          <Icon name="reset" size={12} /> Home
        </button>
      </div>
    </PanelShell>
  )
}

// ---- column -----------------------------------------------------------------

export function SideColumn() {
  const sidePanel = useCityStore((s) => s.sidePanel)
  const setSidePanel = useCityStore((s) => s.setSidePanel)
  const selectedBuildingId = useCityStore((s) => s.selectedBuildingId)
  const selectBuilding = useCityStore((s) => s.selectBuilding)
  const setCameraMode = useCityStore((s) => s.setCameraMode)

  return (
    <div className="pointer-events-none fixed right-3 top-12.5 z-30 flex flex-col items-end gap-2" style={{ top: 50 }}>
      {sidePanel === 'registry' && <RegistryPanel />}
      {selectedBuildingId && <BuildingPanel />}
      {sidePanel === 'environment' && <EnvironmentPanel />}
      {sidePanel === 'camera' && <CameraPanel />}
      {(selectedBuildingId || sidePanel !== 'none') && (
        <button
          onClick={() => {
            selectBuilding(null)
            setSidePanel('none')
            setCameraMode('free')
          }}
          className="pointer-events-auto self-end rounded-md border border-white/[0.08] bg-[#0d1013]/80 px-2 py-1 text-[9px] tracking-[0.16em] text-white/40 uppercase backdrop-blur transition-colors hover:text-white/80"
        >
          Close panels · Esc
        </button>
      )}
    </div>
  )
}
