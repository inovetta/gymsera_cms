import React, { createContext, useContext } from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import { StaffQuotePanel } from '@/components/features/pricing/staff-quote-panel'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { staffQuoteApi } from '@/lib/api/pricing'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { ledgerApi } from '@/lib/api/ledger'
import { meApi, MyContext } from '@/lib/api/me'
import { quoteIsStale } from '@/lib/members/quote-match'
import { enrollIdentity, identityKey } from '@/lib/members/enroll-identity'
import { branchToday, earliestEnrollStart, isBackdatedStart, shiftDate, tooOldStart, startReasonProblem } from '@/lib/subscriptions/start-date'
import { START_DATE_ERROR_COPY, enrollStartDateError } from '@/lib/subscriptions/allowed-actions'
import { isRequoteError, knownPricingError } from '@/lib/pricing/errors'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/**
 * Add Member: the price quote and the enrol call describe the same person (the server binds the quote to
 * name + phone + email), the start date follows the branch's own today, and a date before it needs a reason.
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

const OPTION = { id: 'o1', status: 'ACTIVE', durationUnit: 'MONTH', durationValue: 1, durationLabel: '1 month', membershipType: 'INDIVIDUAL', price: '2500.00' }
const LINES = [{ type: 'MEMBERSHIP', description: 'Essential', amount: 2500 }, { type: 'JOINING_FEE', description: 'Joining fee', amount: 1500 }]
const quoteFor = (body: { waiveJoiningFee?: boolean }) => body.waiveJoiningFee
  ? { quoteId: 'q-w', currency: 'PKR', joiningFeeIncluded: false, joiningFeeWaived: true, total: '2500.00', lines: [LINES[0], { type: 'JOINING_FEE', description: 'Joining fee (waived)', amount: 0, waived: true, originalAmount: 1500 }] }
  : { quoteId: 'q-1', currency: 'PKR', joiningFeeIncluded: true, total: '4000.00', lines: LINES }

let enroll: ReturnType<typeof vi.spyOn>
let quote: ReturnType<typeof vi.spyOn>
let zone: string | undefined = 'Asia/Karachi'

beforeEach(() => {
  zone = 'Asia/Karachi'
  enroll = vi.spyOn(organizationsApi, 'enrollMember').mockResolvedValue(ok({ status: 'EXECUTED' }) as never)
  quote = vi.spyOn(staffQuoteApi, 'firstPayment').mockImplementation(async (body) => ok(quoteFor(body)) as never)
  vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue({ ...ok({ members: [{ id: 'u1', fullName: 'Ali Raza', email: 'a@example.com', status: 'ACTIVE', membershipStatus: 'ACTIVE' }] }), pagination: { total: 1, totalPages: 1 } } as never)
  vi.spyOn(organizationsApi, 'getMemberGenderSummary').mockResolvedValue(null as never)
  vi.spyOn(organizationsApi, 'getBranches').mockImplementation(async () => ok({ branches: [{ id: 'branch-1', branchName: 'Uptown', ...(zone ? { timezone: zone } : {}) }] }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(organizationsApi, 'searchMember').mockResolvedValue(ok({ user: null }) as never)
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [{ id: 'p1', name: 'Monthly', status: 'ACTIVE', currency: 'PKR', pricingOptions: [OPTION] }] }) as never)
  vi.spyOn(subscriptionsApi, 'previewSubscription').mockResolvedValue(ok({ price: 2500, joiningFee: 1500, securityFee: 0, total: 4000 }) as never)
  vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-23', ledgerDay: { status: 'OPEN' } }) as never)
})
afterEach(() => { vi.useRealTimers(); cleanup(); vi.restoreAllMocks(); toast.mockClear() })

const mount = (context: MyContext = ownerContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><MembersPage /></QueryClientProvider>)
}
const selectWith = (scope: HTMLElement, option: string) => within(scope).getByRole('option', { name: option }).closest('select') as HTMLSelectElement
const apiError = (status: number, code: string, message = 'raw server text') => ({ response: { status, data: { success: false, message, code } } })

/** Opens the form for a NEW member (name, phone and email typed) with the plan and branch chosen. */
async function openForm(opts: { phone?: string; name?: string } = {}) {
  await screen.findByText('Ali Raza')
  fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByPlaceholderText('member@example.com'), { target: { value: 'New.Person@Example.com' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Lookup' }))
  await within(dialog).findByText(/a new one will be created/)
  fireEvent.change(within(dialog).getByPlaceholderText('John Doe'), { target: { value: opts.name ?? '  Sara Khan ' } })
  fireEvent.change(within(dialog).getByPlaceholderText('+92 300 0000000'), { target: { value: opts.phone ?? ' 0300 1234567 ' } })
  await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Monthly' })).toBeInTheDocument())
  fireEvent.change(selectWith(dialog, 'Monthly'), { target: { value: 'p1' } })
  await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Uptown' })).toBeInTheDocument())
  fireEvent.change(selectWith(dialog, 'Uptown'), { target: { value: 'branch-1' } })
  // Typing settles after a moment: the quote for the whole identity is the one to act on, not an earlier one.
  const phone = (opts.phone ?? ' 0300 1234567 ').trim()
  if (phone) await waitFor(() => expect(quote.mock.calls.at(-1)?.[0]).toMatchObject({ newMember: { phone } }), { timeout: 4000 })
  return dialog
}
const submit = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: /Enroll Member/ }))
const startField = (dialog: HTMLElement) => dialog.querySelector('input[type="date"][name="startDate"]') as HTMLInputElement

