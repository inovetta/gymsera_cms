/**
 * NEW-403: after Verify / Remove verification the admin organization page kept old data (the
 * Overview tab's documents, whose registration the API approves or rejects with the verification, and
 * the organizations list), and the CMS did not react to the `business_verified` /
 * `business_unverified` events.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BusinessReviewPanel } from '@/components/features/admin-organization/business-review-panel'
import { adminApi } from '@/lib/api/admin'
import { businessEventQueryKeys } from '@/lib/realtime/business-events'
import { ok } from '../fixtures/team'

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
afterEach(() => vi.restoreAllMocks())

const REGISTRATION = { id: 'd2', type: 'BUSINESS_REGISTRATION', status: 'APPROVED', uploadedAt: '2026-11-20T10:05:00Z', reviewedAt: null, rejectionReason: null }
const PAGE_KEYS = [
  ['organization', 'org-1'],
  ['organizations'],
  ['admin-organization-kyc-docs', 'org-1'],
  ['review-queue'],
]

describe('NEW-403: the admin organization page refreshes after verify and unverify', () => {
  it.each([
    ['Verify', false, /^verify$/i, 'verifyBusiness'],
    ['Remove verification', true, /remove verification/i, 'unverifyBusiness'],
  ] as const)('%s refreshes every part of the page', async (_name, verified, button, call) => {
    vi.spyOn(adminApi, 'getBusiness').mockResolvedValue(ok({ business: { id: 'biz-2', name: 'Peak', status: 'ACTIVE', businessVerified: verified } }) as never)
    vi.spyOn(adminApi, 'getBusinessDocuments').mockResolvedValue([REGISTRATION] as never)
    const action = vi.spyOn(adminApi, call).mockResolvedValue(ok({}) as never)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    for (const key of PAGE_KEYS) client.setQueryData(key, {})
    render(<QueryClientProvider client={client}><BusinessReviewPanel businessId="biz-2" organizationId="org-1" /></QueryClientProvider>)

    fireEvent.click(await screen.findByRole('button', { name: button }))
    await waitFor(() => expect(action).toHaveBeenCalled())
    await waitFor(() => {
      for (const key of PAGE_KEYS) expect(client.getQueryState(key)?.isInvalidated, key.join('/')).toBe(true)
    })
  })
})

describe('NEW-403: business_verified and business_unverified refresh the business pages', () => {
  const roots = (payload: unknown) => businessEventQueryKeys(payload).map((k) => k[0])

  it.each(['business_verified', 'business_unverified'])('%s', (type) => {
    const keys = roots({ type, metadataJson: { businessId: 'biz-2', organizationId: 'org-1' } })
    for (const root of ['host-businesses', 'host-business', 'business-profile', 'host-next-step', 'admin-business', 'admin-business-documents', 'organization']) {
      expect(keys).toContain(root)
    }
  })

  it('other business events (event business_updated) do too; unrelated notifications do not', () => {
    expect(roots({ type: 'business_approved', event: 'business_updated' })).toContain('host-businesses')
    expect(roots({ type: 'payment_received', event: 'payment_received' })).toEqual([])
    expect(roots(undefined)).toEqual([])
  })
})
