import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import CommitteeDetailPage from '@/app/(dashboard)/gym/committee/[id]/page'
import { CommitteeFormDialog } from '@/components/features/committee/committee-form-dialog'
import { committeesApi, CommitteeDetail } from '@/lib/api/committees'
import { meApi } from '@/lib/api/me'
import { organizationsApi } from '@/lib/api/organizations'
import { ok } from '../fixtures/team'
import { ownerContext } from '../fixtures/context'
import { committee, unpaidCommittee } from '../fixtures/committee'

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'com-1' }), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div data-testid="header" /> }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({
    user: { id: 'user-1', fullName: 'Test Person', role: 'GYM_HOST' },
    logout: vi.fn(),
    isPlatformAdmin: false,
    isGymHost: true,
    isBranchManager: false,
  }),
}))

/** An A11 refusal as the server sends it (response.utils.js sendError). */
const refusal = (status: number, code: string, message: string, details?: Array<{ field: string; message: string }>) => ({
  response: {
    status,
    data: { success: false, message, code, error: { code, message, details }, ...(details && { errors: details }) },
  },
})

let get: ReturnType<typeof vi.spyOn>
let create: ReturnType<typeof vi.spyOn>
let update: ReturnType<typeof vi.spyOn>
let pay: ReturnType<typeof vi.spyOn>
let fix: ReturnType<typeof vi.spyOn>
let remove: ReturnType<typeof vi.spyOn>
let payout: ReturnType<typeof vi.spyOn>

const show = async (record: CommitteeDetail = committee) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ownerContext) as never)
  get.mockResolvedValue(ok({ committee: record }) as never)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <CommitteeDetailPage />
    </QueryClientProvider>
  )
  await screen.findByTestId('committee-summary')
}

const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const input = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement
const click = (name: RegExp) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
const openEditPayment = async () => {
  await show()
  fireEvent.click(screen.getByRole('button', { name: /^edit payment: .*round 2$/i }))
  await screen.findByRole('dialog')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-02T07:00:00Z'))
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' }, subscription: null }) as never)
  const done = ok({ committee }) as never
  get = vi.spyOn(committeesApi, 'get')
  create = vi.spyOn(committeesApi, 'create').mockResolvedValue(done)
  update = vi.spyOn(committeesApi, 'update').mockResolvedValue(done)
  pay = vi.spyOn(committeesApi, 'recordPayment').mockResolvedValue(done)
  fix = vi.spyOn(committeesApi, 'updatePayment').mockResolvedValue(done)
  remove = vi.spyOn(committeesApi, 'removePayment').mockResolvedValue(done)
  payout = vi.spyOn(committeesApi, 'recordPayout').mockResolvedValue(done)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('NEW-453: edit and remove a payment', () => {
  it('edit starts from the saved payment and sends only what changed', async () => {
    await openEditPayment()
    expect(input(/amount paid/i).value).toBe('4000.5')
    expect(input(/date paid/i).value).toBe('2026-11-03')
    expect(input(/note/i).value).toBe('rest next week')
    type(/amount paid/i, '4500')
    type(/note/i, '')
    click(/save changes/i)
    await waitFor(() => expect(fix).toHaveBeenCalledWith('com-1', 'p-2', { amount: '4500.00', note: null }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('saving without a change calls nothing', async () => {
    await openEditPayment()
    click(/save changes/i)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fix).not.toHaveBeenCalled()
  })

  it('remove asks first; Cancel keeps the payment', async () => {
    await show()
    const button = () => screen.getByRole('button', { name: /^remove payment: .*round 2$/i })
    fireEvent.click(button())
    let confirm = await screen.findByRole('alertdialog')
    expect(confirm).toHaveTextContent(/Rs\s?4,000\.50 paid on 3 Nov 2026 for round 2 will be removed/)
    fireEvent.click(within(confirm).getByRole('button', { name: /cancel/i }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(remove).not.toHaveBeenCalled()

    fireEvent.click(button())
    confirm = await screen.findByRole('alertdialog')
    fireEvent.click(within(confirm).getByRole('button', { name: /^remove payment$/i }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith('com-1', 'p-2'))
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
  })

  it('an archived committee offers neither', async () => {
    await show({ ...committee, status: 'archived' })
    expect(screen.queryByRole('button', { name: /payment/i })).not.toBeInTheDocument()
  })
})

describe('NEW-453: the server refusals', () => {
  const over = refusal(422, 'overpayment_not_allowed', 'Payment amount exceeds remaining 5999.50 due for round 2', [
    { field: 'amount', message: 'Amount exceeds remaining 5999.50 due for this round' },
  ])

  it('overpayment is shown under the amount, for a new payment', async () => {
    pay.mockRejectedValue(over)
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Record payment for round 2' }))
    await screen.findByRole('dialog')
    type(/amount paid/i, '9000')
    click(/^record payment$/i)
    expect(await screen.findByText('That is more than is left to pay on this round.')).toBeInTheDocument()
    expect(screen.getByText('Amount exceeds remaining 5999.50 due for this round')).toBeInTheDocument()
    // Closing after a refusal reads the committee again.
    click(/cancel/i)
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
  })

  it('and for an edited payment', async () => {
    fix.mockRejectedValue(over)
    await openEditPayment()
    type(/amount paid/i, '20000')
    click(/save changes/i)
    expect(await screen.findByText('Amount exceeds remaining 5999.50 due for this round')).toBeInTheDocument()
  })

  it('a field error of the payout sits under its input, with the others in the sentence', async () => {
    payout.mockRejectedValue(
      refusal(422, 'validation_error', 'Validation failed', [
        { field: 'receivedDate', message: 'receivedDate must be a valid YYYY-MM-DD date' },
        { field: 'currency', message: 'Unknown field' },
      ])
    )
    await show()
    fireEvent.click(screen.getByRole('button', { name: /record payout received/i }))
    await screen.findByRole('dialog')
    click(/save payout/i)
    expect(await screen.findByText('receivedDate must be a valid YYYY-MM-DD date')).toBeInTheDocument()
    expect(screen.getByText('Please correct the marked fields. currency: Unknown field')).toBeInTheDocument()
  })

  it('committee_schedule_locked names the fields', async () => {
    update.mockRejectedValue(
      refusal(409, 'committee_schedule_locked', 'Schedule cannot be changed', [
        { field: 'participants', message: 'Cannot change participants after payments have been recorded' },
        { field: 'roundAmount', message: 'Cannot change roundAmount after payments have been recorded' },
      ])
    )
    // The screen is behind: a payment was recorded elsewhere, so the inputs are still open.
    await show(unpaidCommittee)
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }))
    await screen.findByRole('dialog')
    type(/participants/i, '6')
    click(/save changes/i)
    expect(
      await screen.findByText('A payment is already recorded, so these cannot be changed: Participants, Amount each round.')
    ).toBeInTheDocument()
  })

  it('a form field error from the server sits under the matching input', async () => {
    update.mockRejectedValue(
      refusal(422, 'validation_error', 'Validation failed', [{ field: 'roundAmount', message: 'roundAmount is too large' }])
    )
    await show(unpaidCommittee)
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }))
    await screen.findByRole('dialog')
    type(/i pay each round/i, '12000')
    click(/save changes/i)
    const message = await screen.findByText('roundAmount is too large')
    expect(message.parentElement).toContainElement(input(/i pay each round/i))
  })

  it('once a payment exists the five schedule inputs are closed and the reason is stated', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }))
    await screen.findByRole('dialog')
    expect(screen.getByTestId('schedule-locked')).toHaveTextContent(
      'amount each round, participants, how often, start date and due day'
    )
    for (const label of [/i pay each round/i, /participants/i, /how often/i, /start date/i, /due day/i]) {
      expect(input(label)).toBeDisabled()
    }
    for (const label of [/^name/i, /my payout round/i, /expected payout/i, /notes/i]) expect(input(label)).toBeEnabled()
  })
})

