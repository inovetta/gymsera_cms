import { describe, it, expect } from 'vitest'
import {
  approvedDaysInput, endableFreezes, freezeEndDate, freezeErrorMessage, isFreezeGone,
  readFreezeAllowance, readFreezeHistory, remainingAllowance, rowMayReviewFreezes, FREEZE_GONE_COPY, REJECT_REASON_REQUIRED,
} from '@/lib/subscriptions/freeze'
import { isAllowed } from '@/lib/subscriptions/allowed-actions'

const apiError = (status: number, data: Record<string, unknown>) => ({ response: { status, data } })

describe('NEW-429 freeze helpers', () => {
  it('works out the allowance that is left, never below zero', () => {
    expect(remainingAllowance({ allowanceDays: 14, usedDays: 4 })).toBe(10)
    expect(remainingAllowance({ allowanceDays: 14, usedDays: 20 })).toBe(0)
    expect(remainingAllowance({})).toBeNull()
  })

  it('leaves approvedDays out when empty, and refuses days beyond the allowance', () => {
    expect(approvedDaysInput('', 5)).toEqual({})
    expect(approvedDaysInput('3', 5)).toEqual({ days: 3 })
    expect(approvedDaysInput('5', 5)).toEqual({ days: 5 })
    expect(approvedDaysInput('6', 5).error).toMatch(/Only 5 days/)
    expect(approvedDaysInput('1', 1)).toEqual({ days: 1 })
    expect(approvedDaysInput('2', 1).error).toMatch(/Only 1 day /)
    expect(approvedDaysInput('0', 5).error).toBeTruthy()
    expect(approvedDaysInput('2.5', 5).error).toBeTruthy()
    expect(approvedDaysInput('-1', 5).error).toBeTruthy()
    // the server decides when it did not tell us the allowance
    expect(approvedDaysInput('30', null)).toEqual({ days: 30 })
  })

  it('computes the last frozen day across month and year ends', () => {
    expect(freezeEndDate('2027-01-30', 3)).toBe('2027-02-01')
    expect(freezeEndDate('2027-12-31', 2)).toBe('2028-01-01')
    expect(freezeEndDate('2028-02-28', 2)).toBe('2028-02-29')
    expect(freezeEndDate('2027-02-28', 1)).toBe('2027-02-28')
    expect(freezeEndDate('bad', 2)).toBeNull()
    expect(freezeEndDate('2027-01-01', 0)).toBeNull()
  })

  it('shows the server sentence first, then the code copy; 404 is "no longer available"', () => {
    expect(freezeErrorMessage(apiError(422, { code: 'freeze_allowance_exceeded', message: 'Only 3 days left' }))).toBe('Only 3 days left')
    expect(freezeErrorMessage(apiError(422, { code: 'freeze_review_reason_required' }))).toBe(REJECT_REASON_REQUIRED)
    expect(freezeErrorMessage(apiError(409, { code: 'freeze_request_decided' }))).toMatch(/already decided/)
    expect(freezeErrorMessage(apiError(404, { code: 'not_found', message: 'Not found' }))).toBe(FREEZE_GONE_COPY)
    expect(isFreezeGone(apiError(404, {}))).toBe(true)
    expect(isFreezeGone(apiError(409, { code: 'freeze_request_decided' }))).toBe(false)
    expect(freezeErrorMessage(apiError(500, {}))).toMatch(/Try again/)
  })

  it('reads freezes[] and freeze{} exactly as the contract sends them, and nothing else', () => {
    expect(readFreezeHistory({})).toEqual([])
    expect(readFreezeHistory({ freezes: [{ id: 'f1', isActive: true }] })).toHaveLength(1)
    expect(readFreezeHistory({ freezes: 'x' })).toEqual([])
    expect(readFreezeHistory({ freezeHistory: [{ id: 'f1' }], subscription: { freezes: [{ id: 'f2' }] } })).toEqual([])
    expect(readFreezeAllowance({})).toBeNull()
    expect(readFreezeAllowance({ freeze: { allowanceDays: 14, usedDays: 2, remainingDays: 12 } })).toEqual({ allowanceDays: 14, usedDays: 2, remainingDays: 12 })
  })

  it('only a freeze with isActive true can be ended early', () => {
    const rows: any[] = [{ id: 'a', status: 'APPROVED', isActive: true }, { id: 'b', status: 'APPROVED', isActive: false }, { id: 'c', status: 'COMPLETED' }]
    expect(endableFreezes(rows).map((f) => f.id)).toEqual(['a'])
  })

  it('a list row allows the freeze tab only when its allowedActions.freezeReview.allowed is true', () => {
    expect(rowMayReviewFreezes({ allowedActions: { freezeReview: { allowed: true } } })).toBe(true)
    expect(rowMayReviewFreezes({ allowedActions: { freezeReview: { allowed: false, reason: 'permission_denied' } } })).toBe(false)
    expect(rowMayReviewFreezes({ allowedActions: {} })).toBe(false)
    expect(rowMayReviewFreezes({})).toBe(false)
    expect(rowMayReviewFreezes(null)).toBe(false)
  })

  it('freezeReview follows the server; absent means not allowed', () => {
    expect(isAllowed({ freezeReview: { allowed: true } }, 'freezeReview')).toBe(true)
    expect(isAllowed({ freezeReview: { allowed: false, reason: 'permission_denied' } }, 'freezeReview')).toBe(false)
    expect(isAllowed({}, 'freezeReview')).toBe(false)
    expect(isAllowed(null, 'freezeReview')).toBe(false)
  })
})
