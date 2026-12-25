import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PaymentsPage from '@/app/(dashboard)/gym/payments/page'
import { ChargeBreakdown } from '@/components/features/payments/charge-breakdown'
import { paymentsApi } from '@/lib/api/payments'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { ownerContext } from '../fixtures/context'

/**
 * NEW-407: the joining fee breakdown and waiver. Before: Add Member showed no amount, approving a
 * membership payment was one click with no breakdown, and the CMS could not waive the fee.
 * Reply shape: POST /subscriptions/preview { price, joiningFee, securityFee, total, isNewMember }.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'user-1', role: 'GYM_HOST' }, isPlatformAdmin: false, isGymHost: true }),
}))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const NEW = { price: 2500, joiningFee: 1500, securityFee: 250, total: 4250, isNewMember: true, joiningFeeWaived: false }
const WAIVED = { ...NEW, joiningFee: 0, total: 2750, joiningFeeWaived: true }

let preview: ReturnType<typeof vi.spyOn>
const answer = (base: Record<string, unknown>) => {
  preview = vi.spyOn(subscriptionsApi, 'previewSubscription').mockImplementation(
    async (p: any) => ok(p.waiveJoiningFee ? WAIVED : base) as never
  )
}
const wrap = (node: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>
  )

function Harness({ mayWaive }: { mayWaive: boolean }) {
  const [waive, setWaive] = React.useState(false)
  const [reason, setReason] = React.useState('')
  return <ChargeBreakdown planId="p1" branchId="b1" userId="u1" mayWaive={mayWaive} waive={waive} onWaiveChange={setWaive} reason={reason} onReasonChange={setReason} />
}

beforeEach(() => answer(NEW))
afterEach(() => vi.restoreAllMocks())

describe('NEW-407: breakdown', () => {
  it('shows the parts, the new-member line, and a total that follows the waive switch', async () => {
    wrap(<Harness mayWaive />)
    expect(await screen.findByTestId('charge-total')).toHaveTextContent('4,250')
    expect(screen.getByTestId('charge-joining')).toHaveTextContent('1,500')
    expect(screen.getByText(/new member: joining fee .*1,500 will be charged/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('switch', { name: /waive joining fee/i }))
    // The server refuses a waiver without a reason: nothing waived is asked for until one is typed.
    expect(screen.getByTestId('waive-reason-needed')).toBeInTheDocument()
    expect(preview).not.toHaveBeenCalledWith(expect.objectContaining({ waiveJoiningFee: true }))
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Returning member, fee waived' } })
    await waitFor(() => expect(screen.getByTestId('charge-total')).toHaveTextContent('2,750'))
    expect(screen.queryByText(/will be charged/i)).not.toBeInTheDocument()
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', waiveJoiningFee: true, reason: 'Returning member, fee waived' }))
    expect(preview).not.toHaveBeenCalledWith(expect.objectContaining({ waiveJoiningFee: true, reason: '' }))
  })

  it('no switch without the permission', async () => {
    wrap(<Harness mayWaive={false} />)
    await screen.findByTestId('charge-total')
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  it('an older API (totalPrice, no isNewMember) gets the breakdown and no switch', async () => {
    answer({ price: 2500, joiningFee: 1500, securityFee: 250, totalPrice: 4250 })
    wrap(<Harness mayWaive />)
    expect(await screen.findByTestId('charge-total')).toHaveTextContent('4,250')
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(screen.queryByText(/new member/i)).not.toBeInTheDocument()
  })
})

describe('NEW-407: approving a membership payment', () => {
  it('opens the breakdown and sends waiveJoiningFee only when switched on', async () => {
    vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ownerContext) as never)
    vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
    vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown' }] }) as never)
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [{
      id: 'pay-1', userId: 'u1', paymentFor: 'MEMBERSHIP', referenceEntityId: 'sub-1', branchId: 'branch-1', amount: 4250,
      currency: 'PKR', method: 'CASH', status: 'PENDING', createdAt: '2026-12-01T10:00:00.000Z', user: { fullName: 'Ali Raza' },
    }] }) as never)
    vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockResolvedValue(
      ok({ subscription: { id: 'sub-1', membershipPlanId: 'p1', branchId: 'branch-1' }, payments: [], invoice: null }) as never
    )
    const action = vi.spyOn(paymentsApi, 'paymentAction').mockResolvedValue(ok({}) as never)
    wrap(<PaymentsPage />)

    fireEvent.click(await screen.findByTitle('Approve'))
    expect(action).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('switch', { name: /waive joining fee/i }))
    // The server refuses a waiver without a reason of 10 to 500 characters: the button waits for one.
    expect(screen.getByRole('button', { name: 'Approve payment' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Returning member, fee waived' } })
    await waitFor(() => expect(screen.getByTestId('charge-total')).toHaveTextContent('2,750'))
    fireEvent.click(screen.getByRole('button', { name: 'Approve payment' }))
    await waitFor(() => expect(action).toHaveBeenCalledWith('pay-1', { action: 'verify', waiveJoiningFee: true, reason: 'Returning member, fee waived' }))
  })
})