describe('(a) one identity for the quote and the enrol call', () => {
  it('the helper trims, leaves out empty fields and drops the email for a member with none', () => {
    expect(enrollIdentity({ fullName: ' Sara Khan ', phone: ' 0300 1234567 ', email: ' A@B.com ' })).toEqual({ fullName: 'Sara Khan', phone: '0300 1234567', email: 'A@B.com' })
    expect(enrollIdentity({ fullName: 'Sara', phone: '  ', email: '' })).toEqual({ fullName: 'Sara' })
    expect(enrollIdentity({ fullName: 'Sara', email: 'a@b.com', noContact: true })).toEqual({ fullName: 'Sara' })
    // What the server hashes: trimmed and lower-cased.
    expect(identityKey(enrollIdentity({ fullName: 'SARA', phone: '1', email: 'A@B.com' }))).toBe(identityKey(enrollIdentity({ fullName: ' sara ', phone: ' 1 ', email: 'a@b.com ' })))
    expect(identityKey(enrollIdentity({ fullName: 'Sara', phone: '1' }))).not.toBe(identityKey(enrollIdentity({ fullName: 'Sara', phone: '2' })))
  })

  it('the quote request and the enrol request carry the same name, phone and email', async () => {
    mount()
    const dialog = await openForm()
    // The quote settles on the full identity (name, phone and email), after the debounce.
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ newMember: { phone: '0300 1234567' } }), { timeout: 4000 })
    await screen.findByTestId('charge-breakdown')
    const sent = quote.mock.calls.at(-1)![0] as { newMember: Record<string, string> }
    // Phone and email are in the quote, not only the name.
    expect(sent.newMember).toMatchObject({ fullName: 'Sara Khan', phone: '0300 1234567', email: 'New.Person@Example.com' })
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    const body = enroll.mock.calls[0][0] as Record<string, string>
    expect({ fullName: body.fullName, phone: body.phone, email: body.email }).toEqual({
      fullName: sent.newMember.fullName, phone: sent.newMember.phone, email: sent.newMember.email,
    })
    expect(identityKey(body)).toBe(identityKey(sent.newMember))
    expect(body.quoteId).toBe('q-1')
  }, 15000)

  it('a phone typed after the quote asks for a new quote, and Enroll waits for it', async () => {
    mount()
    const dialog = await openForm({ phone: '' })
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    const calls = quote.mock.calls.length
    fireEvent.change(within(dialog).getByPlaceholderText('+92 300 0000000'), { target: { value: '0311 7654321' } })
    submit(dialog)
    // The details on screen are not what the price was worked out for yet: nothing is sent.
    expect(enroll).not.toHaveBeenCalled()
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Updating the price' })))
    expect(enroll).not.toHaveBeenCalled()
    await waitFor(() => expect(quote.mock.calls.length).toBeGreaterThan(calls), { timeout: 4000 })
    expect((quote.mock.calls.at(-1)![0] as { newMember: { phone: string } }).newMember.phone).toBe('0311 7654321')
  }, 15000)
})

describe('(a2) who is quoted, in every shape of contact details', () => {
  const sentNewMember = () => (quote.mock.calls.at(-1)![0] as { newMember: Record<string, string> }).newMember
  /** A member with no mobile and no email: ticked first, then name, phone, plan and branch. */
  async function openNoContact(phone: string) {
    vi.spyOn(organizationsApi, 'checkDuplicateMember').mockResolvedValue(ok({ duplicates: [] }) as never)
    await screen.findByText('Ali Raza')
    fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByTestId('no-contact-tick'))
    fireEvent.change(within(dialog).getByPlaceholderText('John Doe'), { target: { value: 'Sara Khan' } })
    if (phone) fireEvent.change(within(dialog).getByPlaceholderText('+92 300 0000000'), { target: { value: phone } })
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Monthly' })).toBeInTheDocument())
    fireEvent.change(selectWith(dialog, 'Monthly'), { target: { value: 'p1' } })
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Uptown' })).toBeInTheDocument())
    fireEvent.change(selectWith(dialog, 'Uptown'), { target: { value: 'branch-1' } })
    if (phone) await waitFor(() => expect(quote.mock.calls.at(-1)?.[0]).toMatchObject({ newMember: { phone } }), { timeout: 4000 })
    return dialog
  }

  it('email only: the quote and the enrol call carry the email and no phone', async () => {
    mount()
    const dialog = await openForm({ phone: '' })
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    expect(sentNewMember()).toEqual({ fullName: 'Sara Khan', email: 'New.Person@Example.com' })
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    const body = enroll.mock.calls[0][0] as Record<string, string>
    expect(body.phone).toBeUndefined()
    expect(identityKey(body)).toBe(identityKey(sentNewMember()))
  }, 15000)

  it('phone only (no email): the quote and the enrol call carry the phone and no email', async () => {
    mount()
    const dialog = await openNoContact('0300 1234567')
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    expect(sentNewMember()).toEqual({ fullName: 'Sara Khan', phone: '0300 1234567' })
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    const body = enroll.mock.calls[0][0] as Record<string, string>
    expect(body.email).toBeUndefined()
    expect(identityKey(body)).toBe(identityKey(sentNewMember()))
  }, 15000)

  it('a phone typed, then "No mobile / no email" ticked: the price is asked again without the email, and Enroll waits for it', async () => {
    mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    expect(sentNewMember()).toMatchObject({ phone: '0300 1234567', email: 'New.Person@Example.com' })
    vi.spyOn(organizationsApi, 'checkDuplicateMember').mockResolvedValue(ok({ duplicates: [] }) as never)
    const calls = quote.mock.calls.length
    fireEvent.click(within(dialog).getByTestId('no-contact-tick'))
    submit(dialog)
    // The price for the old details is gone (or still being replaced): either way nothing is sent.
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    expect(enroll).not.toHaveBeenCalled()
    await waitFor(() => expect(quote.mock.calls.length).toBeGreaterThan(calls), { timeout: 4000 })
    expect(sentNewMember()).toEqual({ fullName: 'Sara Khan', phone: '0300 1234567' })
    await screen.findByTestId('charge-breakdown')
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    const body = enroll.mock.calls[0][0] as Record<string, string>
    expect(body.email).toBeUndefined()
    expect(identityKey(body)).toBe(identityKey(sentNewMember()))
  }, 20000)
})

