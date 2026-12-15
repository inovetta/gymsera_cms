import { describe, it, expect } from 'vitest'
import {
  claimIssueErrorMessage,
  claimStateLabel,
  duplicatesFrom,
  isNoContact,
  memberLine,
  noContactBody,
  scopeErrorMessage,
  visibleEmail,
} from '@/lib/members/no-contact'

const err = (status: number, code?: string) => ({ response: { status, data: { success: false, message: 'server text', ...(code ? { code } : {}) } } })

describe('NEW-424 no-contact helpers', () => {
  it('isNoContact follows the server flag only', () => {
    expect(isNoContact({ noContact: true })).toBe(true)
    expect(isNoContact({ user: { noContact: true } })).toBe(true)
    expect(isNoContact({ noContact: false, email: 'a@b.co' })).toBe(false)
    expect(isNoContact({ email: 'm-1@no-contact.gymsera.invalid' })).toBe(false) // never recognised by address
    expect(isNoContact(null)).toBe(false)
  })

  it('visibleEmail hides the address of a no-contact member whatever the record carries', () => {
    expect(visibleEmail({ email: 'x@y.co' })).toBe('x@y.co')
    expect(visibleEmail({ email: 'x@y.co', noContact: true })).toBeNull()
    expect(visibleEmail({ email: null })).toBeNull()
  })

  it('memberLine uses the label instead of an address', () => {
    expect(memberLine({ fullName: 'Ali', email: 'ali@x.co' })).toBe('Ali · ali@x.co')
    expect(memberLine({ fullName: 'Ali', email: null, noContact: true })).toBe('Ali · No contact')
    expect(memberLine({ fullName: 'Ali' })).toBe('Ali')
  })

  it('noContactBody: unticked sends the email exactly as before; ticked sends the flag and no email', () => {
    expect(noContactBody(false, 'a@b.co')).toEqual({ email: 'a@b.co' })
    const ticked = noContactBody(true, 'a@b.co')
    expect(ticked).toEqual({ noContact: true })
    expect(ticked).not.toHaveProperty('email')
  })

  it('claimStateLabel reads contactClaim.state when the server sends it', () => {
    expect(claimStateLabel({ contactClaim: { state: 'PENDING' } })).toMatch(/Waiting/)
    expect(claimStateLabel({ contactClaim: { state: 'EXPIRED' } })).toMatch(/expired/)
    expect(claimStateLabel({ contactClaim: { state: 'SOMETHING_NEW' } })).toMatch(/in progress/)
    expect(claimStateLabel({})).toBeNull()
    expect(claimStateLabel(null)).toBeNull()
  })

  it('duplicatesFrom reads a list under duplicates, matches or members; nothing else warns', () => {
    expect(duplicatesFrom({ data: { duplicates: [{ id: 'a' }] } })).toHaveLength(1)
    expect(duplicatesFrom({ data: { matches: [{ id: 'a' }, { id: 'b' }] } })).toHaveLength(2)
    expect(duplicatesFrom({ data: { members: [] } })).toHaveLength(0)
    expect(duplicatesFrom(null)).toEqual([])
    expect(duplicatesFrom({ data: {} })).toEqual([])
  })
})

describe('NEW-424 claim errors (contract codes only, never about the email account)', () => {
  const cases: [string, unknown, RegExp][] = [
    ['email_required', err(422, 'email_required'), /Enter the real email/],
    ['claim_rate_limited', err(429, 'claim_rate_limited'), /Too many codes/],
    ['contact_claim_same_gym', err(409, 'contact_claim_same_gym'), /can't be used for this member/],
    ['member_not_found', err(404, 'member_not_found'), /not found, or you do not have access/],
    ['403 permission_denied', err(403, 'permission_denied'), /permission/],
    ['unknown', err(500), /could not be created/],
  ]
  for (const [name, e, re] of cases) {
    it(name, () => {
      const msg = claimIssueErrorMessage(e)
      expect(msg).toMatch(re)
      expect(msg).not.toMatch(/already (has|have|belongs)|an account/i)
    })
  }

  it('reads the code from the details of a validation_error too', () => {
    const e = { response: { status: 422, data: { code: 'validation_error', error: { details: [{ field: 'email', code: 'email_required' }] } } } }
    expect(claimIssueErrorMessage(e)).toMatch(/Enter the real email/)
  })

  it('scope errors: gender_out_of_scope by code, 404 not_found, else nothing special', () => {
    expect(scopeErrorMessage(err(403, 'gender_out_of_scope'))).toMatch(/outside the members you manage/)
    expect(scopeErrorMessage(err(404, 'not_found'))).toMatch(/not found, or you do not have access/)
    expect(scopeErrorMessage(err(400, 'something'))).toBeNull()
  })
})
