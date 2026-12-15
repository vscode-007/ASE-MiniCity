import { useCityStore, type TimeOfDay } from '../store/useCityStore'
import { Icon, type IconName } from './Icon'
import { focusOverview, focusDistrict } from './focus'
import { DISTRICTS, districtFocus } from '../data/districts'
import { OVERVIEW_POS, OVERVIEW_TARGET } from '../store/useCityStore'

// ---------------------------------------------------------------------------
// BottomControlDock — compact floating toolbar with every primary control.
// ---------------------------------------------------------------------------

function DockButton({
  icon,
  label,
  active,
  onClick,
  title,
  accent,
}: {
  icon: IconName
  label: string
  active?: boolean
  onClick: () => void
  title: string
  accent?: boolean
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`mc-btn flex h-[42px] min-w-[46px] flex-col items-center justify-center gap-[3px] rounded-md px-2 ${
        active ? 'mc-btn-active' : ''
      } ${accent && active ? '!border-teal-accent/60 !bg-teal-accent/20 !text-teal-accent' : ''}`}
    >
      <Icon name={icon} size={14} />
      <span className="text-[8px] font-medium uppercase tracking-[0.1em] leading-none">{label}</span>
    </button>
  )
}

const Divider = () => <span className="mx-0.5 h-6 w-px shrink-0 bg-white/10" />

export function BottomDock() {
  const s = useCityStore()
  const timeLabel: Record<TimeOfDay, string> = { day: 'Day', evening: 'Dusk', night: 'Night' }
  const timeIcon: Record<TimeOfDay, IconName> = { day: 'sun', evening: 'evening', night: 'moon' }

  const cycleTime = () => {
    const order: TimeOfDay[] = ['day', 'evening', 'night']
    const next = order[(order.indexOf(s.timeOfDay) + 1) % order.length]
    s.setTimeOfDay(next)
  }

  const goStreet = () => {
    s.setCameraMode('street')
    // CameraController reacts to mode change; if already street, re-trigger via goal
    if (s.cameraMode === 'street') {
      const controlsTarget = s.cameraGoal?.target ?? OVERVIEW_TARGET
      s.requestFocus(
        [controlsTarget[0] + 62, 26, controlsTarget[2] + 118],
        [controlsTarget[0], 7, controlsTarget[2]],
        'street',
      )
    }
  }

  const goDistrict = () => {
    s.setCameraMode('district')
    const d = DISTRICTS.find((x) => x.id === s.selectedDistrictId)
    if (d && s.cameraMode === 'district') {
      const f = districtFocus(d)
      s.requestFocus(f.pos, f.target, 'district')
    }
  }

  return (
    <div className="mc-panel pointer-events-auto fixed bottom-3.5 left-1/2 z-40 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-xl px-1.5 py-1.5 mc-scroll">
      <DockButton icon="globe" label="Overview" title="Return to the complete metropolitan overview" active={s.cameraMode === 'overview'} onClick={focusOverview} />
      <DockButton icon="district" label="District" title="District exploration mode" active={s.cameraMode === 'district'} onClick={goDistrict} />
      <DockButton icon="road" label="Street" title="Street-level exploration mode" active={s.cameraMode === 'street'} onClick={goStreet} />

      <Divider />

      <DockButton icon="plus" label="Zoom" title="Zoom in" onClick={() => s.requestZoom(1)} />
      <DockButton icon="minus" label="Zoom" title="Zoom out" onClick={() => s.requestZoom(-1)} />

      <Divider />

      <DockButton icon="tag" label="Labels" title="Toggle district labels" active={s.showLabels} onClick={s.toggleLabels} />
      <DockButton icon="bounds" label="Bounds" title="Toggle district boundaries" active={s.showBoundaries} onClick={s.toggleBoundaries} />
      <DockButton icon="users" label="Residents" title="Toggle inhabitants visualization layer" active={s.showInhabitants} onClick={s.toggleInhabitants} />
      <DockButton
        icon="live"
        label="Live"
        title="Live mode interface (simulation engine arrives in Phase II)"
        active={s.liveOn}
        accent
        onClick={s.toggleLive}
      />

      <Divider />

      <DockButton icon="bulb" label="Lighting" title="Environment lighting controls" active={s.sidePanel === 'environment'} onClick={() => s.setSidePanel('environment')} />
      <DockButton icon="camera" label="Camera" title="Camera & viewing mode options" active={s.sidePanel === 'camera'} onClick={() => s.setSidePanel('camera')} />
      <DockButton icon={timeIcon[s.timeOfDay]} label={timeLabel[s.timeOfDay]} title="Cycle day / evening / night" onClick={cycleTime} />
      <DockButton icon="sliders" label="Env" title="Environment settings" active={s.sidePanel === 'environment'} onClick={() => s.setSidePanel('environment')} />

      <Divider />

      <DockButton icon="reset" label="Reset" title="Restore initial camera and visual settings" onClick={s.resetAll} />
    </div>
  )
}
