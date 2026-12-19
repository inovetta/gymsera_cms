import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AddMemberDialog, PrepareDeskMemberDialog, RemoveMemberDialog } from '@/components/features/family/roster-dialogs'
import { actionsApi } from '@/lib/pricing/approval-tier'
import { familyApi, type FamilyMemberRow, type FamilySummary } from '@/lib/api/family'
import { ok } from '../fixtures/team'

/** NEW-434 at c51fa82: contactless, add-quote/add and remove are real routes; the bodies are the contract's. */
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const family: FamilySummary = { id: 'fam-1', state: 'ACTIVE', branchId: 'branch-1', planName: 'Family', primarySubscriptionId: 'sub-1' }
const members: FamilyMemberRow[] = [
  { familyMemberId: 'm1', slotNumber: 1, state: 'ACTIVE', displayName: 'Sara' },
  { familyMemberId: 'm2', slotNumber: 2, state: 'ACCEPTED', displayName: 'Ali' },
  { familyMemberId: 'm3', slotNumber: 3, state: 'DESK_CONSENTED', displayName: 'Nana' },
]
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{ui}</QueryClientProvider>)
const quote = (over = {}) => ok({ familyId: 'fam-1', quoteId: 'q-1', expiresAt: 'x', member: { familyMemberId: 'm2', slotNumber: 2, displayName: 'Ali', relationship: 'CHILD' }, lines: [], amountDelta: 500, total: 500, currency: 'PKR', allowedActions: { apply: { allowed: true, reasonCode: null }, request: { allowed: false, reasonCode: 'permission_denied' } }, ...over })