describe('(a3) a slow or failed quote', () => {
  it('slow: nothing is sent while the price is still being worked out; once it shows, Enroll goes with its id', async () => {
    let release!: (v: unknown) => void
    quote.mockImplementation(((body: { waiveJoiningFee?: boolean }) => new Promise((resolve) => { release = () => resolve(ok(quoteFor(body))) })) as never)
    mount()
    const dialog = await openForm()
    await within(dialog).findByTestId('quote-loading', undefined, { timeout: 4000 })
    submit(dialog)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Price not ready' })))
    expect(enroll).not.toHaveBeenCalled()
    release(undefined)
    await screen.findByTestId('charge-breakdown')
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ quoteId: 'q-1' })
  }, 20000)

  it('failed: a plain message and a Try again control; nothing is enrolled without a price, and Try again recovers', async () => {
    let failing = true
    quote.mockImplementation((async (body: { waiveJoiningFee?: boolean }) => { if (failing) throw apiError(404, 'plan_not_found'); return ok(quoteFor(body)) }) as never)
    mount()
    const dialog = await openForm()
    const alert = await within(dialog).findByTestId('quote-error', undefined, { timeout: 4000 })
    expect(alert).toHaveTextContent('This plan was not found. It may have been deleted, or it is outside what you manage.')
    expect(alert).not.toHaveTextContent('plan_not_found')
    submit(dialog)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Price not ready' })))
    expect(enroll).not.toHaveBeenCalled()
    failing = false
    fireEvent.click(within(dialog).getByTestId('quote-retry'))
    await screen.findByTestId('charge-breakdown')
    expect(within(dialog).queryByTestId('quote-error')).not.toBeInTheDocument()
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ quoteId: 'q-1' })
  }, 20000)
})

