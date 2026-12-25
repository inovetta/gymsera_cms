import React, { createContext, useContext } from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MembersPage from '@/app/(dashboard)/gym/members/page'
import MemberDetailPage from '@/app/(dashboard)/gym/members/[id]/page'
import SubscriptionsPage from '@/app/(dashboard)/gym/subscriptions/page'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { usersApi } from '@/lib/api/users'
import { attendanceApi } from '@/lib/api/attendance'
import { ledgerApi } from '@/lib/api/ledger'
import { meApi, MyContext } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/**
 * NEW-426 against gymsera_be feat/new-426-member-gender (contract "NEW-426"): the gym's own record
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

const VIEW = 'members.gender.view'
const MANAGE = 'members.gender.manage'

/**
 * What the server says each role may do (contract NEW-426: `canViewGender` / `canEditGender` on
 * rows, `callerCapabilities` on lists, `allowedActions` on a request review). `old` = a server
 * without NEW-426: no flags and no field. The /me/context grants match, but the screens follow the
 * flags only.
 */
const ROLES = {
  manager: { context: withPermissions(frontDeskContext, ['members.view', 'members.create', VIEW, MANAGE]), view: true, manage: true },
  frontDesk: { context: withPermissions(frontDeskContext, ['members.view', 'members.create', VIEW]), view: true, manage: false },
  manageOnly: { context: withPermissions(frontDeskContext, ['members.view', 'members.create', MANAGE]), view: false, manage: true },
  neither: { context: withPermissions(frontDeskContext, ['members.view', 'members.create']), view: false, manage: false },
  owner: { context: ownerContext, view: true, manage: true },
  old: { context: ownerContext, view: true, manage: true },
}
type Role = keyof typeof ROLES
let role: Role = 'owner'
const isOld = () => role === 'old'
const caps = () => (isOld() ? {} : { callerCapabilities: { canViewGender: ROLES[role].view, canEditGender: ROLES[role].manage } })

const member = (id: string, name: string, gymGender: 'MALE' | 'FEMALE' | null) => ({
  id, fullName: name, email: `${id}@example.com`, status: 'ACTIVE', membershipStatus: 'ACTIVE',
  planName: 'Monthly', endDate: '2027-01-08', branchName: 'Uptown', createdAt: '2026-01-01',
  ...(isOld() ? {} : {
    ...(ROLES[role].view ? { gymGender } : {}),
    canViewGender: ROLES[role].view,
    canEditGender: ROLES[role].manage,
  }),
})
/** One page of a bigger list: the counts must come from the server, not from these rows. */
let detailGender: 'MALE' | 'FEMALE' | 'OTHER' | null = 'MALE'
const listRows = () => [member('u1', 'Ali Raza', detailGender), member('u2', 'Sara Khan', null)]
const SUMMARY = { male: 40, female: 35, notSet: 25, total: 100 }

