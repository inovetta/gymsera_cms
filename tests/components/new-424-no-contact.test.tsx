import React, { createContext, useContext } from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import MemberDetailPage from '@/app/(dashboard)/gym/members/[id]/page'
import { ReceiptDialog } from '@/components/features/ledger/receipt-dialog'
import { MemberEmailLine } from '@/components/features/members/no-contact'
import PaymentsPage from '@/app/(dashboard)/gym/payments/page'
import InvoicesPage from '@/app/(dashboard)/gym/invoices/page'
import SubscriptionsPage from '@/app/(dashboard)/gym/subscriptions/page'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { invoicesApi } from '@/lib/api/invoices'
import { usersApi } from '@/lib/api/users'
import { attendanceApi } from '@/lib/api/attendance'
import { ledgerApi } from '@/lib/api/ledger'
import { meApi, MyContext } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/** (NEW-424 reuses this harness.) NEW-426 against gymsera_be feat/new-426-member-gender (contract "NEW-426"): the gym's own record
 * of a member's gender. Shown with members.gender.view, set/changed/cleared with
 * members.gender.manage, counts only from the server, nothing new on an older server.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useParams: () => ({ id: 'u1' }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }),
}))
// Radix Select does not open in jsdom: a native <select> with the same API.
vi.mock('@/components/ui/select', () => {
  const Ctx = createContext<{ value?: string; onValueChange?: (v: string) => void; label?: string }>({})
  const Select = ({ value, onValueChange, children }: { value?: string; onValueChange?: (v: string) => void; children: React.ReactNode }) => (
    <Ctx.Provider value={{ value, onValueChange }}>{children}</Ctx.Provider>
  )
  const SelectTrigger = ({ children }: { children?: React.ReactNode }) => <span>{children}</span>
  const SelectValue = () => null
  const SelectContent = ({ children }: { children: React.ReactNode }) => {
    const { value, onValueChange } = useContext(Ctx)
    return (
      <select value={value ?? ''} onChange={(e) => onValueChange?.(e.target.value)}>
        <option value="" />
        {children}
      </select>
    )
  }
  const SelectItem = ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>
  return { Select, SelectTrigger, SelectValue, SelectContent, SelectItem }
})
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver


const INTERNAL = 'm-abc123-0000@no-contact.gymsera.invalid'
const apiError = (status: number, code: string, message = 'server text') => ({ response: { status, data: { success: false, message, code } } })
const selectWith = (scope: HTMLElement, option: string) =>
  within(scope).getByRole('option', { name: option }).closest('select') as HTMLSelectElement
const mount = (node: React.ReactElement, context = ownerContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context as MyContext) as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      {node}
    </QueryClientProvider>
  )
}

let withNoContact = true
const rows = () => [
  { id: 'u1', fullName: 'Ali Raza', email: 'ali@example.com', status: 'ACTIVE', membershipStatus: 'ACTIVE', planName: 'Monthly', endDate: '2027-01-08', branchName: 'Uptown', createdAt: '2026-01-01' },
  ...(withNoContact
    ? [{ id: 'u2', fullName: 'Bashir Khan', email: null, noContact: true, phone: '+923001112233', status: 'ACTIVE', membershipStatus: 'ACTIVE', planName: 'Monthly', endDate: '2027-01-08', branchName: 'Uptown', createdAt: '2026-01-01' }]
    : [{ id: 'u2', fullName: 'Bashir Khan', email: 'bashir@example.com', status: 'ACTIVE', membershipStatus: 'ACTIVE', planName: 'Monthly', endDate: '2027-01-08', branchName: 'Uptown', createdAt: '2026-01-01' }]),
]

let enroll: ReturnType<typeof vi.spyOn>
let dup: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  withNoContact = true
  vi.spyOn(organizationsApi, 'getMembers').mockImplementation(async () => ({ ...ok({ members: rows() }), pagination: { total: 2, totalPages: 1 } }) as never)
  vi.spyOn(organizationsApi, 'getMemberGenderSummary').mockResolvedValue(null)
  enroll = vi.spyOn(organizationsApi, 'enrollMember').mockResolvedValue(ok({ status: 'EXECUTED' }) as never)
  dup = vi.spyOn(organizationsApi, 'checkDuplicateMember').mockResolvedValue(null)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown', timezone: 'Asia/Karachi' }] }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(organizationsApi, 'searchMember').mockResolvedValue(ok({ user: null }) as never)
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [{ id: 'p1', name: 'Monthly', status: 'ACTIVE', currency: 'PKR' }] }) as never)
  vi.spyOn(subscriptionsApi, 'previewSubscription').mockResolvedValue(ok({ price: 5000, joiningFee: 0, securityFee: 0, total: 5000 }) as never)
  vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-08', ledgerDay: { status: 'OPEN' } }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear() })

describe('NEW-424 Members list', () => {
  it('a no-contact member shows the badge where the email would be; the internal address never appears', async () => {
    mount(<MembersPage />)
    await screen.findByText('Bashir Khan')
    expect(screen.getByText('ali@example.com')).toBeInTheDocument()
    expect(screen.getAllByTestId('no-contact-badge')).toHaveLength(1)
    expect(document.body.textContent).not.toContain('no-contact.gymsera')
  })

  it('an older server (no noContact, an email on every row): no badge, rows as today', async () => {
    withNoContact = false
    mount(<MembersPage />)
    await screen.findByText('Bashir Khan')
    expect(screen.queryByTestId('no-contact-badge')).not.toBeInTheDocument()
    expect(screen.getByText('bashir@example.com')).toBeInTheDocument()
  })
})

describe('NEW-424 Add member', () => {
  const fillPlan = async (dialog: HTMLElement) => {
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Monthly' })).toBeInTheDocument())
    fireEvent.change(selectWith(dialog, 'Monthly'), { target: { value: 'p1' } })
    fireEvent.change(selectWith(dialog, 'Uptown'), { target: { value: 'branch-1' } })
  }
  const open = async () => {
    await screen.findByText('Ali Raza')
    fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
    return screen.findByRole('dialog')
  }
  const tick = async (dialog: HTMLElement) => {
    fireEvent.click(within(dialog).getByTestId('no-contact-tick'))
    await within(dialog).findByPlaceholderText('John Doe')
  }
  const submit = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: /Enroll Member/ }))

  it('ticking explains it, hides the email field, and sends noContact with no email (phone only)', async () => {
    mount(<MembersPage />)
    const dialog = await open()
    expect(within(dialog).getByPlaceholderText('member@example.com')).toBeInTheDocument()
    await tick(dialog)
    expect(within(dialog).queryByPlaceholderText('member@example.com')).not.toBeInTheDocument()
    expect(within(dialog).getByText(/cannot sign in and gets no messages/)).toBeInTheDocument()
    fireEvent.change(within(dialog).getByPlaceholderText('John Doe'), { target: { value: 'Bashir Khan' } })
    fireEvent.change(within(dialog).getByPlaceholderText('+92 300 0000000'), { target: { value: '+923001112233' } })
    await fillPlan(dialog)
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    const body = enroll.mock.calls[0][0]
    expect(body).toMatchObject({ noContact: true, fullName: 'Bashir Khan', phone: '+923001112233', planId: 'p1', branchId: 'branch-1' })
    expect(body).not.toHaveProperty('email')
    expect(JSON.stringify(body)).not.toContain('invalid')
  })

  it('a name is required for a no-contact member; nothing is sent without it', async () => {
    mount(<MembersPage />)
    const dialog = await open()
    await tick(dialog)
    await fillPlan(dialog)
    submit(dialog)
    expect(await within(dialog).findByText('Name is required')).toBeInTheDocument()
    expect(enroll).not.toHaveBeenCalled()
  })

  it('unticked: the request is exactly as before (email, no noContact)', async () => {
    mount(<MembersPage />)
    const dialog = await open()
    fireEvent.change(within(dialog).getByPlaceholderText('member@example.com'), { target: { value: 'new@example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lookup' }))
    await within(dialog).findByText(/a new one will be created/)
    await fillPlan(dialog)
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ email: 'new@example.com' })
    expect(enroll.mock.calls[0][0]).not.toHaveProperty('noContact')
    expect(dup).not.toHaveBeenCalled()
  })

  it('ticking then unticking returns to the email lookup', async () => {
    mount(<MembersPage />)
    const dialog = await open()
    await tick(dialog)
    fireEvent.click(within(dialog).getByTestId('no-contact-tick'))
    expect(within(dialog).getByPlaceholderText('member@example.com')).toBeInTheDocument()
    expect(within(dialog).queryByPlaceholderText('John Doe')).not.toBeInTheDocument()
  })

  const fillNoContact = async (dialog: HTMLElement) => {
    await tick(dialog)
    fireEvent.change(within(dialog).getByPlaceholderText('John Doe'), { target: { value: 'Bashir Khan' } })
    await fillPlan(dialog)
  }

  it('likely duplicate: a warning before saving, not a block; "Add anyway" saves', async () => {
    dup.mockResolvedValue({ data: { duplicates: [{ id: 'x', fullName: 'Bashir Khan', memberCode: 'M-0042' }] } })
    mount(<MembersPage />)
    const dialog = await open()
    await fillNoContact(dialog)
    fireEvent.change(within(dialog).getByLabelText(/Date of birth/), { target: { value: '1990-05-01' } })
    submit(dialog)
    const warning = await within(dialog).findByTestId('duplicate-warning')
    expect(warning).toHaveTextContent(/may already be at this branch/)
    expect(warning).toHaveTextContent('M-0042')
    expect(dup).toHaveBeenCalledWith('branch-1', { fullName: 'Bashir Khan', dateOfBirth: '1990-05-01' })
    expect(enroll).not.toHaveBeenCalled()
    fireEvent.click(within(warning).getByRole('button', { name: 'Add anyway' }))
    await waitFor(() => expect(enroll).toHaveBeenCalledWith(expect.objectContaining({ noContact: true, dateOfBirth: '1990-05-01' })))
  })

  it('likely duplicate: "Go back" keeps the form and saves nothing', async () => {
    dup.mockResolvedValue({ data: { duplicates: [{ id: 'x', fullName: 'Bashir Khan' }] } })
    mount(<MembersPage />)
    const dialog = await open()
    await fillNoContact(dialog)
    submit(dialog)
    const warning = await within(dialog).findByTestId('duplicate-warning')
    fireEvent.click(within(warning).getByRole('button', { name: 'Go back' }))
    expect(within(dialog).queryByTestId('duplicate-warning')).not.toBeInTheDocument()
    expect(enroll).not.toHaveBeenCalled()
  })

  it('the server has no duplicate-check (404 → null): no warning, the member is added', async () => {
    mount(<MembersPage />)
    const dialog = await open()
    await fillNoContact(dialog)
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(screen.queryByTestId('duplicate-warning')).not.toBeInTheDocument()
  })

  it('a failing duplicate check never blocks adding the member', async () => {
    dup.mockRejectedValue(new Error('network'))
    mount(<MembersPage />)
    const dialog = await open()
    await fillNoContact(dialog)
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
  })

  it('an out-of-scope refusal is worded plainly (gender_out_of_scope)', async () => {
    enroll.mockRejectedValue(apiError(403, 'gender_out_of_scope'))
    mount(<MembersPage />)
    const dialog = await open()
    await fillNoContact(dialog)
    submit(dialog)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: expect.stringMatching(/outside the members you manage/) })))
  })
})

describe('NEW-424 Member detail', () => {
  let issue: ReturnType<typeof vi.spyOn>
  const detail = (user: Record<string, unknown>) =>
    vi.spyOn(usersApi, 'getUser').mockResolvedValue(ok({ user: { id: 'u1', fullName: 'Bashir Khan', status: 'ACTIVE', memberSince: '2026-01-01', ...user } }) as never)
  beforeEach(() => {
    issue = vi.spyOn(usersApi, 'addMemberContact').mockResolvedValue(ok({ claimId: 'c1', delivery: 'EMAIL', expiresAt: '2026-12-14T12:15:00.000Z' }) as never)
    vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [] }) as never)
    vi.spyOn(attendanceApi, 'getAttendance').mockResolvedValue(ok({ logs: [] }) as never)
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [] }) as never)
  })

  it('no-contact member: badge, note, claim state and the action; no email, no internal address', async () => {
    detail({ email: null, noContact: true, phone: '+923001112233', contactClaim: { state: 'PENDING' } })
    mount(<MemberDetailPage />)
    await screen.findByTestId('member-no-contact')
    expect(screen.getAllByTestId('no-contact-badge').length).toBeGreaterThan(0)
    expect(screen.getByTestId('contact-claim-state')).toHaveTextContent(/Waiting for the member to confirm/)
    expect(screen.getByRole('button', { name: /Add contact and give access/ })).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('no-contact.gymsera')
  })

  it('an ordinary member: email shown, no badge, no Add contact action', async () => {
    detail({ email: 'ali@example.com' })
    mount(<MemberDetailPage />)
    await screen.findByText('ali@example.com')
    expect(screen.queryByTestId('no-contact-badge')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add contact and give access/ })).not.toBeInTheDocument()
  })

  it('a member outside the staff member\'s scope (404 not_found) shows "Member not found"', async () => {
    vi.spyOn(usersApi, 'getUser').mockRejectedValue(apiError(404, 'not_found'))
    mount(<MemberDetailPage />)
    expect(await screen.findByText('Member not found')).toBeInTheDocument()
  })

  const openDialog = async () => {
    detail({ email: null, noContact: true })
    mount(<MemberDetailPage />)
    fireEvent.click(await screen.findByRole('button', { name: /Add contact and give access/ }))
    return screen.findByRole('dialog', { name: 'Add contact and give access' })
  }

  it('email delivery: sends the real email and says it was sent; no code is shown', async () => {
    const dialog = await openDialog()
    expect(within(dialog).getByRole('button', { name: 'Send code' })).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/Real email/), { target: { value: ' real@example.com ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send code' }))
    await waitFor(() => expect(issue).toHaveBeenCalledWith('u1', { email: 'real@example.com', delivery: 'EMAIL' }))
    expect(await within(dialog).findByTestId('claim-sent')).toBeInTheDocument()
    expect(within(dialog).queryByTestId('claim-code')).not.toBeInTheDocument()
  })

  it('printed delivery: the code is shown once, printable, and gone after closing; never logged', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const printSpy = vi.fn()
    window.print = printSpy
    issue.mockResolvedValue(ok({ claimId: 'c2', delivery: 'PRINTED', claimCode: '482913', expiresAt: '2026-12-14T12:15:00.000Z' }) as never)
    let dialog = await openDialog()
    fireEvent.change(within(dialog).getByLabelText(/Real email/), { target: { value: 'real@example.com' } })
    fireEvent.click(within(dialog).getByLabelText(/Print a one-time code/))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create printed code' }))
    expect(await within(dialog).findByTestId('claim-code')).toHaveTextContent('482913')
    expect(within(dialog).getByTestId('claim-print')).toHaveAttribute('data-receipt')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Print' }))
    expect(printSpy).toHaveBeenCalled()
    expect(document.body.classList.contains('printing-receipt')).toBe(false)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add contact and give access' })).not.toBeInTheDocument())
    expect(document.body.textContent).not.toContain('482913')
    // Reopened: a fresh form, no old code.
    fireEvent.click(screen.getByRole('button', { name: /Add contact and give access/ }))
    dialog = await screen.findByRole('dialog', { name: 'Add contact and give access' })
    expect(within(dialog).queryByTestId('claim-code')).not.toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Real email/)).toHaveValue('')
    expect(JSON.stringify(log.mock.calls)).not.toContain('482913')
  })

  const refused: [string, number, string, RegExp][] = [
    ['same gym', 409, 'contact_claim_same_gym', /can't be used for this member/],
    ['rate limited', 429, 'claim_rate_limited', /Too many codes/],
    ['email required', 422, 'email_required', /Enter the real email/],
    ['not found', 404, 'member_not_found', /not found, or you do not have access/],
    ['no permission', 403, 'permission_denied', /permission/],
  ]
  for (const [name, status, code, re] of refused) {
    it(`refused: ${name} is worded plainly and never says whether the email has an account`, async () => {
      issue.mockRejectedValue(apiError(status, code))
      const dialog = await openDialog()
      fireEvent.change(within(dialog).getByLabelText(/Real email/), { target: { value: 'real@example.com' } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send code' }))
      const alert = await within(dialog).findByRole('alert')
      expect(alert).toHaveTextContent(re)
      expect(alert.textContent).not.toMatch(/already|account/i)
      expect(within(dialog).getByRole('button', { name: 'Send code' })).toBeInTheDocument()
    })
  }
})

describe('NEW-424 other screens', () => {
  it('MemberEmailLine: address, badge, or nothing', () => {
    const { rerender } = render(<MemberEmailLine person={{ email: 'a@b.co' }} />)
    expect(screen.getByText('a@b.co')).toBeInTheDocument()
    rerender(<MemberEmailLine person={{ email: null, noContact: true }} />)
    expect(screen.getByTestId('no-contact-badge')).toBeInTheDocument()
    rerender(<MemberEmailLine person={{ email: INTERNAL, noContact: true }} />)
    expect(document.body.textContent).not.toContain('invalid')
    rerender(<MemberEmailLine person={{}} />)
    expect(screen.queryByTestId('no-contact-badge')).not.toBeInTheDocument()
  })

  it('Subscriptions: the list and the detail show the badge for a no-contact member', async () => {
    const sub = {
      id: 's9', userId: 'u9', branchId: 'branch-1', membershipPlanId: 'p1', status: 'PENDING', createdByRole: 'STAFF', newMemberRequest: true,
      startDate: '2026-12-08', endDate: '2027-01-08', user: { fullName: 'Hina Ali', email: null, noContact: true }, plan: { name: 'Monthly' },
    }
    vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [sub] }) as never)
    vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockResolvedValue(ok({ subscription: sub, payments: [], invoice: null, allowedActions: {} }) as never)
    mount(<SubscriptionsPage />)
    fireEvent.click(await screen.findByText('Hina Ali'))
    await screen.findByText('Subscription Detail')
    const dialog = screen.getByRole('dialog')
    expect(await within(dialog).findByTestId('no-contact-badge')).toBeInTheDocument()
    expect(screen.getAllByTestId('no-contact-badge').length).toBeGreaterThanOrEqual(2)
    expect(document.body.textContent).not.toContain('no-contact.gymsera')
  })

  it('Receipt: shows the member code, no email, and records the print', async () => {
    const mark = vi.spyOn(paymentsApi, 'markPrinted').mockResolvedValue(undefined)
    window.print = vi.fn()
    vi.spyOn(paymentsApi, 'getPayment').mockResolvedValue(ok({ payment: {
      id: 'abcdef12-0000', userId: 'u2', amount: 5000, currency: 'PKR', method: 'CASH', status: 'COMPLETED', businessDate: '2026-12-14',
      user: { fullName: 'Bashir Khan', email: null, noContact: true, memberCode: 'M-0042' },
    } }) as never)
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ReceiptDialog paymentId="abcdef12-0000" gymName="Iron Gym" branchName="Uptown" onClose={() => {}} />
      </QueryClientProvider>
    )
    const receipt = await screen.findByTestId('payment-receipt')
    expect(receipt).toHaveTextContent('Member code')
    expect(receipt).toHaveTextContent('M-0042')
    expect(receipt.textContent).not.toMatch(/@/)
    fireEvent.click(screen.getByRole('button', { name: 'Print' }))
    await waitFor(() => expect(mark).toHaveBeenCalledWith('abcdef12-0000'))
  })

  it('Receipt for an ordinary member has no member code row (as before)', async () => {
    vi.spyOn(paymentsApi, 'getPayment').mockResolvedValue(ok({ payment: {
      id: 'abcdef12-0001', userId: 'u1', amount: 5000, currency: 'PKR', method: 'CASH', status: 'COMPLETED', user: { fullName: 'Ali Raza', email: 'ali@example.com' },
    } }) as never)
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ReceiptDialog paymentId="abcdef12-0001" onClose={() => {}} />
      </QueryClientProvider>
    )
    expect(await screen.findByTestId('payment-receipt')).not.toHaveTextContent('Member code')
  })

  it('Payments: a no-contact member shows the badge, and a verified payment has Print receipt', async () => {
    const base = { userId: 'u2', branchId: 'branch-1', amount: 5000, currency: 'PKR', method: 'CASH', paymentFor: 'MEMBERSHIP', createdAt: '2026-12-14T08:00:00.000Z', user: { fullName: 'Bashir Khan', email: null, noContact: true } }
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [
      { ...base, id: 'p-done', status: 'COMPLETED' },
      { ...base, id: 'p-open', status: 'PENDING' },
    ] }) as never)
    mount(<PaymentsPage />)
    await screen.findAllByText('Bashir Khan')
    expect(screen.getAllByTestId('no-contact-badge')).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Print receipt' })).toHaveLength(1)
  })

  it('Invoices: a no-contact member shows the badge', async () => {
    vi.spyOn(invoicesApi, 'getInvoices').mockResolvedValue(ok({ invoices: [
      { id: 'i1', invoiceNo: 'INV-1', invoiceType: 'MEMBERSHIP', totalAmount: 5000, status: 'PAID', createdAt: '2026-12-14', user: { fullName: 'Bashir Khan', email: null, noContact: true } },
    ] }) as never)
    mount(<InvoicesPage />)
    await screen.findByText('Bashir Khan')
    expect(screen.getByTestId('no-contact-badge')).toBeInTheDocument()
  })
})
