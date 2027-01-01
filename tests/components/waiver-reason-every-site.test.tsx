import React, { createContext, useContext } from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import SubscriptionsPage from '@/app/(dashboard)/gym/subscriptions/page'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { ledgerApi } from '@/lib/api/ledger'
import { refundsApi } from '@/lib/api/refunds'
import { meApi, MyContext } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { ownerContext } from '../fixtures/context'

/**
 * The server refuses every joining-fee waiver without a reason of 10 to 500 characters
 * (422 joining_fee_waiver_reason_required). Here: the two sites that used to send `waiveJoiningFee: true` alone.
 *  1. Add Member for a plan with no pricing options (no staff quote): the waive switch.
 *  2. The subscription detail's "Verify Payment" with the waive switch on (no frozen quote on the payment).
 * The quoted paths, Record collection, the payments page and the family sale are covered in
 * waive-joining-fee-quoted, new-425-allowed-actions, new-407-joining-fee, new-432-cms-2 and new-434-family-sale.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useParams: () => ({}) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))
vi.mock('@/components/ui/select', () => {
  const Ctx = createContext<{ value?: string; onValueChange?: (v: string) => void }>({})
  const Select = ({ value, onValueChange, children }: { value?: string; onValueChange?: (v: string) => void; children: React.ReactNode }) => (
    <Ctx.Provider value={{ value, onValueChange }}>{children}</Ctx.Provider>
  )
  const SelectTrigger = ({ children }: { children?: React.ReactNode }) => <span>{children}</span>
  const SelectValue = () => null
  const SelectContent = ({ children }: { children: React.ReactNode }) => {
    const { value, onValueChange } = useContext(Ctx)
    return <select value={value ?? ''} onChange={(e) => onValueChange?.(e.target.value)}><option value="" />{children}</select>
  }
  const SelectItem = ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>
  return { Select, SelectTrigger, SelectValue, SelectContent, SelectItem }
})
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
Element.prototype.scrollIntoView ??= vi.fn()
Element.prototype.hasPointerCapture ??= vi.fn()
Element.prototype.releasePointerCapture ??= vi.fn()

const REASON = 'Returning member, fee waived'
const NEW_MEMBER = { price: 2500, joiningFee: 1500, securityFee: 0, total: 4000, isNewMember: true, joiningFeeWaived: false }
const WAIVED = { ...NEW_MEMBER, joiningFee: 0, total: 2500, joiningFeeWaived: true }
const wrap = (node: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{node}</QueryClientProvider>)
const mount = (node: React.ReactElement, context: MyContext = ownerContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  wrap(node)
}
const selectWith = (scope: HTMLElement, option: string) => within(scope).getByRole('option', { name: option }).closest('select') as HTMLSelectElement
const waivedPreviews = (preview: ReturnType<typeof vi.spyOn>) => preview.mock.calls.map((c) => c[0] as Record<string, unknown>).filter((p) => p.waiveJoiningFee === true)

let preview: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  preview = vi.spyOn(subscriptionsApi, 'previewSubscription').mockImplementation(async (p: any) => ok(p.waiveJoiningFee ? WAIVED : NEW_MEMBER) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear() })

describe('1. Add Member without a staff quote', () => {
  let enroll: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    enroll = vi.spyOn(organizationsApi, 'enrollMember').mockResolvedValue(ok({ status: 'EXECUTED' }) as never)
    vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue({ ...ok({ members: [{ id: 'u1', fullName: 'Ali Raza', email: 'a@example.com', status: 'ACTIVE', membershipStatus: 'ACTIVE' }] }), pagination: { total: 1, totalPages: 1 } } as never)
    vi.spyOn(organizationsApi, 'getMemberGenderSummary').mockResolvedValue(null as never)
    vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown', timezone: 'Asia/Karachi' }] }) as never)
    vi.spyOn(organizationsApi, 'searchMember').mockResolvedValue(ok({ user: null }) as never)
    // No pricing options: the page has no staff quote and prices with the charge breakdown.
    vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [{ id: 'p1', name: 'Monthly', status: 'ACTIVE', currency: 'PKR', pricingOptions: [] }] }) as never)
    vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-23', ledgerDay: { status: 'OPEN' } }) as never)
  })

  async function openForm() {
    mount(<MembersPage />)
    await screen.findByText('Ali Raza')
    fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByPlaceholderText('member@example.com'), { target: { value: 'new.person@example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lookup' }))
    await within(dialog).findByText(/a new one will be created/)
    fireEvent.change(within(dialog).getByPlaceholderText('John Doe'), { target: { value: 'Sara Khan' } })
    fireEvent.change(within(dialog).getByPlaceholderText('+92 300 0000000'), { target: { value: '0300 1234567' } })
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Monthly' })).toBeInTheDocument())
    fireEvent.change(selectWith(dialog, 'Monthly'), { target: { value: 'p1' } })
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Uptown' })).toBeInTheDocument())
    fireEvent.change(selectWith(dialog, 'Uptown'), { target: { value: 'branch-1' } })
    await screen.findByTestId('charge-total')
    return dialog
  }
  const enrollButton = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: /Enroll Member/ })

  it('a waiver asks for its reason, blocks Enroll until it is 10 characters, and sends it with the waiver', async () => {
    const dialog = await openForm()
    fireEvent.click(await within(dialog).findByRole('switch', { name: /waive joining fee/i }))
    const box = await within(dialog).findByLabelText(/Reason/)
    // No reason: Enroll is disabled, nothing is sent, and no waived amount is asked for.
    expect(enrollButton(dialog)).toBeDisabled()
    fireEvent.click(enrollButton(dialog))
    expect(enroll).not.toHaveBeenCalled()
    expect(waivedPreviews(preview)).toEqual([])
    // A short reason still blocks it.
    fireEvent.change(box, { target: { value: 'too short' } })
    expect(enrollButton(dialog)).toBeDisabled()
    fireEvent.change(box, { target: { value: REASON } })
    await waitFor(() => expect(enrollButton(dialog)).toBeEnabled())
    await waitFor(() => expect(screen.getByTestId('charge-total')).toHaveTextContent('2,500'))
    expect(waivedPreviews(preview)).toEqual([expect.objectContaining({ waiveJoiningFee: true, reason: REASON })])
    fireEvent.click(enrollButton(dialog))
    await waitFor(() => expect(enroll).toHaveBeenCalledTimes(1))
    expect(enroll.mock.calls[0][0]).toMatchObject({ waiveJoiningFee: true, reason: REASON })
  }, 15000)

  it('with the switch off, neither a waiver nor a reason is sent, even after one was typed', async () => {
    const dialog = await openForm()
    const toggle = await within(dialog).findByRole('switch', { name: /waive joining fee/i })
    fireEvent.click(toggle)
    fireEvent.change(await within(dialog).findByLabelText(/Reason/), { target: { value: REASON } })
    fireEvent.click(toggle)
    await waitFor(() => expect(enrollButton(dialog)).toBeEnabled())
    fireEvent.click(enrollButton(dialog))
    await waitFor(() => expect(enroll).toHaveBeenCalledTimes(1))
    const body = enroll.mock.calls[0][0] as Record<string, unknown>
    expect(body).not.toHaveProperty('waiveJoiningFee')
    expect(body).not.toHaveProperty('reason')
  }, 15000)
})

describe('2. Subscription detail: Verify Payment with the waive switch', () => {
  let verify: ReturnType<typeof vi.spyOn>
  let detailSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    const payment = { id: 'pay-1', status: 'STAFF_COLLECTED', amount: 4000, method: 'CASH', currency: 'PKR', canVerify: true, canReject: true }
    const row = { id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p1', status: 'PENDING', newMemberRequest: true, user: { fullName: 'Pia Pending' }, plan: { name: 'Monthly' }, latestPayment: payment }
    vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [row] }) as never)
    // The switch is the server's decision: the detail says the waiver (and verifying) is allowed.
    const allowedActions = { verify: { allowed: true }, reject: { allowed: true }, waiveJoiningFee: { allowed: true } }
    detailSpy = vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockResolvedValue(ok({ subscription: row, payments: [payment], invoice: null, allowedActions }) as never)
    vi.spyOn(refundsApi, 'quote').mockResolvedValue(ok({}) as never)
    vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-04', ledgerDay: { status: 'OPEN' } }) as never)
    verify = vi.spyOn(paymentsApi, 'verifyOrRejectPayment').mockResolvedValue(ok({}) as never)
  })

  it('needs a reason of 10 characters, asks no waived amount without it, and sends the reason with the waiver', async () => {
    mount(<SubscriptionsPage />)
    fireEvent.click(await screen.findByText('Pia Pending'))
    const detail = await screen.findByRole('dialog')
    fireEvent.click(await within(detail).findByRole('switch', { name: /waive joining fee/i }))
    const box = await within(detail).findByLabelText(/Reason/)
    const button = within(detail).getByRole('button', { name: 'Verify Payment' })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(verify).not.toHaveBeenCalled()
    expect(waivedPreviews(preview)).toEqual([])
    fireEvent.change(box, { target: { value: 'short' } })
    expect(button).toBeDisabled()
    fireEvent.change(box, { target: { value: REASON } })
    await waitFor(() => expect(button).toBeEnabled())
    await waitFor(() => expect(waivedPreviews(preview)).toEqual([expect.objectContaining({ reason: REASON })]))
    fireEvent.click(button)
    await waitFor(() => expect(verify).toHaveBeenCalledTimes(1))
    expect(verify.mock.calls[0][1]).toMatchObject({ action: 'verify', waiveJoiningFee: true, reason: REASON })
  }, 15000)

  it('verifies with no waiver and no reason when the switch was never on', async () => {
    mount(<SubscriptionsPage />)
    fireEvent.click(await screen.findByText('Pia Pending'))
    const detail = await screen.findByRole('dialog')
    await within(detail).findByRole('switch', { name: /waive joining fee/i })
    fireEvent.click(within(detail).getByRole('button', { name: 'Verify Payment' }))
    await waitFor(() => expect(verify).toHaveBeenCalledTimes(1))
    const body = verify.mock.calls[0][1] as Record<string, unknown>
    expect(body).not.toHaveProperty('waiveJoiningFee')
    expect(body).not.toHaveProperty('reason')
  }, 15000)

  it('an Owner sees no waive switch when the detail has no allowedActions', async () => {
    const current = await detailSpy.getMockImplementation()!()
    detailSpy.mockResolvedValue(ok({ ...(current as any).data, allowedActions: undefined }) as never)
    mount(<SubscriptionsPage />)
    fireEvent.click(await screen.findByText('Pia Pending'))
    const detail = await screen.findByRole('dialog')
    await within(detail).findByRole('button', { name: 'Verify Payment' })
    // The breakdown itself still shows (display only); wait for it so a late switch could not slip by.
    await within(detail).findByTestId('charge-total')
    expect(within(detail).queryByRole('switch', { name: /waive joining fee/i })).not.toBeInTheDocument()
  }, 15000)

  it('an Owner sees no waive switch when the detail call fails', async () => {
    detailSpy.mockRejectedValue({ response: { status: 500, data: { message: 'boom' } } })
    mount(<SubscriptionsPage />)
    fireEvent.click(await screen.findByText('Pia Pending'))
    await screen.findByRole('dialog')
    await waitFor(() => expect(detailSpy).toHaveBeenCalled())
    expect(screen.queryByRole('switch', { name: /waive joining fee/i })).not.toBeInTheDocument()
  }, 15000)

  it('hides the switch when the server says the waiver is not allowed', async () => {
    const current = await detailSpy.getMockImplementation()!()
    detailSpy.mockResolvedValue(ok({ ...(current as any).data, allowedActions: { verify: { allowed: true }, reject: { allowed: true }, waiveJoiningFee: { allowed: false, reasonCode: 'permission_denied' } } }) as never)
    mount(<SubscriptionsPage />)
    fireEvent.click(await screen.findByText('Pia Pending'))
    const detail = await screen.findByRole('dialog')
    await within(detail).findByRole('button', { name: 'Verify Payment' })
    await within(detail).findByTestId('charge-total')
    expect(within(detail).queryByRole('switch', { name: /waive joining fee/i })).not.toBeInTheDocument()
  }, 15000)
})
