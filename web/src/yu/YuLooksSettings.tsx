// Settings → "Yu & looks" (Depot Board design §9.5). Per-browser settings
// that apply immediately; each change is confirmed by its control's state.
import { useId, type Ref } from 'react'
import { Panel, SegmentedControl, Switch } from '../components/ui'
import { outfitLabels, outfits } from './calendar'
import { isTimeFormatMemoryOnly, setYuPrefs, usePrefersReducedMotion, useYuPrefs, type MotionLevel, type TimeFormat, type YuLook } from './prefs'
import { skyLabels, skies } from './sky'
import type { OutfitChoice, SkyChoice, WardrobePreview } from './wardrobe'
import type { Chattiness } from './speech'

export interface YuLooksSettingsProps {
  preview: WardrobePreview
  onPreviewChange: (p: WardrobePreview) => void
  // Focus target when the preview is reset from the stage.
  outfitSelectRef?: Ref<HTMLSelectElement>
}

export function YuLooksSettings({ preview, onPreviewChange, outfitSelectRef }: YuLooksSettingsProps) {
  const prefs = useYuPrefs()
  const storageUnavailable = isTimeFormatMemoryOnly()
  const reduced = usePrefersReducedMotion()
  const outfitId = useId()
  const skyId = useId()

  return (
    <Panel title="Yu & looks" id="yu-and-looks">
      <h3 className="ui-panel__title" style={{ fontSize: '1rem' }}>Wardrobe</h3>
      <div className="settings-yu-preview">
        <div>
          <label className="form-label" htmlFor={outfitId}>Preview outfit</label>
          <select id={outfitId} ref={outfitSelectRef} className="form-select" value={preview.outfit} onChange={(e) => onPreviewChange({ ...preview, outfit: e.target.value as OutfitChoice })}>
            <option value="today">Today's outfit</option>
            <option value="none">No outfit</option>
            {outfits.map((o) => (
              <option key={o} value={o}>{outfitLabels[o]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="form-label" htmlFor={skyId}>Preview sky</label>
          <select id={skyId} className="form-select" value={preview.sky} onChange={(e) => onPreviewChange({ ...preview, sky: e.target.value as SkyChoice })}>
            <option value="today">Today's sky</option>
            {skies.map((s) => (
              <option key={s} value={s}>{skyLabels[s]}</option>
            ))}
            <option value="light-night">Light night</option>
          </select>
        </div>
      </div>
      <SegmentedControl<YuLook>
        legend="Yu's look"
        value={prefs.look}
        onChange={(v) => setYuPrefs({ look: v })}
        options={[
          { value: 'tv-cart', label: 'TV cart', description: 'Yu as a TV on a rolling cart.' },
          { value: 'classic', label: 'Classic', description: 'Yu as the small orange van it started as.' },
        ]}
      />
      <Switch
        label="Seasonal outfits"
        description="Yu dresses for the season and holidays, with matching scenery."
        checked={prefs.seasonalOutfits}
        onChange={(v) => setYuPrefs({ seasonalOutfits: v })}
      />
      <Switch
        label="Time-of-day sky"
        description="The sky behind Yu follows this device's clock. When off, it is always day."
        checked={prefs.timeOfDaySky}
        onChange={(v) => setYuPrefs({ timeOfDaySky: v })}
      />
      <SegmentedControl<MotionLevel>
        legend="Motion"
        value={prefs.motion}
        onChange={(v) => setYuPrefs({ motion: v })}
        note={reduced ? "Your device's reduced-motion setting is on, so Yu stays still whatever you choose here." : undefined}
        options={[
          { value: 'still', label: 'Still', description: 'Yu and the scene stay still.' },
          { value: 'cozy', label: 'Cozy', description: 'Yu breathes and blinks; a little snow, leaves or sparkle in season.' },
          { value: 'lively', label: 'Lively', description: 'Yu hops and looks around now and then, more falls from the sky, and the Board celebrates new deliveries.' },
        ]}
      />
      <SegmentedControl<Chattiness>
        legend="Yu's chattiness"
        value={prefs.chattiness}
        onChange={(v) => setYuPrefs({ chattiness: v })}
        options={[
          { value: 'chatty', label: 'Chatty' },
          { value: 'brief', label: 'Brief' },
        ]}
      />
      <SegmentedControl<TimeFormat>
        legend="Time format"
        value={prefs.timeFormat}
        onChange={(v) => setYuPrefs({ timeFormat: v })}
        note="Changes how times are displayed, not when hauls run. Saved in this browser."
        options={[
          { value: 'default', label: 'Default' },
          { value: '12-hour', label: '12-hour', description: '3:45 PM' },
          { value: '24-hour', label: '24-hour', description: '15:45' },
        ]}
      />
      {storageUnavailable && <p role="status">Could not save this preference. It will apply until this page is closed.</p>}
      <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.875rem' }}>
        These settings are saved in this browser only. Your device's reduced-motion setting always keeps Yu still.
      </p>
    </Panel>
  )
}
