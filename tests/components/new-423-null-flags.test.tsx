import { describe, expect, it } from 'vitest'
import { paymentActions } from '@/lib/payments/status'

describe('NEW-423 hotfix: flags sent as null', () => {
  // GET /subscriptions/staff/:id on server 7a282f5, request not yet collected.
  it('offers neither verify nor reject', () => {
    expect(
      paymentActions({ status: 'PENDING', paymentStatus: 'PENDING', canRecordCollection: true, canVerify: null, canReject: null })
    ).toEqual({ record: true, verify: false, reject: false })
  })

  it('still reads the state when a payload carries no flags at all', () => {
    expect(paymentActions({ status: 'PENDING' })).toEqual({ record: true, verify: true, reject: true })
  })
})