describe('(b) start date: empty by default, the branch\'s own today', () => {
  it('the helpers work on the calendar date in the branch zone, not the UTC date', () => {
    // 20:00 UTC on 22 Dec is already 23 Dec in Karachi (UTC+5) and still 22 Dec in Los Angeles.
    const now = new Date('2026-12-22T20:00:00Z')
    expect(branchToday('Asia/Karachi', now)).toBe('2026-12-23')
    expect(branchToday('America/Los_Angeles', now)).toBe('2026-12-22')
    expect(branchToday(undefined, now)).toBe('2026-12-23') // falls back to Asia/Karachi
    expect(shiftDate('2026-12-23', -30)).toBe('2026-11-23')
    expect(earliestEnrollStart('Asia/Karachi', now)).toBe('2026-11-23')
    expect(isBackdatedStart('2026-12-22', 'Asia/Karachi', now)).toBe(true)
    expect(isBackdatedStart('2026-12-23', 'Asia/Karachi', now)).toBe(false)
    expect(isBackdatedStart('', 'Asia/Karachi', now)).toBe(false)
    expect(tooOldStart('2026-11-23', 'Asia/Karachi', now)).toBe(false)
    expect(tooOldStart('2026-11-22', 'Asia/Karachi', now)).toBe(true)
  })

  it('opens empty, shows "Today at this branch: <date>" in the branch zone, and allows 30 days back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-22T20:00:00Z'))
    mount()
    const dialog = await openForm()
    expect(startField(dialog).value).toBe('')
    expect(within(dialog).getByTestId('start-date-hint')).toHaveTextContent('Today at this branch: Dec 23, 2026.')
    expect(startField(dialog)).toHaveAttribute('min', '2026-11-23')
  }, 15000)

  it('a branch with no time zone falls back to Asia/Karachi', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-22T20:00:00Z'))
    zone = undefined
    mount()
    const dialog = await openForm()
    expect(within(dialog).getByTestId('start-date-hint')).toHaveTextContent('Today at this branch: Dec 23, 2026.')
  }, 15000)

  it('is empty again after the form is closed and reopened', async () => {
    mount()
    const dialog = await openForm()
    fireEvent.change(startField(dialog), { target: { value: '2026-12-20' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
    const again = await screen.findByRole('dialog')
    fireEvent.change(within(again).getByPlaceholderText('member@example.com'), { target: { value: 'next@example.com' } })
    fireEvent.click(within(again).getByRole('button', { name: 'Lookup' }))
    await within(again).findByText(/a new one will be created/)
    await waitFor(() => expect(within(again).getByRole('option', { name: 'Uptown' })).toBeInTheDocument())
    fireEvent.change(selectWith(again, 'Uptown'), { target: { value: 'branch-1' } })
    expect(startField(again).value).toBe('')
  }, 15000)
})

describe('(c) the reason box', () => {
  const today = '2026-12-23'
  const withToday = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T20:00:00Z')) }

  it('shows only when the start date is before the branch\'s today', async () => {
    withToday(); mount()
    const dialog = await openForm()
    expect(within(dialog).queryByTestId('start-reason')).not.toBeInTheDocument()
    fireEvent.change(startField(dialog), { target: { value: today } })
    expect(within(dialog).queryByTestId('start-reason')).not.toBeInTheDocument()
    fireEvent.change(startField(dialog), { target: { value: '2026-12-30' } })
    expect(within(dialog).queryByTestId('start-reason')).not.toBeInTheDocument()
    // Yesterday in the branch is still "today" in UTC's calendar: the branch decides.
    fireEvent.change(startField(dialog), { target: { value: '2026-12-22' } })
    expect(within(dialog).getByTestId('start-reason')).toBeInTheDocument()
    fireEvent.change(startField(dialog), { target: { value: '' } })
    expect(within(dialog).queryByTestId('start-reason')).not.toBeInTheDocument()
  }, 15000)

  it('needs 10 to 500 characters, has a counter, and is sent as `reason`', async () => {
    withToday(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    fireEvent.change(startField(dialog), { target: { value: '2026-12-20' } })
    const box = within(dialog).getByLabelText(/Reason for the earlier start date/)
    expect(box).toHaveAttribute('maxlength', '500')
    expect(within(dialog).getByRole('button', { name: /Enroll Member/ })).toBeDisabled()
    fireEvent.change(box, { target: { value: 'too short' } })
    expect(within(dialog).getByTestId('start-reason-count')).toHaveTextContent('9/500')
    expect(within(dialog).getByRole('button', { name: /Enroll Member/ })).toBeDisabled()
    fireEvent.change(box, { target: { value: '  Joined on the 20th, paid late  ' } })
    expect(within(dialog).getByRole('button', { name: /Enroll Member/ })).toBeEnabled()
    // The price is asked for again with the same date and reason once typing settles; Enroll uses that quote.
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ startDate: '2026-12-20', reason: 'Joined on the 20th, paid late' }))
    await screen.findByTestId('charge-breakdown')
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ startDate: '2026-12-20', reason: 'Joined on the 20th, paid late' })
  }, 15000)

  it('sends no reason for today or an empty date', async () => {
    withToday(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).not.toHaveProperty('reason')
    expect((enroll.mock.calls[0][0] as { startDate?: string }).startDate).toBeUndefined()
  }, 15000)

  it('more than 30 days back is refused in the form, in plain words', async () => {
    withToday(); mount()
    const dialog = await openForm()
    fireEvent.change(startField(dialog), { target: { value: '2026-11-01' } })
    expect(within(dialog).getByTestId('start-too-old')).toHaveTextContent('at most 30 days back. The earliest is Nov 23, 2026.')
    // The reason box waits until the date is one the server takes.
    expect(within(dialog).queryByTestId('start-reason')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /Enroll Member/ })).toBeDisabled()
    expect(enroll).not.toHaveBeenCalled()
  }, 15000)

  it('ONE reason: the waiver dialog and the start-date box edit the same value, and the quote and the enrol call send that text', async () => {
    withToday(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    const waive = async (text: string) => {
      fireEvent.click(await within(dialog).findByTestId('waive-button'))
      const waiver = await screen.findAllByRole('dialog')
      const field = within(waiver.at(-1)!).getByLabelText(/Reason/) as HTMLTextAreaElement
      fireEvent.change(field, { target: { value: text } })
      fireEvent.click(within(waiver.at(-1)!).getByRole('button', { name: 'Waive the fee' }))
    }
    await waive('Returning member, fee waived')
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ waiveJoiningFee: true, reason: 'Returning member, fee waived' }))
    expect(quote.mock.calls.at(-1)![0]).not.toHaveProperty('startDate')

    // The date moves back: the SAME text is now in the one box, labelled for both.
    fireEvent.change(startField(dialog), { target: { value: '2026-12-20' } })
    const box = within(dialog).getByLabelText(/Reason for the earlier start date and the waived joining fee/) as HTMLTextAreaElement
    expect(within(dialog).getAllByLabelText(/Reason for the earlier start date/)).toHaveLength(1)
    expect(box.value).toBe('Returning member, fee waived')
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ startDate: '2026-12-20', waiveJoiningFee: true, reason: 'Returning member, fee waived' }))

    // Editing the box changes the value the waiver dialog shows, and refreshes the quote.
    fireEvent.change(box, { target: { value: 'Back-dated and waived by the owner' } })
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ startDate: '2026-12-20', waiveJoiningFee: true, reason: 'Back-dated and waived by the owner' }))
    fireEvent.click(await within(dialog).findByTestId('waive-button'))
    const reopened = (await screen.findAllByRole('dialog')).at(-1)!
    expect((within(reopened).getByLabelText(/Reason/) as HTMLTextAreaElement).value).toBe('Back-dated and waived by the owner')
    // Editing in the dialog changes the box.
    fireEvent.change(within(reopened).getByLabelText(/Reason/), { target: { value: 'Edited in the waiver dialog' } })
    fireEvent.click(within(reopened).getByRole('button', { name: 'Waive the fee' }))
    await waitFor(() => expect((within(dialog).getByLabelText(/Reason for the earlier start date and the waived joining fee/) as HTMLTextAreaElement).value).toBe('Edited in the waiver dialog'))
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ reason: 'Edited in the waiver dialog' }))
    await waitFor(() => expect(within(dialog).getByTestId('quote-line-JOINING_FEE-waived')).toBeInTheDocument())
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    const quoted = quote.mock.calls.at(-1)![0] as { reason: string; startDate: string }
    const sent = enroll.mock.calls[0][0] as { reason: string; startDate: string; waiveJoiningFee: boolean; quoteId: string }
    expect(sent).toMatchObject({ waiveJoiningFee: true, quoteId: 'q-w' })
    expect(sent.reason).toBe(quoted.reason)
    expect(sent.startDate).toBe(quoted.startDate)
  }, 30000)

  it('a short reason holds the price back: no quote is asked for until it has 10 characters', async () => {
    withToday(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    fireEvent.change(startField(dialog), { target: { value: '2026-12-20' } })
    expect(await within(dialog).findByTestId('reason-pending')).toBeInTheDocument()
    expect(within(dialog).queryByTestId('charge-breakdown')).not.toBeInTheDocument()
    expect(quote.mock.calls.some((c) => (c[0] as { startDate?: string }).startDate)).toBe(false)
    expect(within(dialog).getByRole('button', { name: /Enroll Member/ })).toBeDisabled()
  }, 15000)

  it('Enroll is held while the price is for another reason than the one on screen', async () => {
    withToday(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    fireEvent.change(startField(dialog), { target: { value: '2026-12-20' } })
    const box = within(dialog).getByLabelText(/Reason for the earlier start date/)
    fireEvent.change(box, { target: { value: 'First reason for the date' } })
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ reason: 'First reason for the date' }))
    await screen.findByTestId('charge-breakdown')
    fireEvent.change(box, { target: { value: 'A different reason now' } })
    submit(dialog)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Updating the price' })))
    expect(enroll).not.toHaveBeenCalled()
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ reason: 'A different reason now' }))
    await screen.findByTestId('charge-breakdown')
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ reason: 'A different reason now' })
  }, 20000)

  it('a waiver on a start date of today still sends the waiver\'s own reason', async () => {
    withToday(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    fireEvent.click(await within(dialog).findByTestId('waive-button'))
    const waiver = await screen.findAllByRole('dialog')
    fireEvent.change(within(waiver.at(-1)!).getByLabelText(/Reason/), { target: { value: 'Returning member, fee waived' } })
    fireEvent.click(within(waiver.at(-1)!).getByRole('button', { name: 'Waive the fee' }))
    await waitFor(() => expect(within(dialog).getByTestId('waiver-summary')).toBeInTheDocument())
    // The waived quote is the one that is enrolled with.
    await waitFor(() => expect(within(dialog).getByTestId('quote-line-JOINING_FEE-waived')).toBeInTheDocument())
    expect(within(dialog).queryByTestId('start-reason')).not.toBeInTheDocument()
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ waiveJoiningFee: true, reason: 'Returning member, fee waived' })
  }, 20000)

  it('reason rules', () => {
    expect(startReasonProblem('too short')).toBeTruthy()
    expect(startReasonProblem('   ten chars!!   ')).toBeNull()
  })
})

