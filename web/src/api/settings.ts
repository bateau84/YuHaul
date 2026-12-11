import type { ConfigVersion, ConfigDiffResult, Settings } from '../types'
import { api } from './core'
import type { ZoneCheck } from '../lib/schedule'

export async function listConfigVersions(): Promise<ConfigVersion[]> {
  const data = await api<{ versions: ConfigVersion[] }>('/api/config/versions')
  return data.versions ?? []
}

export async function getConfigVersion(id: number): Promise<ConfigVersion | undefined> {
  try {
    return await api<ConfigVersion>(`/api/config/versions/${id}`)
  } catch (err) {
    if (err instanceof Error && err.message.includes('not found')) {
      return undefined
    }
    throw err
  }
}

export async function diffConfigVersion(id: number, compareTo?: number): Promise<ConfigDiffResult> {
  const params = compareTo !== undefined ? `?compare_to=${compareTo}` : ''
  return api<ConfigDiffResult>(`/api/config/versions/${id}/diff${params}`)
}

export async function restoreConfigVersion(id: number, description?: string): Promise<ConfigVersion> {
  return api<ConfigVersion>(`/api/config/versions/${id}/restore`, {
    method: 'POST',
    body: JSON.stringify({ description: description ?? `Restored from version ${id}` }),
  })
}

export async function getSettings(): Promise<Settings> {
  return api<Settings>('/api/settings')
}

/**
 * Saves settings. `schedule_zone` is sent only from Settings → Schedule's
 * "Use this browser's time zone" (ARS-025 §3); the read never returns it.
 */
export async function updateSettings(settings: Partial<Settings> & { schedule_zone?: string }): Promise<Settings> {
  return api<Settings>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  })
}

/** Whether this browser's zone can be used for the schedule (ARS-025 §4). */
export async function checkScheduleZone(zone: string): Promise<ZoneCheck> {
  return api<ZoneCheck>(`/api/settings/schedule-zone-check?zone=${encodeURIComponent(zone)}`)
}

export async function getDuplicateThreshold(): Promise<{
  threshold: number
  default_threshold: number
  duplicate_behavior: string
  range: { min: number; max: number }
}> {
  return api('/api/settings/duplicate-threshold')
}

export async function setDuplicateThreshold(threshold: number): Promise<void> {
  await api<void>('/api/settings/duplicate-threshold', {
    method: 'PUT',
    body: JSON.stringify({ threshold }),
  })
}

/**
 * Saves the initial upload lookback (BR-002 AC12). A rejected value throws an
 * ApiError with status 400 and a closed `reason`; any other failure leaves the
 * outcome unknown. It sends only this one field.
 */
export async function setInitialUploadLookback(value: string): Promise<{ initial_upload_lookback: string }> {
  return api<{ initial_upload_lookback: string }>('/api/settings/initial-upload-lookback', {
    method: 'PUT',
    body: JSON.stringify({ value }),
  })
}