describe('NEW-453: the due day and limits of A11', () => {
  const form = (record?: CommitteeDetail) => {
    const onCreate = vi.fn()
    const onUpdate = vi.fn()
    render(
      <CommitteeFormDialog open onOpenChange={() => {}} committee={record} saving={false} onCreate={onCreate} onUpdate={onUpdate} />
    )
    return { onCreate, onUpdate }
  }
  const fill = (participants: string) => {
    type(/^name/i, 'A')
    type(/i pay each round/i, '100')
    type(/participants/i, participants)
    type(/my payout round/i, '1')
  }

  it('an emptied due day is left out, so the server takes it from the start date', () => {
    const { onCreate } = form()
    fill('3')
    type(/due day of the month/i, '')
    click(/^add committee$/i)
    expect(onCreate.mock.calls[0][0]).not.toHaveProperty('dueDay')
    expect(create).not.toHaveBeenCalled()
  })

  it.each(['1', '201'])('%s participants is refused', (participants) => {
    const { onCreate } = form()
    fill(participants)
    click(/^add committee$/i)
    expect(screen.getByText('Enter a number from 2 to 200')).toBeInTheDocument()
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('a one-participant committee made elsewhere can still be renamed', () => {
    const { onUpdate } = form({ ...unpaidCommittee, participants: 1, payoutTurn: 1 })
    type(/^name/i, 'Renamed')
    click(/save changes/i)
    expect(onUpdate).toHaveBeenCalledWith({ name: 'Renamed' })
  })

  it('a new frequency always sends the due day shown, even when the number is unchanged', () => {
    // Weekly day 3 to monthly day 3: left out, the server would use the start date's day.
    const { onUpdate } = form({ ...unpaidCommittee, frequency: 'weekly', dueDay: 3 })
    type(/how often/i, 'monthly')
    type(/due day of the month/i, '3')
    click(/save changes/i)
    expect(onUpdate).toHaveBeenCalledWith({ frequency: 'monthly', dueDay: 3 })
  })

  it('amount labels use the committee currency', () => {
    form({ ...unpaidCommittee, currency: 'AED' })
    expect(screen.getByLabelText('I pay each round (AED)')).toBeInTheDocument()
  })
})