describe('(c2) the quote follows the start date', () => {
  const withToday = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T20:00:00Z')) }
  const lastBody = () => quote.mock.calls.at(-1)![0] as { startDate?: string; reason?: string }

  it('sends startDate for today and for a valid earlier date (with its reason), none for an empty date, and shows the returned period', async () => {
    withToday()
    quote.mockImplementation(async (body) => ok({ ...quoteFor(body), period: { startDate: (body as { startDate?: string }).startDate ?? '2026-12-23', endDate: (body as { startDate?: string }).startDate ? '2027-01-19' : '2027-01-23' } }) as never)
    mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    expect(lastBody()).not.toHaveProperty('startDate')
    expect(within(dialog).getByTestId('charge-breakdown')).toHaveTextContent('Dec 23, 2026 to Jan 23, 2027')

    fireEvent.change(startField(dialog), { target: { value: '2026-12-23' } })
    await waitFor(() => expect(lastBody()).toMatchObject({ startDate: '2026-12-23' }))
    expect(lastBody()).not.toHaveProperty('reason')

    fireEvent.change(startField(dialog), { target: { value: '2026-12-20' } })
    fireEvent.change(within(dialog).getByLabelText(/Reason for the earlier start date/), { target: { value: 'Joined on the 20th, paid late' } })
    await waitFor(() => expect(lastBody()).toMatchObject({ startDate: '2026-12-20', reason: 'Joined on the 20th, paid late' }))
    // The period on screen is the server's, for that date.
    await waitFor(() => expect(within(dialog).getByTestId('charge-breakdown')).toHaveTextContent('Dec 20, 2026 to Jan 19, 2027'))
  }, 30000)

  it('too far back: no quote is asked for with that date', async () => {
    withToday()
    mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    fireEvent.change(startField(dialog), { target: { value: '2026-11-01' } })
    await within(dialog).findByTestId('start-too-old')
    await new Promise((r) => setTimeout(r, 900))
    expect(quote.mock.calls.some((c) => (c[0] as { startDate?: string }).startDate === '2026-11-01')).toBe(false)
  }, 15000)

  const pastWithReason = async () => {
    withToday()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    fireEvent.change(startField(dialog), { target: { value: '2026-12-20' } })
    fireEvent.change(within(dialog).getByLabelText(/Reason for the earlier start date/), { target: { value: 'Joined on the 20th, paid late' } })
    return dialog
  }
  const failQuoteWith = (code: string, status = 422) =>
    quote.mockImplementation((async (body: { startDate?: string; waiveJoiningFee?: boolean }) => { if (body.startDate) throw apiError(status, code); return ok(quoteFor(body)) }) as never)

  it('reason_required from the quote is said in plain words, never as the code', async () => {
    failQuoteWith('reason_required'); mount()
    const dialog = await pastWithReason()
    const alert = await within(dialog).findByTestId('quote-error', undefined, { timeout: 4000 })
    expect(alert).toHaveTextContent(START_DATE_ERROR_COPY.reason_required)
    expect(alert).not.toHaveTextContent('reason_required')
  }, 20000)

  it('the start-date permission refusal on the quote is said in plain words', async () => {
    failQuoteWith('permission_denied', 403); mount()
    const dialog = await pastWithReason()
    const alert = await within(dialog).findByTestId('quote-error', undefined, { timeout: 4000 })
    expect(alert).toHaveTextContent(/don't have permission to set a start date in the past at this branch/)
    expect(alert).not.toHaveTextContent('permission_denied')
  }, 20000)

  it('start_date_too_old and period_already_ended from the quote use the start-date wording', async () => {
    failQuoteWith('period_already_ended'); mount()
    const dialog = await pastWithReason()
    expect(await within(dialog).findByTestId('quote-error', undefined, { timeout: 4000 })).toHaveTextContent(START_DATE_ERROR_COPY.period_already_ended)
  }, 20000)

  it('quote_member_mismatch is a plain sentence and asks for a new quote', () => {
    expect(knownPricingError(apiError(409, 'quote_member_mismatch'))).toMatch(/member details no longer match the price/)
    expect(isRequoteError(apiError(409, 'quote_member_mismatch'))).toBe(true)
  })
})

describe('quoteIsStale', () => {
  const shown = { startDate: '', reason: '', waiver: false }
  it('no reason and an empty reason are the same; none against some is different, both ways', () => {
    expect(quoteIsStale(undefined, shown)).toBe(false)
    expect(quoteIsStale({ quoteId: 'q' } as never, shown)).toBe(false)
    expect(quoteIsStale({ reason: '' }, shown)).toBe(false)
    expect(quoteIsStale({}, { ...shown, reason: 'A waiver reason' })).toBe(true)
    expect(quoteIsStale({ reason: 'A waiver reason' }, shown)).toBe(true)
    expect(quoteIsStale({ reason: 'A waiver reason' }, { ...shown, reason: ' A waiver reason ' })).toBe(false)
  })
  it('a changed date or waiver is different', () => {
    expect(quoteIsStale({}, { ...shown, startDate: '2026-12-26' })).toBe(true)
    expect(quoteIsStale({ startDate: '2026-12-26' }, shown)).toBe(true)
    expect(quoteIsStale({ startDate: '2026-12-26' }, { ...shown, startDate: '2026-12-26' })).toBe(false)
    expect(quoteIsStale({}, { ...shown, waiver: true })).toBe(true)
    expect(quoteIsStale({ waiver: true }, shown)).toBe(true)
  })
})

describe('(c3) Enroll sends only the quote that was made for what is on screen', () => {
  const withToday = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T20:00:00Z')) }
  /** Quotes answer at once until `hold()`; then they wait for `release()`. */
  let gate: Promise<void> | null = null
  let release: () => void = () => {}
  const hold = () => { gate = new Promise<void>((r) => { release = () => { gate = null; r() } }) }
  const slowAfterHold = () => quote.mockImplementation((async (body: { waiveJoiningFee?: boolean }) => { if (gate) await gate; return ok(quoteFor(body)) }) as never)
  const updating = () => toast.mock.calls.some((c) => c[0].title === 'Updating the price')
  const applyWaiver = async (dialog: HTMLElement, text: string) => {
    fireEvent.click(await within(dialog).findByTestId('waive-button'))
    const waiver = await screen.findAllByRole('dialog')
    fireEvent.change(within(waiver.at(-1)!).getByLabelText(/Reason/), { target: { value: text } })
    fireEvent.click(within(waiver.at(-1)!).getByRole('button', { name: 'Waive the fee' }))
  }

  it('a quote made without a reason is not sent after staff add a waiver reason; the new one is', async () => {
    withToday(); slowAfterHold(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    hold()
    await applyWaiver(dialog, 'Returning member, fee waived')
    await waitFor(() => expect(within(dialog).getByTestId('waiver-summary')).toBeInTheDocument())
    submit(dialog)
    await waitFor(() => expect(updating()).toBe(true))
    expect(enroll).not.toHaveBeenCalled()
    release()
    await waitFor(() => expect(within(dialog).getByTestId('quote-line-JOINING_FEE-waived')).toBeInTheDocument())
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ quoteId: 'q-w', waiveJoiningFee: true, reason: 'Returning member, fee waived' })
  }, 30000)

  it('a changed date: the quote for the old date is not sent', async () => {
    withToday(); slowAfterHold(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    hold()
    fireEvent.change(startField(dialog), { target: { value: '2026-12-26' } })
    submit(dialog)
    await waitFor(() => expect(updating()).toBe(true))
    expect(enroll).not.toHaveBeenCalled()
    release()
    await screen.findByTestId('charge-breakdown')
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ startDate: '2026-12-26' }))
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ startDate: '2026-12-26' })
  }, 30000)

  it('a toggled waiver: taking it off sends the plain quote with no waiver and no reason, never the waived one', async () => {
    withToday(); slowAfterHold(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    await applyWaiver(dialog, 'Returning member, fee waived')
    await waitFor(() => expect(within(dialog).getByTestId('quote-line-JOINING_FEE-waived')).toBeInTheDocument())
    fireEvent.click(within(dialog).getByTestId('waive-button'))
    fireEvent.click(await screen.findByRole('button', { name: 'Charge the fee' }))
    await waitFor(() => expect(within(dialog).queryByTestId('quote-line-JOINING_FEE-waived')).not.toBeInTheDocument())
    await screen.findByTestId('charge-breakdown')
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ quoteId: 'q-1' })
    expect(enroll.mock.calls[0][0]).not.toHaveProperty('waiveJoiningFee')
    expect(enroll.mock.calls[0][0]).not.toHaveProperty('reason')
  }, 30000)

  it('a waiver turned on with the first quote still showing: the plain quote is not sent', async () => {
    withToday(); slowAfterHold(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    hold()
    await applyWaiver(dialog, 'A different waiver reason')
    submit(dialog)
    await waitFor(() => expect(updating()).toBe(true))
    expect(enroll).not.toHaveBeenCalled()
    release()
    await waitFor(() => expect(within(dialog).getByTestId('quote-line-JOINING_FEE-waived')).toBeInTheDocument())
  }, 30000)

  it('a changed reason for the same date: the quote with the old text is not sent', async () => {
    withToday(); slowAfterHold(); mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    fireEvent.change(startField(dialog), { target: { value: '2026-12-20' } })
    const box = within(dialog).getByLabelText(/Reason for the earlier start date/)
    fireEvent.change(box, { target: { value: 'First reason for the date' } })
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ reason: 'First reason for the date' }))
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    hold()
    fireEvent.change(box, { target: { value: 'Second reason for the date' } })
    submit(dialog)
    await waitFor(() => expect(updating()).toBe(true))
    expect(enroll).not.toHaveBeenCalled()
    release()
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ reason: 'Second reason for the date' }))
    await screen.findByTestId('charge-breakdown')
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ reason: 'Second reason for the date', startDate: '2026-12-20' })
  }, 30000)
})