let getMembers: ReturnType<typeof vi.spyOn>
let summary: ReturnType<typeof vi.spyOn>
let enroll: ReturnType<typeof vi.spyOn>
let update: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  role = 'owner'
  detailGender = 'MALE'
  getMembers = vi.spyOn(organizationsApi, 'getMembers').mockImplementation(async () =>
    ({ ...ok({ members: listRows(), ...caps() }), pagination: { total: 100, totalPages: 50 } }) as never)
  summary = vi.spyOn(organizationsApi, 'getMemberGenderSummary').mockImplementation(async () => (isOld() || !ROLES[role].view ? null : SUMMARY))
  enroll = vi.spyOn(organizationsApi, 'enrollMember').mockResolvedValue(ok({ status: 'EXECUTED' }) as never)
  update = vi.spyOn(organizationsApi, 'updateMemberGender').mockResolvedValue(ok({ gymGender: null }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown', timezone: 'Asia/Karachi' }] }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(organizationsApi, 'searchMember').mockResolvedValue(ok({ user: null }) as never)
  vi.spyOn(plansApi, 'getHostPlans').mockResolvedValue(ok({ plans: [{ id: 'p1', name: 'Monthly', status: 'ACTIVE', currency: 'PKR' }] }) as never)
  vi.spyOn(subscriptionsApi, 'previewSubscription').mockResolvedValue(ok({ price: 5000, joiningFee: 0, securityFee: 0, total: 5000 }) as never)
  vi.spyOn(ledgerApi, 'today').mockResolvedValue(ok({ businessDate: '2026-12-08', ledgerDay: { status: 'OPEN' } }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear() })

const mount = (node: React.ReactElement, as: Role) => {
  role = as
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ROLES[as].context as MyContext) as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      {node}
    </QueryClientProvider>
  )
}
const apiError = (status: number, code: string, message = 'server text') => ({ response: { status, data: { success: false, message, code } } })
const selectWith = (scope: HTMLElement, option: string) =>
  within(scope).getByRole('option', { name: option }).closest('select') as HTMLSelectElement

describe('NEW-426 Members list', () => {
  it('owner: Gender column (Not set when empty), server counts, filter Male / Female / Not set', async () => {
    mount(<MembersPage />, 'owner')
    await screen.findByText('Ali Raza')
    expect(await screen.findByRole('columnheader', { name: 'Gender' })).toBeInTheDocument()
    expect(screen.getAllByTestId('member-gender').map((c) => c.textContent)).toEqual(['Male', 'Not set'])
    // The server's counts, not the two rows on screen.
    expect(await screen.findByTestId('gender-count-male')).toHaveTextContent('40')
    expect(screen.getByTestId('gender-count-female')).toHaveTextContent('35')
    expect(screen.getByTestId('gender-count-not-set')).toHaveTextContent('25')
    expect(screen.getByTestId('gender-count-total')).toHaveTextContent('100')
    expect(screen.getByTestId('gender-summary')).toHaveTextContent(/gym's own gender record, not from members' profiles/)

    fireEvent.change(selectWith(document.body, 'All genders'), { target: { value: 'NOT_SET' } })
    await waitFor(() => expect(getMembers).toHaveBeenLastCalledWith(expect.objectContaining({ gymGender: 'NOT_SET', page: 1 })))
    fireEvent.change(selectWith(document.body, 'All genders'), { target: { value: 'FEMALE' } })
    await waitFor(() => expect(getMembers).toHaveBeenLastCalledWith(expect.objectContaining({ gymGender: 'FEMALE' })))
  })

  it('a member whose gender is OTHER reads "Prefer not to say" in the Gender column, not "Not set"', async () => {
    detailGender = 'OTHER'
    mount(<MembersPage />, 'owner')
    await screen.findByText('Ali Raza')
    expect(screen.getAllByTestId('member-gender').map((c) => c.textContent)).toEqual(['Prefer not to say', 'Not set'])
  })

  it('front desk (view only): column and counts for their branch', async () => {
    mount(<MembersPage />, 'frontDesk')
    await screen.findByText('Ali Raza')
    await waitFor(() => expect(summary).toHaveBeenCalledWith('branch-1'))
    expect(await screen.findByRole('columnheader', { name: 'Gender' })).toBeInTheDocument()
    expect(await screen.findByTestId('gender-count-total')).toHaveTextContent('100')
  })

  for (const as of ['manageOnly', 'neither', 'old'] as const) {
    it(`${as}: no column, no counts, no filter, counts never asked for`, async () => {
      mount(<MembersPage />, as)
      await screen.findByText('Ali Raza')
      await waitFor(() => expect(getMembers).toHaveBeenCalled())
      expect(screen.queryByRole('columnheader', { name: 'Gender' })).not.toBeInTheDocument()
      expect(screen.queryByTestId('gender-summary')).not.toBeInTheDocument()
      expect(screen.queryByRole('option', { name: 'All genders' })).not.toBeInTheDocument()
      expect(summary).not.toHaveBeenCalled()
    })
  }

  it('a row from a branch the person may not see says nothing about it', async () => {
    mount(<MembersPage />, 'frontDesk')
    getMembers.mockImplementation(async () => ok({
      members: [{ ...member('u1', 'Ali Raza', 'MALE') }, { ...member('u2', 'Sara Khan', null), gymGender: undefined, canViewGender: false }],
      callerCapabilities: { canViewGender: true, canEditGender: false },
    }) as never)
    await screen.findByText('Sara Khan')
    await waitFor(() => expect(screen.getAllByTestId('member-gender').map((c) => c.textContent)).toEqual(['Male', '—']))
  })
})