describe('Add a member', () => {
  it('quotes an existing person by verified email and slot (never a user id), then applies directly', async () => {
    const addQuote = vi.spyOn(familyApi, 'addQuote').mockResolvedValue(quote() as never)
    const add = vi.spyOn(familyApi, 'add').mockResolvedValue({ status: 200, data: ok({ familyId: 'fam-1', state: 'ACTIVE' }) } as never)
    const onDone = vi.fn()
    wrap(<AddMemberDialog family={family} members={members} onClose={vi.fn()} onDone={onDone} />)
    expect(screen.getByTestId('add-slot-hint')).toHaveTextContent('place 2')
    fireEvent.change(screen.getByLabelText(/Verified email/), { target: { value: 'ali@example.com' } })
    fireEvent.change(screen.getByLabelText(/Relationship/), { target: { value: 'CHILD' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show price' }))
    await waitFor(() => expect(addQuote).toHaveBeenCalled())
    expect(addQuote).toHaveBeenCalledWith('fam-1', { identityType: 'EXISTING_USER', slotNumber: 2, email: 'ali@example.com', relationship: 'CHILD' })
    expect(JSON.stringify(addQuote.mock.calls[0])).not.toContain('userId')
    expect(await screen.findByTestId('amount-delta')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add to family' }))
    await waitFor(() => expect(add).toHaveBeenCalledWith('fam-1', { quoteId: 'q-1', idempotencyKey: expect.any(String) }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ pending: false, summary: null, requestId: null, bankInstructions: null }))
  })

  it('a desk-consented person is quoted with the stored consent shape and no contact fields', async () => {
    const addQuote = vi.spyOn(familyApi, 'addQuote').mockResolvedValue(quote() as never)
    wrap(<AddMemberDialog family={family} members={members} onClose={vi.fn()} onDone={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Who'), { target: { value: 'CONTACTLESS' } })
    expect(screen.getByTestId('add-slot-hint')).toHaveTextContent('place 3')
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'Nana Khan' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.change(screen.getByLabelText(/Consent note/), { target: { value: 'Here at the desk today' } })
    fireEvent.change(screen.getByLabelText(/Relationship/), { target: { value: 'PARENT' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show price' }))
    await waitFor(() => expect(addQuote).toHaveBeenCalled())
    expect(addQuote).toHaveBeenCalledWith('fam-1', {
      identityType: 'CONTACTLESS', slotNumber: 3, relationship: 'PARENT',
      contactlessMember: { fullName: 'Nana Khan', noContact: true }, deskConsent: { confirmed: true, note: 'Here at the desk today' },
    })
  })

  it('when the quote only allows a request, it goes to /actions/members.create and reads the 202', async () => {
    vi.spyOn(familyApi, 'addQuote').mockResolvedValue(quote({ allowedActions: { apply: { allowed: false, reasonCode: 'permission_denied' }, request: { allowed: true, reasonCode: null } } }) as never)
    const add = vi.spyOn(familyApi, 'add')
    const requestAdd = vi.spyOn(familyApi, 'requestAdd').mockResolvedValue({ status: 202, data: { status: 'PENDING', requestId: 'req-1' } } as never)
    const onDone = vi.fn()
    wrap(<AddMemberDialog family={family} members={members} onClose={vi.fn()} onDone={onDone} />)
    fireEvent.change(screen.getByLabelText(/Verified email/), { target: { value: 'ali@example.com' } })
    fireEvent.change(screen.getByLabelText(/Relationship/), { target: { value: 'CHILD' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show price' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add to family' }))
    await waitFor(() => expect(requestAdd).toHaveBeenCalledWith('branch-1', 'q-1', expect.any(String)))
    expect(add).not.toHaveBeenCalled()
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ pending: true, requestId: 'req-1' })))
  })

  it('a not-ready answer says who has not accepted', async () => {
    vi.spyOn(familyApi, 'addQuote').mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { success: false, code: 'family_members_not_ready', error: { code: 'family_members_not_ready', details: { familyId: 'fam-1', slots: [{ slotNumber: 2, state: 'INVITED' }] } } } } })
    wrap(<AddMemberDialog family={family} members={members} onClose={vi.fn()} onDone={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Verified email/), { target: { value: 'ali@example.com' } })
    fireEvent.change(screen.getByLabelText(/Relationship/), { target: { value: 'CHILD' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show price' }))
    expect(await screen.findByTestId('preview-error')).toHaveTextContent('have not accepted')
  })
})

describe('Prepare a desk member', () => {
  const tier = (t: 'DIRECT' | 'REQUEST') => vi.spyOn(actionsApi, 'available').mockResolvedValue(ok({ actions: [{ actionKey: 'members.create', tier: t }] }) as never)
  const fill = () => {
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'Kid One' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.change(screen.getByLabelText(/Consent note/), { target: { value: 'Parent present at desk' } })
    fireEvent.change(screen.getByLabelText(/Relationship/), { target: { value: 'CHILD' } })
  }

  it('request tier: posts to /actions/members.create and hands back the request id', async () => {
    tier('REQUEST')
    const direct = vi.spyOn(familyApi, 'contactless')
    const req = vi.spyOn(familyApi, 'requestContactless').mockResolvedValue({ status: 202, data: { status: 'PENDING', requestId: 'req-77' } } as never)
    const onDone = vi.fn()
    wrap(<PrepareDeskMemberDialog family={family} members={members} onClose={vi.fn()} onDone={onDone} />)
    fill()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save consent' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Save consent' }))
    await waitFor(() => expect(req).toHaveBeenCalledWith('branch-1', 'fam-1', expect.objectContaining({ slotNumber: 4 }), expect.any(String)))
    expect(direct).not.toHaveBeenCalled()
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ pending: true, summary: null, requestId: 'req-77', bankInstructions: null }))
  })

  it('a repeat for a taken slot says so in words and reloads the roster', async () => {
    tier('DIRECT')
    vi.spyOn(familyApi, 'contactless').mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { success: false, code: 'family_slot_occupied', error: { code: 'family_slot_occupied' } } } })
    const onStale = vi.fn()
    const onDone = vi.fn()
    wrap(<PrepareDeskMemberDialog family={family} members={members} onClose={vi.fn()} onDone={onDone} onStale={onStale} />)
    fill()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save consent' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Save consent' }))
    expect(await screen.findByTestId('prepare-error')).toHaveTextContent('This slot already has a member. Refresh the family.')
    expect(onStale).toHaveBeenCalledTimes(1)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('posts the contactless body to the real route with the first free place', async () => {
    tier('DIRECT')
    const contactless = vi.spyOn(familyApi, 'contactless').mockResolvedValue(ok({ familyMemberId: 'm9', memberId: 'u9', slotNumber: 4, state: 'DESK_CONSENTED' }) as never)
    const onDone = vi.fn()
    wrap(<PrepareDeskMemberDialog family={family} members={members} onClose={vi.fn()} onDone={onDone} />)
    expect(screen.getByLabelText(/^Place/)).toHaveValue(4)
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'Kid One' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.change(screen.getByLabelText(/Consent note/), { target: { value: 'Parent present at desk' } })
    fireEvent.change(screen.getByLabelText(/Relationship/), { target: { value: 'CHILD' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save consent' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'Save consent' }))
    await waitFor(() => expect(contactless).toHaveBeenCalledWith('fam-1', {
      slotNumber: 4, relationship: 'CHILD', contactlessMember: { fullName: 'Kid One', noContact: true }, deskConsent: { confirmed: true, note: 'Parent present at desk' },
    }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('a short consent note keeps the button off', () => {
    wrap(<PrepareDeskMemberDialog family={family} members={members} onClose={vi.fn()} onDone={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'Kid One' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.change(screen.getByLabelText(/Consent note/), { target: { value: 'short' } })
    fireEvent.change(screen.getByLabelText(/Relationship/), { target: { value: 'CHILD' } })
    expect(screen.getByRole('button', { name: 'Save consent' })).toBeDisabled()
  })
})

describe('Remove a member', () => {
  it('shows the preview and says no refund is made automatically; sends reason and key', async () => {
    vi.spyOn(familyApi, 'removePreview').mockResolvedValue(ok({
      member: { familyMemberId: 'm2', slotNumber: 2, displayName: 'Ali' }, period: { startDate: '2026-12-01', endDate: '2027-01-01' }, lines: [], amountDelta: 0,
      refundPolicy: { automaticRefund: false, path: 'existing_staff_refund_path', paymentId: 'pay-1' }, allowedActions: { remove: { allowed: true, reasonCode: null } },
    }) as never)
    const remove = vi.spyOn(familyApi, 'remove').mockResolvedValue({ status: 200, data: ok({ familyId: 'fam-1', state: 'REMOVED' }) } as never)
    wrap(<RemoveMemberDialog family={family} member={members[1]} onClose={vi.fn()} onDone={vi.fn()} />)
    expect(await screen.findByTestId('refund-policy')).toHaveTextContent('No refund is made automatically')
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Left the area for good' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remove from family' }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith('fam-1', 'm2', { reason: 'Left the area for good', idempotencyKey: expect.any(String) }))
  })
})

describe('Sent for approval', () => {
  it('reads requestId from the flat 202 body and from the enveloped one', async () => {
    const { readApprovalOutcome } = await import('@/lib/api/approvals')
    expect(readApprovalOutcome({ status: 202, data: { status: 'PENDING', requestId: 'r1' } }).requestId).toBe('r1')
    expect(readApprovalOutcome({ status: 202, data: { data: { status: 'PENDING', requestId: 'r2' } } }).requestId).toBe('r2')
    expect(readApprovalOutcome({ status: 200, data: { status: 'EXECUTED', requestId: null } })).toEqual({ pending: false, requestId: null, summary: null })
  })

  it('the notice shows the request id', async () => {
    const { SubmittedForApprovalNotice } = await import('@/components/features/approvals/submitted-for-approval-notice')
    render(<SubmittedForApprovalNotice requestId="req-9" />)
    expect(screen.getByText('Submitted for approval')).toBeInTheDocument()
    expect(screen.getByTestId('approval-request-id')).toHaveTextContent('req-9')
  })
})
