import { describe, expect, it } from 'vitest'
import {
  genderErrorMessage,
  genderFilterOptionsForScope,
  genderInScope,
  genderOptionsForScope,
  genderScopeFrom,
  readGenderScope,
} from '@/lib/members/gym-gender'

describe('NEW-427 gender scope', () => {
  it('reads both caller capability locations and defaults old servers to Both', () => {
    expect(readGenderScope({ genderScope: 'MALE_ONLY' })).toBe('MALE_ONLY')
    expect(genderScopeFrom({ data: { callerCapabilities: { genderScope: 'FEMALE_ONLY' } } })).toBe('FEMALE_ONLY')
    expect(genderScopeFrom({ members: [] })).toBe('BOTH')
  })

  it('limits picker and filter choices while keeping not-set visible', () => {
    expect(genderOptionsForScope('MALE_ONLY').map((x) => x.value)).toEqual(['MALE'])
    expect(genderOptionsForScope('FEMALE_ONLY').map((x) => x.value)).toEqual(['FEMALE'])
    expect(genderFilterOptionsForScope('MALE_ONLY').map((x) => x.value)).toEqual(['all', 'MALE', 'NOT_SET'])
    expect(genderFilterOptionsForScope('FEMALE_ONLY').map((x) => x.value)).toEqual(['all', 'FEMALE', 'NOT_SET'])
  })

  it('allows null gender but rejects an opposite gender', () => {
    expect(genderInScope('MALE_ONLY', null)).toBe(true)
    expect(genderInScope('MALE_ONLY', 'MALE')).toBe(true)
    expect(genderInScope('MALE_ONLY', 'FEMALE')).toBe(false)
  })

  it('maps server scope and not-found refusals to clear copy', () => {
    expect(genderErrorMessage({ response: { status: 403, data: { code: 'gender_out_of_scope' } } })).toContain('outside')
    expect(genderErrorMessage({ response: { status: 404, data: { code: 'not_found' } } })).toBe('Member not found')
  })
})