describe('NEW-426 Add member', () => {
  const openForm = async () => {
    await screen.findByText('Ali Raza')
    fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByPlaceholderText('member@example.com'), { target: { value: 'new@example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lookup' }))
    await within(dialog).findByText(/a new one will be created/)
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Monthly' })).toBeInTheDocument())
    fireEvent.change(selectWith(dialog, 'Monthly'), { target: { value: 'p1' } })
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Uptown' })).toBeInTheDocument())
    fireEvent.change(selectWith(dialog, 'Uptown'), { target: { value: 'branch-1' } })
    // The flags for the chosen branch.
    await waitFor(() => expect(getMembers).toHaveBeenCalledWith({ branchId: 'branch-1', limit: 1 }))
    return dialog
  }
  const submit = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: /Enroll Member/ }))

  it('manager: Gender is optional and empty by default; nothing is sent when left empty', async () => {
    mount(<MembersPage />, 'manager')
    const dialog = await openForm()
    const field = (await within(dialog).findByLabelText(/Gender/)) as HTMLSelectElement
    expect(field.value).toBe('')
    expect(within(dialog).getByTestId('gym-gender-field')).toHaveTextContent(/Your gym's own record\. A member with an app account also has a gender on that account, which is used for plan eligibility in the app and website\./)
    // The price for this plan is on screen (this plan has no pricing options: the server's preview) before Enroll is clicked.
    await waitFor(() => expect(vi.mocked(subscriptionsApi.previewSubscription)).toHaveBeenCalled())
    submit(dialog)
    await waitFor(() => expect(enroll).toHaveBeenCalled())
    expect(enroll.mock.calls[0][0]).not.toHaveProperty('gymGender')
  })

  for (const as of ['manager', 'manageOnly'] as const) {
    it(`${as}: the chosen gender is sent as gymGender`, async () => {
      mount(<MembersPage />, as)
      const dialog = await openForm()
      fireEvent.change(await within(dialog).findByLabelText(/Gender/), { target: { value: 'FEMALE' } })
      submit(dialog)
      await waitFor(() => expect(enroll).toHaveBeenCalledWith(expect.objectContaining({ gymGender: 'FEMALE', branchId: 'branch-1' })))
    })
  }

  /** The found user comes from GET /organizations/me/members/search; the flag is at `data.user.genderManagedByAccount`. */
  const found = async (flag: Record<string, unknown>) => {
    vi.spyOn(organizationsApi, 'searchMember').mockResolvedValue(ok({ user: { id: 'u7', fullName: 'Hina Ali', email: 'hina@example.com', status: 'ACTIVE', ...flag } }) as never)
    await screen.findByText('Ali Raza')
    fireEvent.click(screen.getByRole('button', { name: /Add Member/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByPlaceholderText('member@example.com'), { target: { value: 'hina@example.com' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lookup' }))
    await within(dialog).findByText('Hina Ali')
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Monthly' })).toBeInTheDocument())
    fireEvent.change(selectWith(dialog, 'Monthly'), { target: { value: 'p1' } })
    fireEvent.change(selectWith(dialog, 'Uptown'), { target: { value: 'branch-1' } })
    await waitFor(() => expect(getMembers).toHaveBeenCalledWith({ branchId: 'branch-1', limit: 1 }))
    return dialog
  }
  const refusedGender = () => enroll.mockRejectedValueOnce(apiError(409, 'profile_gender_required', 'raw server text'))

  it('found member with genderManagedByAccount === true: profile_gender_required says to ask them to add it in the app', async () => {
    mount(<MembersPage />, 'manager')
    const dialog = await found({ genderManagedByAccount: true })
    refusedGender()
    submit(dialog)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "This plan is for one gender and this member's gender isn't set on their account. Ask them to add it in the app." })))
  })

  for (const [label, flag] of [['absent', {}], ['false', { genderManagedByAccount: false }], ['the string "true"', { genderManagedByAccount: 'true' }], ['null', { genderManagedByAccount: null }]] as const) {
    it(`found member with genderManagedByAccount ${label}: the default profile_gender_required wording`, async () => {
      mount(<MembersPage />, 'manager')
      const dialog = await found(flag)
      refusedGender()
      submit(dialog)
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/gender isn't recorded\. Set the member's gender/) })))
    })
  }

  for (const as of ['frontDesk', 'neither', 'old'] as const) {
    it(`${as}: no Gender field and the request is unchanged`, async () => {
      mount(<MembersPage />, as)
      const dialog = await openForm()
      expect(within(dialog).queryByTestId('gym-gender-field')).not.toBeInTheDocument()
      submit(dialog)
      await waitFor(() => expect(enroll).toHaveBeenCalled())
      expect(enroll.mock.calls[0][0]).not.toHaveProperty('gymGender')
    })
  }

  it('server refusals in plain words: 422 invalid_gender and a gender 403', async () => {
    enroll.mockRejectedValueOnce(apiError(422, 'invalid_gender'))
    mount(<MembersPage />, 'manager')
    const dialog = await openForm()
    fireEvent.change(await within(dialog).findByLabelText(/Gender/), { target: { value: 'MALE' } })
    submit(dialog)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/Male, Female or Not set/) })))
    enroll.mockRejectedValueOnce(apiError(403, 'permission_denied', 'You do not have permission to manage gym gender at this branch'))
    submit(dialog)
    await waitFor(() => expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ description: expect.stringMatching(/permission to set a member's gender/) })))
  })
})