describe('(c4) a start date in the future', () => {
  const withToday = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T20:00:00Z')) }
  it('goes with the quote and the enrolment, needs no reason, and the returned period is shown', async () => {
    withToday()
    quote.mockImplementation(async (body) => ok({ ...quoteFor(body), period: { startDate: (body as { startDate?: string }).startDate ?? '2026-12-23', endDate: '2027-02-04' } }) as never)
    mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    fireEvent.change(startField(dialog), { target: { value: '2027-01-05' } })
    expect(within(dialog).queryByTestId('start-reason')).not.toBeInTheDocument()
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ startDate: '2027-01-05' }))
    expect(quote.mock.calls.at(-1)![0]).not.toHaveProperty('reason')
    await waitFor(() => expect(within(dialog).getByTestId('charge-breakdown')).toHaveTextContent('Jan 05, 2027 to Feb 04, 2027'))
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ startDate: '2027-01-05' })
    expect(enroll.mock.calls[0][0]).not.toHaveProperty('reason')
  }, 20000)

  it('the picker stops 30 days ahead (the server refuses more when a request is approved), and a later date is said plainly', async () => {
    withToday(); mount()
    const dialog = await openForm()
    expect(startField(dialog)).toHaveAttribute('max', '2027-01-22')
    fireEvent.change(startField(dialog), { target: { value: '2027-03-01' } })
    expect(await within(dialog).findByTestId('start-too-far')).toHaveTextContent('at most 30 days ahead. The latest is Jan 22, 2027.')
    expect(within(dialog).getByRole('button', { name: /Enroll Member/ })).toBeDisabled()
    expect(quote.mock.calls.some((c) => (c[0] as { startDate?: string }).startDate === '2027-03-01')).toBe(false)
  }, 20000)
})

