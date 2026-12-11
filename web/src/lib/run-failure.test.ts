import { describe, expect, it } from 'vitest'
import { failureWhere, phaseWords, runFailureCase } from './run-failure'

const HAUL_109 = 'diag:v1 phase=discovery operation=discover code=unknown_error'

describe('runFailureCase (admin design “Run Detail — Why a Haul Failed”)', () => {
  it("haul 109: an admitted unknown_error with the flag set is 'cause not identified', never 'withheld'", () => {
    expect(runFailureCase({ interrupt_reason: HAUL_109, failure_reason_unavailable: true })).toEqual({ kind: 'unidentified', message: HAUL_109 })
  })

  it('a specific code is case 1, even with the flag set', () => {
    const quota = 'diag:v1 phase=discovery operation=subscriptions_list code=provider_error status=403 reason=quotaExceeded'
    expect(runFailureCase({ interrupt_reason: quota })).toEqual({ kind: 'specific', message: quota })
    expect(runFailureCase({ interrupt_reason: quota, failure_reason_unavailable: true }).kind).toBe('specific')
  })

  it('the flag with no reason is withheld; neither is none', () => {
    expect(runFailureCase({ interrupt_reason: null, failure_reason_unavailable: true })).toEqual({ kind: 'withheld' })
    expect(runFailureCase({ interrupt_reason: null })).toEqual({ kind: 'none' })
    expect(runFailureCase({})).toEqual({ kind: 'none' })
  })
})

describe('failureWhere', () => {
  it('uses the plain words for a listed operation', () => {
    expect(failureWhere(HAUL_109)).toBe('discovering new videos')
    expect(failureWhere('diag:v1 phase=action_execution operation=playlist_items_insert code=provider_error status=500 reason=backendError')).toBe(
      'adding a video to a playlist on YouTube',
    )
  })

  it('falls back to the phase for an operation the table does not list, and says nothing for unknown', () => {
    expect(failureWhere('diag:v1 phase=routing operation=parse_response code=timeout')).toBe('evaluating routes')
    expect(failureWhere('diag:v1 phase=unknown operation=unknown code=unknown_error')).toBeUndefined()
    expect(failureWhere('not a diag string')).toBeUndefined()
    expect(failureWhere(null)).toBeUndefined()
  })

  it('phase words are the existing labels in lower case', () => {
    expect(phaseWords('discovery')).toBe('discovering videos')
    expect(phaseWords('action_execution')).toBe('processing playlist actions')
    expect(phaseWords('unknown')).toBeUndefined()
    expect(phaseWords(undefined)).toBeUndefined()
  })
})
