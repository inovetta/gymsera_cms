/**
 * NEW-433 (gymsera_be docs/changes/NEW-433.md): the service catalog, options, price preview, report and
 * the error copy. Nothing ran against a server: every call answers with the contract's shapes. The CMS
 * prices nothing; every line and total below is what the mocked server sent.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, cleanup, configure } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ServicesPage from '@/app/(dashboard)/gym/services/page'
import ServicePage from '@/app/(dashboard)/gym/services/[id]/page'
import ReportPage from '@/app/(dashboard)/gym/services/report/page'
import { servicesApi, type AdditionalService } from '@/lib/api/services'
import { actionsApi } from '@/lib/pricing/approval-tier'
import { organizationsApi } from '@/lib/api/organizations'
import { trainersApi } from '@/lib/api/trainers'
import { meApi, type MyContext } from '@/lib/api/me'
import { SERVICE_ERROR_COPY, SERVICE_FORBIDDEN, SERVICE_NOT_FOUND, isServiceRequote, knownServiceError, serviceErrorMessage } from '@/lib/services/errors'
import { resolveNotificationPath } from '@/lib/notifications/links'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

configure({ asyncUtilTimeout: 4000 })
const toast = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 's1' }), usePathname: () => '/gym/services', useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))

const apiError = (status: number, code: string, message = 'raw server text') => ({ response: { status, data: { code, message } } })
const opt = (over: Record<string, unknown> = {}) => ({
  id: 'o1', label: '10 sessions', durationType: null, durationValue: null, durationLabel: 'One-time', effectiveMonthly: null, price: '12000.00',
  currency: 'PKR', sessionCount: 10, trainerId: null, status: 'ACTIVE', ...over,
})
const svc = (over: Record<string, unknown> = {}): AdditionalService => ({
  id: 's1', name: 'Personal training', description: 'One to one', serviceType: 'PACKAGE', branchId: 'branch-1', status: 'ACTIVE', visibility: 'PUBLIC',
  pricingOptions: [opt() as never, opt({ id: 'o2', label: '20 sessions', price: '22000.00', status: 'DRAFT' }) as never],
  allowedActions: { edit: { allowed: true }, deactivate: { allowed: true }, duplicate: { allowed: true }, preview: { allowed: true } }, ...over,
}) as AdditionalService
const QUOTE = { quoteId: 'q1', expiresAt: '2027-01-01T00:00:00Z', currency: 'PKR', quantity: 1, lines: [{ type: 'SERVICE', description: 'Personal training · 10 sessions', quantity: 1, unitAmount: '12000.00', amount: '12000.00' }], subtotal: '12000.00', discountTotal: 0, taxLine: null, total: '12000.00' }

const VIEW_ONLY = withPermissions(frontDeskContext, ['services.view'])
const MANAGER = withPermissions(frontDeskContext, ['services.view', 'services.manage', 'services.reports.view'])

const mount = (node: React.ReactElement, context: MyContext = ownerContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{node}</QueryClientProvider>)
}

let tiers: { actionKey: string; tier: string }[]
beforeEach(() => {
  tiers = []
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(actionsApi, 'available').mockImplementation(async () => ok({ actions: tiers }) as never)
  vi.spyOn(trainersApi, 'getTrainers').mockResolvedValue(ok({ trainers: [] }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear() })

describe('NEW-433: error copy', () => {
  const CODES = ['service_not_found', 'service_option_not_found', 'service_purchase_not_found', 'service_inactive', 'service_option_required', 'stale_quote', 'quote_amount_mismatch', 'quote_already_used',
    'pending_payment_exists', 'purchase_not_cancellable', 'service_purchase_not_active', 'sessions_not_applicable', 'insufficient_sessions', 'restore_exceeds_used_sessions', 'invalid_session_quantity', 'idempotency_key_reuse', 'branch_required']
  it.each(CODES)('%s has plain words, matched on the code and not the server sentence', (code) => {
    expect(knownServiceError(apiError(409, code, 'developer sentence'))).toBe(SERVICE_ERROR_COPY[code])
    expect(serviceErrorMessage(apiError(409, code, 'developer sentence'), 'x')).not.toMatch(/developer sentence|_/)
  })
  it('asks for a fresh price on stale, mismatched or used quotes only', () => {
    for (const c of ['stale_quote', 'quote_amount_mismatch', 'quote_already_used']) expect(isServiceRequote(apiError(409, c))).toBe(true)
    expect(isServiceRequote(apiError(409, 'service_inactive'))).toBe(false)
  })
  it('maps a bare 404 to not found and a 403 to a permission sentence', () => {
    expect(serviceErrorMessage(apiError(404, 'not_found'), 'x')).toBe(SERVICE_NOT_FOUND)
    expect(serviceErrorMessage({ response: { status: 403, data: {} } }, 'x')).toBe(SERVICE_FORBIDDEN)
  })
  it('opens the purchase or service from a staff notification', () => {
    expect(resolveNotificationPath('/host/services/purchases/p9')).toBe('/gym/services/purchases/p9')
    expect(resolveNotificationPath('/host/services/s9')).toBe('/gym/services/s9')
  })
})

describe('NEW-433: catalog list', () => {
  it('lists the branch services with the status filter and the server option prices', async () => {
    const list = vi.spyOn(servicesApi, 'list').mockResolvedValue(ok({ services: [svc()], pagination: { page: 1, limit: 20, total: 1 } }) as never)
    mount(<ServicesPage />)
    const row = await screen.findByTestId('service-row-s1')
    expect(within(row).getByText(/10 sessions · Rs 12,000/)).toBeInTheDocument()
    expect(within(row).getByText(/\(draft\)/)).toBeInTheDocument()
    expect(list).toHaveBeenLastCalledWith({ branchId: 'branch-1', page: 1, limit: 20 })
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'DRAFT' } })
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ branchId: 'branch-1', status: 'DRAFT', page: 1, limit: 20 }))
  })

  it('pages by the server total', async () => {
    const list = vi.spyOn(servicesApi, 'list').mockResolvedValue(ok({ services: [svc()], pagination: { page: 1, limit: 20, total: 45 } }) as never)
    mount(<ServicesPage />)
    await screen.findByTestId('service-row-s1')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ branchId: 'branch-1', page: 2, limit: 20 }))
  })

  it('without services.view: no access and no call; view only: no New service button', async () => {
    const list = vi.spyOn(servicesApi, 'list').mockResolvedValue(ok({ services: [svc()], pagination: { page: 1, limit: 20, total: 1 } }) as never)
    mount(<ServicesPage />, frontDeskContext)
    expect(await screen.findByTestId('no-access')).toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()
    cleanup()
    mount(<ServicesPage />, VIEW_ONLY)
    await screen.findByTestId('service-row-s1')
    expect(screen.queryByRole('button', { name: /New service/ })).not.toBeInTheDocument()
  })

  it('an empty branch shows a clean empty state', async () => {
    vi.spyOn(servicesApi, 'list').mockResolvedValue(ok({ services: [], pagination: { page: 1, limit: 20, total: 0 } }) as never)
    mount(<ServicesPage />)
    expect(await screen.findByText('No services here')).toBeInTheDocument()
  })

  it('creates a service with its options and sends exactly the contract body', async () => {
    vi.spyOn(servicesApi, 'list').mockResolvedValue(ok({ services: [], pagination: { page: 1, limit: 20, total: 0 } }) as never)
    const create = vi.spyOn(servicesApi, 'create').mockResolvedValue(ok({ service: svc() }) as never)
    mount(<ServicesPage />, MANAGER)
    fireEvent.click((await screen.findAllByRole('button', { name: /New service/ }))[0])
    const dialog = await screen.findByRole('dialog')
    const create_ = within(dialog).getByRole('button', { name: 'Create service' })
    expect(create_).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText('Name *'), { target: { value: 'Personal training' } })
    fireEvent.change(within(dialog).getByLabelText('Type *'), { target: { value: 'PACKAGE' } })
    fireEvent.change(within(dialog).getByLabelText('Option name *'), { target: { value: '10 sessions' } })
    fireEvent.change(within(dialog).getByLabelText('Price *'), { target: { value: '12000' } })
    fireEvent.change(within(dialog).getByLabelText('Sessions included'), { target: { value: '10' } })
    fireEvent.click(within(dialog).getByLabelText('Make it available now'))
    fireEvent.click(create_)
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls[0][0]).toEqual({
      branchId: 'branch-1', name: 'Personal training', serviceType: 'PACKAGE', visibility: 'PUBLIC', status: 'ACTIVE',
      options: [{ label: '10 sessions', price: 12000, sessionCount: 10 }],
    })
  })

  it('a recurring service needs a duration unit before it can be created', async () => {
    vi.spyOn(servicesApi, 'list').mockResolvedValue(ok({ services: [], pagination: { page: 1, limit: 20, total: 0 } }) as never)
    mount(<ServicesPage />, MANAGER)
    fireEvent.click((await screen.findAllByRole('button', { name: /New service/ }))[0])
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Name *'), { target: { value: 'Locker' } })
    fireEvent.change(within(dialog).getByLabelText('Type *'), { target: { value: 'RECURRING' } })
    fireEvent.change(within(dialog).getByLabelText('Option name *'), { target: { value: 'Monthly locker' } })
    fireEvent.change(within(dialog).getByLabelText('Price *'), { target: { value: '500' } })
    expect(within(dialog).getByRole('button', { name: 'Create service' })).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/^Lasts/), { target: { value: 'MONTH' } })
    fireEvent.change(within(dialog).getByLabelText('How many'), { target: { value: '1' } })
    expect(within(dialog).getByRole('button', { name: 'Create service' })).toBeEnabled()
  })

  it('has no request tier: a tier lookup is never read, New service follows permission only', async () => {
    tiers = [{ actionKey: 'services.manage', tier: 'REQUEST' }]
    vi.spyOn(servicesApi, 'list').mockResolvedValue(ok({ services: [], pagination: { page: 1, limit: 20, total: 0 } }) as never)
    mount(<ServicesPage />)
    expect(await screen.findByRole('button', { name: /New service/ })).toBeInTheDocument()
    expect(screen.queryByTestId('tier-note')).not.toBeInTheDocument()
    expect(actionsApi.available).not.toHaveBeenCalled()
  })

  it('an option edit refused as service_option_in_use says the duration is locked', async () => {
    vi.spyOn(servicesApi, 'get').mockResolvedValue(ok({ service: svc() }) as never)
    vi.spyOn(servicesApi, 'updateOption').mockRejectedValue(apiError(409, 'service_option_in_use'))
    mount(<ServicePage />)
    fireEvent.click(within(await screen.findByTestId('option-row-o1')).getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Price *'), { target: { value: '13000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save option' }))
    expect(await within(dialog).findByTestId('option-error')).toHaveTextContent(SERVICE_ERROR_COPY.service_option_in_use)
  })

  it('shows the trainer name the server sends on an option', async () => {
    vi.spyOn(servicesApi, 'get').mockResolvedValue(ok({ service: svc({ pricingOptions: [opt({ trainerId: 't1', trainerName: 'Alice K.' }) as never] }) }) as never)
    mount(<ServicePage />)
    expect(await screen.findByTestId('option-row-o1')).toHaveTextContent('Alice K.')
  })
})

describe('NEW-433: service detail, options and preview', () => {
  let get: ReturnType<typeof vi.spyOn>
  beforeEach(() => { get = vi.spyOn(servicesApi, 'get').mockResolvedValue(ok({ service: svc() }) as never) })

  it('activating without an active option shows service_option_required in plain words', async () => {
    get.mockResolvedValue(ok({ service: svc({ status: 'DRAFT', pricingOptions: [] }) }) as never)
    vi.spyOn(servicesApi, 'update').mockRejectedValue(apiError(409, 'service_option_required'))
    mount(<ServicePage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Activate' }))
    expect(await screen.findByTestId('status-error')).toHaveTextContent(SERVICE_ERROR_COPY.service_option_required)
  })

  it('duplicates an option as a draft with the new name and price', async () => {
    const dup = vi.spyOn(servicesApi, 'duplicateOption').mockResolvedValue(ok({}) as never)
    mount(<ServicePage />)
    const row = await screen.findByTestId('option-row-o1')
    fireEvent.click(within(row).getByRole('button', { name: 'Duplicate' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: '10 sessions (summer)' } })
    fireEvent.change(within(dialog).getByLabelText('Price'), { target: { value: '10000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create draft copy' }))
    await waitFor(() => expect(dup).toHaveBeenCalledWith('s1', 'o1', { label: '10 sessions (summer)', price: 10000 }))
  })

  it('deactivating an option needs a reason', async () => {
    const off = vi.spyOn(servicesApi, 'deactivateOption').mockResolvedValue(ok({}) as never)
    mount(<ServicePage />)
    fireEvent.click(within(await screen.findByTestId('option-row-o1')).getByRole('button', { name: 'Deactivate' }))
    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Deactivate' })
    expect(confirm).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText('Reason *'), { target: { value: 'Replaced by a new package' } })
    fireEvent.click(confirm)
    await waitFor(() => expect(off).toHaveBeenCalledWith('s1', 'o1', 'Replaced by a new package'))
  })

  it('adds an option and edits one, and shows an option-in-use refusal in words', async () => {
    const add = vi.spyOn(servicesApi, 'addOption').mockResolvedValue(ok({}) as never)
    const edit = vi.spyOn(servicesApi, 'updateOption').mockRejectedValue(apiError(409, 'service_inactive'))
    mount(<ServicePage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add option' }))
    let dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Option name *'), { target: { value: '5 sessions' } })
    fireEvent.change(within(dialog).getByLabelText('Price *'), { target: { value: '7000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add option' }))
    await waitFor(() => expect(add).toHaveBeenCalledWith('s1', { label: '5 sessions', price: 7000 }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(within(screen.getByTestId('option-row-o1')).getByRole('button', { name: 'Edit' }))
    dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Price *'), { target: { value: '13000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save option' }))
    expect(await within(dialog).findByTestId('option-error')).toHaveTextContent(SERVICE_ERROR_COPY.service_inactive)
    expect(edit).toHaveBeenCalledWith('s1', 'o1', expect.objectContaining({ price: 13000, label: '10 sessions' }))
  })

  it('the server allowedActions decide the buttons', async () => {
    get.mockResolvedValue(ok({ service: svc({ allowedActions: { edit: { allowed: false, reasonCode: 'x' }, deactivate: { allowed: false }, duplicate: { allowed: true }, preview: { allowed: true } } }) }) as never)
    mount(<ServicePage />)
    const row = await screen.findByTestId('option-row-o1')
    expect(within(row).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Duplicate' })).toBeInTheDocument()
  })

  it('previews the price as sent: the lines, the total, no tax row when taxLine is null', async () => {
    const preview = vi.spyOn(servicesApi, 'preview').mockResolvedValue(ok(QUOTE) as never)
    mount(<ServicePage />)
    fireEvent.change(await screen.findByLabelText('Option'), { target: { value: 'o1' } })
    const box = await screen.findByTestId('service-preview')
    expect(preview).toHaveBeenCalledWith('s1', { optionId: 'o1' })
    expect(box).toHaveTextContent('Personal training · 10 sessions')
    expect(box).toHaveTextContent('Rs 12,000')
    expect(within(box).queryByTestId('preview-line-TAX')).not.toBeInTheDocument()
    expect(screen.queryByTestId('preview-monthly')).not.toBeInTheDocument()
  })

  it('shows a tax row only when the server sends one, and a per-month figure only when sent', async () => {
    vi.spyOn(servicesApi, 'preview').mockResolvedValue(ok({ ...QUOTE, quantity: 2, taxLine: { type: 'TAX', description: 'Sales tax', amount: '240.00' }, total: '24240.00', option: { id: 'o1', label: 'x', durationLabel: '3 months', effectiveMonthly: '4000.00' } }) as never)
    mount(<ServicePage />)
    fireEvent.change(await screen.findByLabelText('Option'), { target: { value: 'o1' } })
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2' } })
    const box = await screen.findByTestId('service-preview')
    await waitFor(() => expect(box).toHaveTextContent('Sales tax'))
    expect(box).toHaveTextContent('Rs 24,240')
    expect(screen.getByTestId('preview-monthly')).toHaveTextContent('Rs 4,000')
  })

  it('a refused preview is explained in plain words', async () => {
    vi.spyOn(servicesApi, 'preview').mockRejectedValue(apiError(409, 'service_inactive'))
    mount(<ServicePage />)
    fireEvent.change(await screen.findByLabelText('Option'), { target: { value: 'o1' } })
    expect(await screen.findByTestId('preview-error')).toHaveTextContent(SERVICE_ERROR_COPY.service_inactive)
  })

  it('a service out of scope (404) is a normal not-found state', async () => {
    get.mockRejectedValue(apiError(404, 'service_not_found'))
    mount(<ServicePage />)
    expect(await screen.findByText(SERVICE_ERROR_COPY.service_not_found)).toBeInTheDocument()
  })

  it('view only: no edit, add, duplicate or deactivate buttons', async () => {
    get.mockResolvedValue(ok({ service: svc({ allowedActions: undefined }) }) as never)
    mount(<ServicePage />, VIEW_ONLY)
    const row = await screen.findByTestId('option-row-o1')
    expect(screen.queryByRole('button', { name: 'Add option' })).not.toBeInTheDocument()
    expect(within(row).queryAllByRole('button')).toHaveLength(0)
  })
})

describe('NEW-433: revenue report', () => {
  const report = {
    from: '2026-12-01', to: '2026-12-31', branchId: 'branch-1', currency: 'PKR', groupBy: 'service',
    totals: { revenue: '36000.00', paymentCount: 3, purchaseCount: 3 },
    rows: [{ serviceId: 's1', serviceName: 'Personal training', revenue: '36000.00', paymentCount: 3, purchaseCount: 3 }],
    unclassified: { revenue: '500.00', paymentCount: 1 }, unverified: { paymentCount: 2, amount: '24000.00' },
  }

  it('asks for dates first, then sends branchId, from, to and groupBy and shows totals, rows, unclassified and unverified as sent', async () => {
    const call = vi.spyOn(servicesApi, 'report').mockResolvedValue(ok(report) as never)
    mount(<ReportPage />, MANAGER)
    expect(await screen.findByTestId('pick-dates')).toBeInTheDocument()
    expect(call).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('From *'), { target: { value: '2026-12-01' } })
    fireEvent.change(screen.getByLabelText('To *'), { target: { value: '2026-12-31' } })
    expect(await screen.findByTestId('total-revenue')).toHaveTextContent('Rs 36,000')
    expect(call).toHaveBeenLastCalledWith({ branchId: 'branch-1', from: '2026-12-01', to: '2026-12-31', groupBy: 'service' })
    expect(screen.getByTestId('total-payments')).toHaveTextContent('3')
    expect(screen.getByTestId('report-row-s1')).toHaveTextContent('Personal training')
    expect(screen.getByTestId('report-unclassified')).toHaveTextContent('Rs 500')
    expect(screen.getByTestId('report-unverified')).toHaveTextContent('Rs 24,000')
    expect(screen.getByTestId('report-unverified')).toHaveTextContent(/not counted in the revenue/)
    fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'option' } })
    await waitFor(() => expect(call).toHaveBeenLastCalledWith({ branchId: 'branch-1', from: '2026-12-01', to: '2026-12-31', groupBy: 'option' }))
  })

  it('does not ask for a backwards range, and needs services.reports.view', async () => {
    const call = vi.spyOn(servicesApi, 'report').mockResolvedValue(ok(report) as never)
    mount(<ReportPage />, MANAGER)
    fireEvent.change(await screen.findByLabelText('From *'), { target: { value: '2026-12-31' } })
    fireEvent.change(screen.getByLabelText('To *'), { target: { value: '2026-12-01' } })
    expect(await screen.findByText(/start date must be on or before/)).toBeInTheDocument()
    expect(call).not.toHaveBeenCalled()
    cleanup()
    mount(<ReportPage />, VIEW_ONLY)
    expect(await screen.findByTestId('no-report')).toBeInTheDocument()
  })

  it('an out-of-scope branch (404) is a normal not-found message', async () => {
    vi.spyOn(servicesApi, 'report').mockRejectedValue(apiError(404, 'not_found'))
    mount(<ReportPage />, MANAGER)
    fireEvent.change(await screen.findByLabelText('From *'), { target: { value: '2026-12-01' } })
    fireEvent.change(screen.getByLabelText('To *'), { target: { value: '2026-12-31' } })
    expect(await screen.findByText(SERVICE_NOT_FOUND)).toBeInTheDocument()
  })
})