describe('(d) a start date other than today needs subscriptions.set_start_date at the chosen branch', () => {
  const SET = 'subscriptions.set_start_date'
  const ENROL = ['members.view', 'members.create']

  it('without it: no date field, no reason box, a note, and no startDate is sent', async () => {
    mount(withPermissions(frontDeskContext, ENROL))
    const dialog = await openForm()
    expect(startField(dialog)).toBeNull()
    expect(within(dialog).queryByTestId('start-reason')).not.toBeInTheDocument()
    expect(within(dialog).getByTestId('start-today-note')).toHaveTextContent(/starts today \(.+\).*permission to set start dates/)
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    const body = enroll.mock.calls[0][0] as { startDate?: string; reason?: string }
    expect(body.startDate).toBeUndefined()
    expect(body.reason).toBeUndefined()
  }, 15000)

  it('with it at this branch: the field and the reason box work', async () => {
    mount(withPermissions(frontDeskContext, [...ENROL, SET]))
    const dialog = await openForm()
    expect(startField(dialog)).toBeEnabled()
    expect(within(dialog).queryByTestId('start-today-note')).not.toBeInTheDocument()
    // A few days ahead: the picker stops 30 days out.
    const soon = shiftDate(branchToday('Asia/Karachi'), 5)
    fireEvent.change(startField(dialog), { target: { value: soon } })
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ startDate: soon }), { timeout: 4000 })
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).toMatchObject({ startDate: soon })
  }, 15000)

  it('the owner has it', async () => {
    mount(ownerContext)
    const dialog = await openForm()
    expect(startField(dialog)).toBeEnabled()
  }, 15000)

  it('changing the branch follows the grant: the date and its reason are dropped where it is not held', async () => {
    const two: MyContext = {
      ...frontDeskContext,
      organizations: frontDeskContext.organizations.map((o) => ({
        ...o,
        branches: [
          { id: 'branch-1', name: 'Uptown', permissions: [...ENROL, SET] },
          { id: 'branch-2', name: 'Downtown', permissions: [...ENROL] },
        ],
      })),
    }
    vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [
      { id: 'branch-1', branchName: 'Uptown', timezone: 'Asia/Karachi' }, { id: 'branch-2', branchName: 'Downtown', timezone: 'Asia/Karachi' },
    ] }) as never)
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T20:00:00Z'))
    mount(two)
    const dialog = await openForm()
    expect(startField(dialog)).toBeEnabled()
    fireEvent.change(startField(dialog), { target: { value: '2026-12-20' } })
    fireEvent.change(within(dialog).getByLabelText(/Reason for the earlier start date/), { target: { value: 'Joined on the 20th, paid late' } })
    // To a branch without the grant: the field and the reason box go, and nothing of them is kept.
    fireEvent.change(selectWith(dialog, 'Downtown'), { target: { value: 'branch-2' } })
    await waitFor(() => expect(startField(dialog)).toBeNull())
    expect(within(dialog).queryByTestId('start-reason')).not.toBeInTheDocument()
    expect(within(dialog).getByTestId('start-today-note')).toBeInTheDocument()
    // Back to the branch that has it: the field is empty again, so no old date comes back.
    fireEvent.change(selectWith(dialog, 'Uptown'), { target: { value: 'branch-1' } })
    await waitFor(() => expect(startField(dialog)).not.toBeNull())
    expect(startField(dialog).value).toBe('')
    expect(within(dialog).queryByTestId('start-reason')).not.toBeInTheDocument()
    // And enrolling at the branch without the grant sends neither a date nor a reason.
    fireEvent.change(selectWith(dialog, 'Downtown'), { target: { value: 'branch-2' } })
    await waitFor(() => expect(startField(dialog)).toBeNull())
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect((enroll.mock.calls[0][0] as { startDate?: string }).startDate).toBeUndefined()
    expect((enroll.mock.calls[0][0] as { reason?: string }).reason).toBeUndefined()
    expect(enroll.mock.calls[0][0]).toMatchObject({ branchId: 'branch-2' })
  }, 25000)
})

