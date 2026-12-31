import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PaymentsPage from '@/app/(dashboard)/gym/payments/page'
import { paymentsApi } from '@/lib/api/payments'
import { organizationsApi } from '@/lib/api/organizations'
import { hostApi } from '@/lib/api/host'
import { meApi } from '@/lib/api/me'
import { formatDate } from '@/lib/utils'
import { ok } from '../fixtures/team'
import { frontDeskContext, withPermissions } from '../fixtures/context'

/**
 * Record Payment: a member with no email (a manual member) is chosen by name, phone or email from a list, as the
 * service sale does. The payment carries the chosen member's id, never a name, and the server checks that member
 * belongs to the branch.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'user-1', fullName: 'Test', role: 'MEMBER' }, logout: vi.fn(), isPlatformAdmin: false, isGymHost: false, isBranchManager: false }) }))

const BASHIR = 'b1111111-1111-4111-8111-111111111111'
const ALI = 'a1111111-1111-4111-8111-111111111111'
const context = withPermissions(frontDeskContext, ['members.view'])
const row = (over: Record<string, unknown>) => ({ status: 'ACTIVE', membershipStatus: 'ACTIVE', planName: 'Monthly', endDate: '2027-01-08', branchName: 'Uptown', ...over })

let members: ReturnType<typeof vi.spyOn>
let record: ReturnType<typeof vi.spyOn>
let lookup: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown' }] }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' }, subscription: null }) as never)
  vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [] }) as never)
  lookup = vi.spyOn(hostApi, 'lookupBranchMember').mockResolvedValue(ok({ exists: false, subscriptions: [] }) as never)
  record = vi.spyOn(paymentsApi, 'recordPayment').mockResolvedValue(ok({ payment: { id: 'pay-1' }, invoice: null }) as never)
  members = vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue(ok({ members: [
    row({ id: BASHIR, fullName: 'Bashir Khan', email: null, noContact: true, phone: null }),
    row({ id: ALI, fullName: 'Bashir Khan', email: 'bashir@example.com', phone: '+923001112233', planName: 'Quarterly', endDate: '2027-03-01' }),
  ] }) as never)
})
afterEach(() => vi.restoreAllMocks())

const open = async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PaymentsPage /></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: /record payment/i }))
  return screen.findByRole('dialog')
}
const toName = async (dialog: HTMLElement) => {
  fireEvent.click(within(dialog).getByRole('button', { name: /find by name or phone/i }))
  fireEvent.change(await within(dialog).findByLabelText('Find the member'), { target: { value: 'Bashir' } })
}

describe('Record Payment: choose the member by name', () => {
  it('offers the name search next to the email, which still works as before', async () => {
    const dialog = await open()
    expect(within(dialog).getByPlaceholderText('member@example.com')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /find by name or phone/i })).toBeInTheDocument()
  })

  it('searches this branch only, and tells apart two members of the same name (no contact, plan, end date)', async () => {
    const dialog = await open()
    await toName(dialog)
    const list = await within(dialog).findByRole('listbox', { name: 'Members' })
    await waitFor(() => expect(members).toHaveBeenCalledWith(expect.objectContaining({ q: 'Bashir', branchId: 'branch-1' })))
    const options = within(list).getAllByRole('option').map((o) => o.textContent ?? '')
    expect(options[0]).toContain('No contact')
    expect(options[0]).toContain('Monthly')
    expect(options[1]).toContain('bashir@example.com')
    expect(options[1]).toContain('Quarterly')
    expect(options[1]).toContain(formatDate('2027-03-01'))
    expect(options[1]).toContain('phone ending 2233')
  })

  it('records the payment for the chosen member by id, with no email and no lookup', async () => {
    const dialog = await open()
    await toName(dialog)
    fireEvent.click(await within(dialog).findByText(/No contact/))
    fireEvent.change(within(dialog).getByLabelText(/amount/i), { target: { value: '3000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /^record payment$/i }))
    await waitFor(() => expect(record).toHaveBeenCalledTimes(1))
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ userId: BASHIR, branchId: 'branch-1', amount: 3000, method: 'CASH', paymentFor: 'MEMBERSHIP' }),
      expect.any(String),
    )
    expect(record.mock.calls[0][0]).not.toHaveProperty('email')
    expect(lookup).not.toHaveBeenCalled()
  })

  it('records nothing until someone is chosen', async () => {
    const dialog = await open()
    await toName(dialog)
    fireEvent.change(within(dialog).getByLabelText(/amount/i), { target: { value: '3000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /^record payment$/i }))
    expect(await within(dialog).findByText('Choose the member from the list')).toBeInTheDocument()
    expect(record).not.toHaveBeenCalled()
  })

  it('changing the search clears the choice, so a stale member is never paid', async () => {
    const dialog = await open()
    await toName(dialog)
    fireEvent.click(await within(dialog).findByText(/No contact/))
    fireEvent.change(within(dialog).getByLabelText('Find the member'), { target: { value: 'Ali' } })
    fireEvent.change(within(dialog).getByLabelText(/amount/i), { target: { value: '3000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /^record payment$/i }))
    expect(await within(dialog).findByText('Choose the member from the list')).toBeInTheDocument()
    expect(record).not.toHaveBeenCalled()
  })

  it('going back to email works as it did', async () => {
    const dialog = await open()
    await toName(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: /use email instead/i }))
    expect(within(dialog).getByPlaceholderText('member@example.com')).toBeInTheDocument()
  })
})
