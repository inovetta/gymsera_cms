import { describe, it, expect } from 'vitest'
import { currentSubscriptions, lifecycleAllowed, plansForMember } from '@/lib/subscriptions/lifecycle'
import type { AllowedActions } from '@/lib/subscriptions/allowed-actions'

/**
 * The staff detail of a membership (GET /subscriptions/staff/:id) sends no renew / changePlan / upgrade in
 * `allowedActions` (only the member's own detail does), so the CMS falls back to the person's permission and the
 * membership's status, and follows the server whenever it does send the key.
 */
const holds = (...keys: string[]) => (key: string) => keys.includes(key)
const sub = (status: string) => ({ status, branchId: 'b1' })
const base: AllowedActions = { recordCollection: { allowed: false } }

describe('lifecycleAllowed', () => {
  it('renews an expired membership for someone who holds subscriptions.create (a manual member whose plan ended)', () => {
    expect(lifecycleAllowed('renew', base, sub('EXPIRED'), holds('subscriptions.create'))).toBe(true)
    expect(lifecycleAllowed('renew', base, sub('ACTIVE'), holds('subscriptions.create'))).toBe(true)
  })

  it('does not renew a cancelled or never-paid membership', () => {
    for (const status of ['CANCELLED', 'PENDING', 'REJECTED']) {
      expect(lifecycleAllowed('renew', base, sub(status), holds('subscriptions.create'))).toBe(false)
    }
  })

  it('changes plan and upgrades only a live membership, with subscriptions.plan.change', () => {
    for (const kind of ['changePlan', 'upgrade'] as const) {
      expect(lifecycleAllowed(kind, base, sub('ACTIVE'), holds('subscriptions.plan.change'))).toBe(true)
      expect(lifecycleAllowed(kind, base, sub('FROZEN'), holds('subscriptions.plan.change'))).toBe(true)
      expect(lifecycleAllowed(kind, base, sub('EXPIRED'), holds('subscriptions.plan.change'))).toBe(false)
      expect(lifecycleAllowed(kind, base, sub('ACTIVE'), holds('subscriptions.create'))).toBe(false)
    }
  })

  it('shows nothing without the permission', () => {
    expect(lifecycleAllowed('renew', base, sub('ACTIVE'), holds('subscriptions.view'))).toBe(false)
  })

  it('follows the server when it sends the key, whatever the permission or status says', () => {
    expect(lifecycleAllowed('renew', { renew: { allowed: false, reason: 'subscription_status_not_renewable' } }, sub('ACTIVE'), holds('subscriptions.create'))).toBe(false)
    expect(lifecycleAllowed('renew', { renew: { allowed: true } }, sub('EXPIRED'), holds())).toBe(true)
  })

  it('shows nothing when there is no allowedActions to read (an older server keeps the old screen)', () => {
    expect(lifecycleAllowed('renew', null, sub('ACTIVE'), holds('subscriptions.create'))).toBe(false)
  })
})

describe('currentSubscriptions', () => {
  const row = (id: string, branchId: string, status: string, endDate: string) => ({ id, branchId, status, endDate, startDate: '2026-01-01' })
  it('keeps the newest live membership of each branch, so history rows get no actions', () => {
    const rows = [row('old', 'b1', 'EXPIRED', '2026-01-31'), row('new', 'b1', 'ACTIVE', '2027-01-31'), row('other', 'b2', 'EXPIRED', '2026-06-30'), row('gone', 'b3', 'CANCELLED', '2027-01-01')]
    expect([...currentSubscriptions(rows)].sort()).toEqual(['new', 'other'])
  })
})

describe("currentSubscriptions: the server's currentSubscription is preferred", () => {
  const row = (id: string, branchId: string, status: string, endDate: string) => ({ id, branchId, status, endDate, startDate: '2026-01-01' })
  const rows = [row('a', 'b1', 'ACTIVE', '2027-02-01'), row('b', 'b1', 'ACTIVE', '2026-06-01')]
  it('uses the id the server names for the branch, even when another row looks newer', () => {
    expect([...currentSubscriptions(rows, { b1: 'b' })]).toEqual(['b'])
  })
  it("ignores an id that is not one of the member's listed memberships, and falls back to the newest", () => {
    expect([...currentSubscriptions(rows, { b1: 'zzz' })]).toEqual(['a'])
  })
  it('does not offer a cancelled membership even if the server names it', () => {
    expect([...currentSubscriptions([row('c', 'b1', 'CANCELLED', '2027-01-01'), ...rows], { b1: 'c' })]).toEqual(['a'])
  })
})

describe('plansForMember', () => {
  const plans = [
    { id: 'all', audience: 'EVERYONE' }, { id: 'w', audience: 'WOMEN' }, { id: 'm', audience: 'MEN' }, { id: 'legacy' },
  ] as never[]
  const ids = (list: { id: string }[]) => list.map((p) => p.id)
  it('a female record: Everyone and Women plans', () => {
    expect(ids(plansForMember(plans, { gender: 'FEMALE' }))).toEqual(['all', 'w', 'legacy'])
  })
  it('a male record: Everyone and Men plans', () => {
    expect(ids(plansForMember(plans, { gender: 'MALE' }))).toEqual(['all', 'm', 'legacy'])
  })
  it('a record with no gender: Everyone plans, and the plan the member is on', () => {
    expect(ids(plansForMember(plans, { gender: null, currentPlanId: 'w' }))).toEqual(['all', 'w', 'legacy'])
  })
  it('a gender the CMS cannot see (no members.gender.view) or an account-managed member: every plan, the server decides', () => {
    expect(ids(plansForMember(plans, { gender: undefined }))).toHaveLength(4)
    expect(ids(plansForMember(plans, { gender: 'FEMALE', accountManaged: true }))).toHaveLength(4)
  })
})