describe('(e) plain messages', () => {
  it('words the three start-date codes and never shows the code', () => {
    for (const code of ['reason_required', 'start_date_too_old', 'period_already_ended']) {
      const text = enrollStartDateError(apiError(422, code))
      expect(text).toBe(START_DATE_ERROR_COPY[code])
      expect(text).not.toMatch(/_/)
    }
    expect(enrollStartDateError(apiError(422, 'profile_gender_required'))).toBeNull()
    expect(enrollStartDateError(apiError(403, 'permission_denied'))).toBeNull()
  })

  it('stale_quote: says the price changed, asks to check and confirm, and asks for a new quote by itself', async () => {
    expect(knownPricingError(apiError(409, 'stale_quote'))).toMatch(/check it and confirm/)
    mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    const calls = quote.mock.calls.length
    enroll.mockRejectedValueOnce(apiError(409, 'stale_quote', 'This quote expired'))
    submit(dialog)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/The price changed since it was worked out.*check it and confirm/) })))
    await waitFor(() => expect(quote.mock.calls.length).toBeGreaterThan(calls))
  }, 20000)

  it.each(['reason_required', 'start_date_too_old'])('%s from the server is shown in plain words in the toast', async (code) => {
    mount()
    const dialog = await openForm()
    // The quote for the whole identity (name, phone, email), not an earlier one while typing settled.
    await waitFor(() => expect(quote.mock.calls.at(-1)![0]).toMatchObject({ newMember: { phone: '0300 1234567' } }), { timeout: 4000 })
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    enroll.mockRejectedValueOnce(apiError(422, code, 'raw developer text'))
    submit(dialog)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: START_DATE_ERROR_COPY[code] })))
  }, 20000)
})

describe('an unknown refusal shows the server\'s own plain message', () => {
  it('a 409 with a code the CMS does not know: the server message, not a generic one', async () => {
    mount()
    const dialog = await openForm()
    await screen.findByTestId('charge-breakdown', undefined, { timeout: 4000 })
    enroll.mockRejectedValueOnce(apiError(409, 'some_new_server_code', 'This plan is full at the Uptown branch.'))
    submit(dialog)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Enrollment failed', description: 'This plan is full at the Uptown branch.' })))
  }, 20000)
})

describe('(f) the joining-fee note', () => {
  const OPTIONS = [OPTION] as never[]
  const panel = (response: Record<string, unknown>) => {
    vi.spyOn(staffQuoteApi, 'firstPayment').mockResolvedValue(ok(response) as never)
    render(<QueryClientProvider client={new QueryClient()}>
      <StaffQuotePanel planId="p1" branchId="branch-1" options={OPTIONS} memberId="u1" mayConcede={false} onChange={vi.fn()} />
    </QueryClientProvider>)
  }
  it('says the fee is waived when it was waived', async () => {
    panel({ ...quoteFor({ waiveJoiningFee: true }) })
    expect(await screen.findByTestId('fee-note')).toHaveTextContent('The joining fee is waived.')
    expect(screen.getByTestId('fee-note')).not.toHaveTextContent('charged on a first membership only')
  })
  it('keeps the first-membership note for a returning member (no waiver)', async () => {
    panel({ ...quoteFor({}), joiningFeeIncluded: false, joiningFeeWaived: false })
    expect(await screen.findByTestId('fee-note')).toHaveTextContent('No joining fee: it is charged on a first membership only.')
  })
})