describe('NEW-426 Member detail', () => {
  const subRow = {
    id: 's1', userId: 'u1', branchId: 'branch-1', membershipPlanId: 'p1', status: 'ACTIVE', updatedAt: '2026-12-01',
    branch: { branchName: 'Uptown' }, plan: { name: 'Monthly' }, startDate: '2026-12-01', endDate: '2027-01-01',
  }

  beforeEach(() => {
    vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [subRow] }) as never)
    vi.spyOn(usersApi, 'getUser').mockResolvedValue(ok({ user: { id: 'u1', fullName: 'Ali Raza', email: 'u1@example.com', status: 'ACTIVE', memberSince: '2026-01-01' } }) as never)
    vi.spyOn(attendanceApi, 'getAttendance').mockResolvedValue(ok({ logs: [] }) as never)
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [] }) as never)
  })

  it("manager: reads the branch's row, shows Not set, and can set, change and clear it", async () => {
    detailGender = null
    mount(<MemberDetailPage />, 'manager')
    const card = await screen.findByTestId('member-gym-record')
    expect(getMembers).toHaveBeenCalledWith({ branchId: 'branch-1', q: 'u1@example.com', limit: 20 })
    expect(within(card).getByTestId('member-detail-gender')).toHaveTextContent('Not set')
    expect(card).toHaveTextContent(/Your gym's own record\. A member with an app account also has a gender on that account, which is used for plan eligibility in the app and website\./)

    fireEvent.click(within(card).getByRole('button', { name: 'Edit gender' }))
    let dialog = await screen.findByRole('dialog', { name: 'Edit gender' })
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/Gender/), { target: { value: 'MALE' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith('u1', 'branch-1', 'MALE'))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit gender' })).not.toBeInTheDocument())

    cleanup()
    detailGender = 'MALE'
    mount(<MemberDetailPage />, 'manager')
    fireEvent.click(await screen.findByRole('button', { name: 'Edit gender' }))
    dialog = await screen.findByRole('dialog', { name: 'Edit gender' })
    expect((within(dialog).getByLabelText(/Gender/) as HTMLSelectElement).value).toBe('MALE')
    fireEvent.change(within(dialog).getByLabelText(/Gender/), { target: { value: '' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(update).toHaveBeenLastCalledWith('u1', 'branch-1', null))
  })

  it('edit refused: 403 and 422 in plain words, the dialog stays open', async () => {
    detailGender = 'FEMALE'
    update.mockRejectedValueOnce(apiError(403, 'permission_denied', 'You do not have permission to manage gym gender at this branch'))
    mount(<MemberDetailPage />, 'manager')
    fireEvent.click(await screen.findByRole('button', { name: 'Edit gender' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit gender' })
    fireEvent.change(within(dialog).getByLabelText(/Gender/), { target: { value: 'MALE' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/permission to set a member's gender/)
    update.mockRejectedValueOnce(apiError(422, 'invalid_gender'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent(/Male, Female or Not set/))
  })

  it('front desk (view only): sees it, no Edit', async () => {
    detailGender = 'FEMALE'
    mount(<MemberDetailPage />, 'frontDesk')
    const card = await screen.findByTestId('member-gym-record')
    expect(within(card).getByTestId('member-detail-gender')).toHaveTextContent('Female')
    expect(within(card).queryByRole('button', { name: 'Edit gender' })).not.toBeInTheDocument()
  })

  /** ACCOUNT-GENDER: GET /users/:id sends `genderManagedByAccount` at the top level of the user (also when profile is null); the hint appears only for an exact true. */
  const LINKED = /This member has an app account\. Their account gender decides which plans they can buy, in the app, the website and at the desk\. The gym record only applies to members without an account\./
  const withUser = (extra: Record<string, unknown>) =>
    vi.spyOn(usersApi, 'getUser').mockResolvedValue(ok({ user: { id: 'u1', fullName: 'Ali Raza', email: 'u1@example.com', status: 'ACTIVE', memberSince: '2026-01-01', ...extra } }) as never)

  it('linked hint: shown in the card and the edit dialog when genderManagedByAccount is true; Edit gender stays', async () => {
    detailGender = 'FEMALE'
    withUser({ genderManagedByAccount: true, profile: { gender: 'FEMALE' } })
    mount(<MemberDetailPage />, 'manager')
    const card = await screen.findByTestId('member-gym-record')
    expect(within(card).getByTestId('linked-account-note')).toHaveTextContent(LINKED)
    expect(card).not.toHaveTextContent(/cannot decide|can't decide/i)
    fireEvent.click(within(card).getByRole('button', { name: 'Edit gender' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit gender' })
    expect(within(dialog).getByTestId('linked-account-note')).toHaveTextContent(LINKED)
  })

  it('linked hint: works for a member whose profile is null (the flag is still on the user)', async () => {
    detailGender = 'FEMALE'
    withUser({ genderManagedByAccount: true, profile: null })
    mount(<MemberDetailPage />, 'manager')
    const card = await screen.findByTestId('member-gym-record')
    expect(within(card).getByTestId('linked-account-note')).toHaveTextContent(LINKED)
    expect(within(card).getByTestId('member-detail-gender')).toHaveTextContent('Female')
  })

  for (const [label, extra] of [
    ['absent (no profile key)', {}],
    ['absent (profile null)', { profile: null }],
    ['absent (profile without the field)', { profile: { gender: 'FEMALE' } }],
    ['false', { genderManagedByAccount: false }],
    ['the string "true"', { genderManagedByAccount: 'true' }],
    ['null', { genderManagedByAccount: null }],
    ['only inside profile (no longer read there)', { profile: { genderManagedByAccount: true } }],
  ] as const) {
    it(`linked hint: not shown when genderManagedByAccount is ${label}, and nothing breaks`, async () => {
      detailGender = 'FEMALE'
      withUser(extra as never)
      mount(<MemberDetailPage />, 'manager')
      const card = await screen.findByTestId('member-gym-record')
      expect(within(card).getByTestId('member-detail-gender')).toHaveTextContent('Female')
      expect(within(card).queryByTestId('linked-account-note')).not.toBeInTheDocument()
      fireEvent.click(within(card).getByRole('button', { name: 'Edit gender' }))
      const dialog = await screen.findByRole('dialog', { name: 'Edit gender' })
      expect(within(dialog).queryByTestId('linked-account-note')).not.toBeInTheDocument()
    })
  }

  it('OTHER shows "Prefer not to say" on the card and in the dialog; the picker offers no OTHER', async () => {
    detailGender = 'OTHER'
    mount(<MemberDetailPage />, 'manager')
    const card = await screen.findByTestId('member-gym-record')
    expect(within(card).getByTestId('member-detail-gender')).toHaveTextContent('Prefer not to say')
    fireEvent.click(within(card).getByRole('button', { name: 'Edit gender' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit gender' })
    expect(dialog).toHaveTextContent('Now: Prefer not to say.')
    const options = within(dialog).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Not set', 'Male', 'Female'])
  })

  for (const as of ['manageOnly', 'neither', 'old'] as const) {
    it(`${as}: no Gym record card`, async () => {
      mount(<MemberDetailPage />, as)
      await screen.findByText('Monthly')
      await waitFor(() => expect(getMembers).toHaveBeenCalled())
      expect(screen.queryByTestId('member-gym-record')).not.toBeInTheDocument()
    })
  }
})

describe('NEW-426 New Member Requests', () => {
  const yes = { allowed: true }
  const payment = {
    id: 'pay-9', userId: 'u9', branchId: 'branch-1', status: 'PENDING', method: 'CASH', amount: 5000, currency: 'PKR',
    paymentFor: 'MEMBERSHIP', referenceEntityId: 's9', createdAt: '2026-12-08T08:00:00.000Z',
  }
  const ACTIONS = { recordCollection: yes, collectAndVerify: yes, verify: { allowed: false }, reject: { allowed: false }, activateWithoutPayment: yes, cancel: yes }
  let action: ReturnType<typeof vi.spyOn>
  let activate: ReturnType<typeof vi.spyOn>

  /** The review as the server sends it to this role: the field only with view, the flags unless old. */
  const serve = (gymGender: 'MALE' | 'FEMALE' | null = null) => {
    const r = ROLES[role]
    const sub = {
      id: 's9', userId: 'u9', branchId: 'branch-1', membershipPlanId: 'p1', status: 'PENDING', createdByRole: 'MEMBER',
      newMemberRequest: true, startDate: '2026-12-08', endDate: '2027-01-08', user: { fullName: 'Hina Ali' }, plan: { name: 'Monthly' },
      ...(!isOld() && r.view ? { gymGender } : {}),
    }
    const allowedActions = { ...ACTIONS, ...(isOld() ? {} : { canViewGender: r.view, canEditGender: r.manage }) }
    vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(ok({ subscriptions: [sub] }) as never)
    vi.spyOn(subscriptionsApi, 'getStaffSubscription').mockResolvedValue(ok({ subscription: sub, payments: [payment], invoice: null, allowedActions }) as never)
  }
  beforeEach(() => {
    action = vi.spyOn(paymentsApi, 'paymentAction').mockResolvedValue(ok({}) as never)
    activate = vi.spyOn(subscriptionsApi, 'activateSubscription').mockResolvedValue(ok({}) as never)
    vi.spyOn(subscriptionsApi, 'collectionPreview').mockResolvedValue(ok({
      planAmount: 5000, joiningFee: 0, securityFee: 0, waivedAmount: 0, total: 5000, startDate: '2026-12-08', endDate: '2027-01-08', currency: 'PKR',
    }) as never)
  })
  const openRequest = async (as: Role, gymGender: 'MALE' | 'FEMALE' | null = null) => {
    role = as
    serve(gymGender)
    mount(<SubscriptionsPage />, as)
    fireEvent.click(await screen.findByText('Hina Ali'))
    await screen.findByText('Subscription Detail')
    return screen.getByRole('dialog')
  }
  const activateWith = async (dialog: HTMLElement) => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Activate without payment' }))
    const confirm = await screen.findByRole('dialog', { name: 'Activate without payment' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Activate without payment' }))
    return confirm
  }

  it('owner: Gender empty by default, sent with Collect and verify only when chosen', async () => {
    const dialog = await openRequest('owner')
    const field = (await within(dialog).findByLabelText(/Gender/)) as HTMLSelectElement
    expect(field.value).toBe('')
    expect(within(dialog).getByTestId('gym-gender-field')).toHaveTextContent(/gym's own record/)
    fireEvent.change(field, { target: { value: 'FEMALE' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Collect and verify' }))
    const collect = await screen.findByRole('dialog', { name: 'Collect and verify' })
    await waitFor(() => expect(within(collect).getByTestId('collection-total')).toHaveTextContent('5,000'))
    fireEvent.click(within(collect).getByRole('button', { name: 'Collect and verify' }))
    await waitFor(() => expect(action).toHaveBeenCalledWith('pay-9', expect.objectContaining({ action: 'collectAndVerify', gymGender: 'FEMALE' })))
  })

  for (const as of ['manager', 'manageOnly'] as const) {
    it(`${as}: Activate without payment carries the chosen gender`, async () => {
      const dialog = await openRequest(as)
      fireEvent.change(await within(dialog).findByLabelText(/Gender/), { target: { value: 'MALE' } })
      await activateWith(dialog)
      await waitFor(() => expect(activate).toHaveBeenLastCalledWith('s9', { gymGender: 'MALE' }))
    })
  }

  it('left empty, nothing is sent', async () => {
    const dialog = await openRequest('manager')
    await within(dialog).findByLabelText(/Gender/)
    await activateWith(dialog)
    await waitFor(() => expect(activate).toHaveBeenLastCalledWith('s9', {}))
  })

  for (const as of ['neither', 'old'] as const) {
    it(`${as}: no picker, no value, nothing sent`, async () => {
      const dialog = await openRequest(as)
      await within(dialog).findByRole('button', { name: 'Activate without payment' })
      expect(within(dialog).queryByTestId('gym-gender-field')).not.toBeInTheDocument()
      expect(within(dialog).queryByTestId('subscription-gender')).not.toBeInTheDocument()
      await activateWith(dialog)
      await waitFor(() => expect(activate).toHaveBeenLastCalledWith('s9', {}))
    })
  }

  it('front desk (view only): the value is shown read-only, no picker', async () => {
    const dialog = await openRequest('frontDesk', 'FEMALE')
    expect(await within(dialog).findByTestId('subscription-gender')).toHaveTextContent('Female')
    expect(within(dialog).queryByTestId('gym-gender-field')).not.toBeInTheDocument()
  })

  it('a refused gender on approval is worded plainly', async () => {
    activate.mockRejectedValueOnce(apiError(422, 'invalid_gender'))
    const dialog = await openRequest('owner')
    fireEvent.change(await within(dialog).findByLabelText(/Gender/), { target: { value: 'MALE' } })
    const confirm = await activateWith(dialog)
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(/Male, Female or Not set/)
  })
})
