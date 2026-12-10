// Settings → "Yu & looks" (Depot Board design §9.5). Per-browser settings
// that apply immediately; each change is confirmed by its control's state.
import { useId, type Ref } from 'react'
import { Panel, SegmentedControl, Switch } from '../components/ui'
import { outfitLabels, outfits, type Outfit } from './calendar'
import { setYuPrefs, usePrefersReducedMotion, useYuPrefs, type MotionLevel } from './prefs'
import { skyLabels, skies, type SkyState } from './sky'
import type { Chattiness } from './speech'

type SkyChoice = 'today' | 'morning' | 'day' | 'dusk' | 'night' | 'light-night'
type OutfitChoice = 'today' | 'none' | Outfit

// The wardrobe's choice. Settings owns it and shows it on its one Yu stage
// (decision by General, §7, §9.5); it is never saved.
export interface WardrobePreview {
  outfit: OutfitChoice
  sky: SkyChoice
}

export const todaysLook: WardrobePreview = { outfit: 'today', sky: 'today' }

export function isPreviewing(p: WardrobePreview): boolean {
  return p.outfit !== 'today' || p.sky !== 'today'
}

// YuStage preview props for a choice: undefined means "today's".
export function previewStageProps(p: WardrobePreview): { previewOutfit?: Outfit | null; previewSky?: SkyState } {
  return {
    previewOutfit: p.outfit === 'today' ? undefined : p.outfit === 'none' ? null : p.outfit,
    previewSky: skyFromChoice(p.sky),
  }
}

function skyFromChoice(c: SkyChoice): SkyState | undefined {
  if (c === 'today') return undefined
  if (c === 'light-night') return { sky: 'night', lightNight: true }
  return { sky: c, lightNight: false }
}

export interface YuLooksSettingsProps {
  preview: WardrobePreview
  onPreviewChange: (p: WardrobePreview) => void
  // Focus target when the preview is reset from the stage.
  outfitSelectRef?: Ref<HTMLSelectElement>
}

export function YuLooksSettings({ preview, onPreviewChange, outfitSelectRef }: YuLooksSettingsProps) {
  const prefs = useYuPrefs()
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
          { value: 'still', label: 'Still' },
          { value: 'cozy', label: 'Cozy' },
          { value: 'lively', label: 'Lively' },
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
      <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.875rem' }}>
        These settings are saved in this browser only. Your device's reduced-motion setting always keeps Yu still.
      </p>
    </Panel>
  )
}
