/**
 * NEW-433: the reception sale, the purchases (list, detail, record payment, session use and restore,
 * cancel) and the member profile. The staff purchase list and detail are routes Agent A is still adding:
 * they are mocked here, and a 404 is a clean empty state. Money is whatever the mocked server sent.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, cleanup, configure } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import SellPage from '@/app/(dashboard)/gym/services/sell/page'
import PurchasesPage from '@/app/(dashboard)/gym/services/purchases/page'
import PurchasePage from '@/app/(dashboard)/gym/services/purchases/[id]/page'
import { SellServiceButton, MemberServicesTab, PaymentForCell } from '@/components/features/services/member-services'
import { servicesApi, servicePurchasesApi, type SaleResult, type ServicePurchase } from '@/lib/api/services'
import { paymentsApi } from '@/lib/api/payments'
import { actionsApi } from '@/lib/pricing/approval-tier'
import { organizationsApi } from '@/lib/api/organizations'
import { trainersApi } from '@/lib/api/trainers'
import { meApi, type MyContext } from '@/lib/api/me'
import { SERVICE_ERROR_COPY } from '@/lib/services/errors'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

configure({ asyncUtilTimeout: 4000 })
const toast = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'p1' }), usePathname: () => '/gym/services/sell', useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))

const apiError = (status: number, code: string, message = 'raw server text') => ({ response: { status, data: { code, message } } })
const opt = { id: 'o1', label: '10 sessions', durationType: null, durationValue: null, durationLabel: 'One-time', effectiveMonthly: null, price: '12000.00', currency: 'PKR', sessionCount: 10, trainerId: null, status: 'ACTIVE' }
const SERVICE = { id: 's1', name: 'Personal training', description: null, serviceType: 'PACKAGE', branchId: 'branch-1', status: 'ACTIVE', visibility: 'PUBLIC', pricingOptions: [opt] }
const QUOTE = { quoteId: 'q1', expiresAt: '2027-01-01T00:00:00Z', currency: 'PKR', quantity: 1, lines: [{ type: 'SERVICE', description: 'Personal training · 10 sessions', quantity: 1, unitAmount: '12000.00', amount: '12000.00' }], subtotal: '12000.00', discountTotal: 0, taxLine: null, total: '12000.00' }
const purchaseRow = (over: Partial<ServicePurchase> = {}): ServicePurchase => ({
  id: 'p1', userId: 'u1', branchId: 'branch-1', serviceId: 's1', optionId: 'o1', status: 'ACTIVE', amount: '12000.00', currency: 'PKR',
  remainingSessions: 8, createdAt: '2026-12-10T00:00:00Z', serviceName: 'Personal training', optionName: '10 sessions', memberName: 'Ali Raza', ...over,
})
const sale = (over: Partial<SaleResult> = {}): SaleResult => ({
  purchase: purchaseRow({ status: 'ACTIVE' }), quote: QUOTE,
  payment: { id: 'pay1', paymentFor: 'SERVICE', amount: '12000.00', currency: 'PKR', method: 'CASH', status: 'COMPLETED' },
  invoice: { id: 'inv1', invoiceNo: 'INV-77', status: 'PAID', currency: 'PKR', totalAmount: '12000.00', lines: [{ type: 'SERVICE', description: 'Personal training · 10 sessions', amount: '12000.00' }] },
  paymentRequired: false, ...over,
}) as SaleResult

const SELLER = withPermissions(frontDeskContext, ['services.view', 'services.sell', 'payments.record'])
const OPS = withPermissions(frontDeskContext, ['services.view', 'services.sessions.manage', 'services.cancel', 'payments.record', 'payments.view'])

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
  vi.spyOn(servicesApi, 'list').mockResolvedValue(ok({ services: [SERVICE], pagination: { page: 1, limit: 100, total: 1 } }) as never)
  vi.spyOn(servicesApi, 'preview').mockResolvedValue(ok(QUOTE) as never)
  vi.spyOn(organizationsApi, 'getMembers').mockResolvedValue(ok({ members: [{ id: 'u1', fullName: 'Ali Raza', email: 'ali@example.test', status: 'ACTIVE' }] }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockClear() })

async function fillSale(method?: string) {
  fireEvent.change(await screen.findByLabelText('Find the member'), { target: { value: 'ali' } })
  fireEvent.click(await screen.findByRole('option', { name: /Ali Raza/ }))
  await screen.findByRole('option', { name: 'Personal training' })
  fireEvent.change(screen.getByLabelText('Service *'), { target: { value: 's1' } })
  fireEvent.change(await screen.findByLabelText('Option *'), { target: { value: 'o1' } })
  if (method) fireEvent.change(screen.getByLabelText('Payment method *'), { target: { value: method } })
}

describe('NEW-433: reception sale', () => {
  it('shows the server preview, then sends ids, quantity, method and an idempotency key: no amount, no discount', async () => {
    const sell = vi.spyOn(servicesApi, 'sell').mockResolvedValue(ok(sale()) as never)
    mount(<SellPage />, SELLER)
    await fillSale('CARD')
    const preview = await screen.findByTestId('service-preview')
    expect(preview).toHaveTextContent('Rs 12,000')
    expect(within(preview).queryByTestId('preview-line-TAX')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    await waitFor(() => expect(sell).toHaveBeenCalledTimes(1))
    const body = sell.mock.calls[0][0]
    expect(body).toMatchObject({ memberId: 'u1', serviceId: 's1', optionId: 'o1', quantity: 2, method: 'CARD' })
    expect(typeof body.idempotencyKey).toBe('string')
    expect(body.idempotencyKey.length).toBeGreaterThan(8)
    expect(body).not.toHaveProperty('amount')
    expect(body).not.toHaveProperty('discountIds')
  })

  it('shows the returned invoice lines and the payment state; no awaiting-verification note when verified', async () => {
    vi.spyOn(servicesApi, 'sell').mockResolvedValue(ok(sale()) as never)
    mount(<SellPage />, SELLER)
    await fillSale()
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    const result = await screen.findByTestId('sale-result')
    expect(result).toHaveTextContent('Personal training · 10 sessions')
    expect(result).toHaveTextContent('Rs 12,000')
    expect(screen.getByTestId('sale-invoice')).toHaveTextContent('INV-77 · PAID')
    expect(screen.getByTestId('sale-payment')).toHaveTextContent('Paid and verified')
    expect(screen.queryByTestId('awaiting-verification')).not.toBeInTheDocument()
  })

  it('says "awaiting verification" when the server says payment is required', async () => {
    vi.spyOn(servicesApi, 'sell').mockResolvedValue(ok(sale({ paymentRequired: true, purchase: purchaseRow({ status: 'PENDING' }), payment: { id: 'pay1', paymentFor: 'SERVICE', amount: '12000.00', currency: 'PKR', method: 'CASH', status: 'STAFF_COLLECTED' }, invoice: null })) as never)
    mount(<SellPage />, SELLER)
    await fillSale()
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    expect(await screen.findByTestId('awaiting-verification')).toBeInTheDocument()
    expect(screen.getByTestId('sale-payment')).toHaveTextContent('Collected, awaiting verification')
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sold: awaiting verification' }))
  })

  it('a retry of the same sale reuses the key; changed details get a new one', async () => {
    const sell = vi.spyOn(servicesApi, 'sell').mockRejectedValueOnce({ response: { status: 500, data: {} } }).mockRejectedValueOnce({ response: { status: 500, data: {} } }).mockResolvedValue(ok(sale()) as never)
    mount(<SellPage />, SELLER)
    await fillSale('CASH')
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    await waitFor(() => expect(sell).toHaveBeenCalledTimes(1))
    await screen.findByTestId('sale-error')
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    await waitFor(() => expect(sell).toHaveBeenCalledTimes(2))
    expect(sell.mock.calls[1][0].idempotencyKey).toBe(sell.mock.calls[0][0].idempotencyKey)
    await screen.findByTestId('sale-error')
    fireEvent.change(screen.getByLabelText('Payment method *'), { target: { value: 'POS' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    await waitFor(() => expect(sell).toHaveBeenCalledTimes(3))
    expect(sell.mock.calls[2][0].idempotencyKey).not.toBe(sell.mock.calls[0][0].idempotencyKey)
  })

  it('idempotency_key_reuse starts a new key on the next try', async () => {
    const sell = vi.spyOn(servicesApi, 'sell').mockRejectedValueOnce(apiError(422, 'idempotency_key_reuse')).mockResolvedValue(ok(sale()) as never)
    mount(<SellPage />, SELLER)
    await fillSale()
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    expect(await screen.findByTestId('sale-error')).toHaveTextContent(SERVICE_ERROR_COPY.idempotency_key_reuse)
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    await waitFor(() => expect(sell).toHaveBeenCalledTimes(2))
    expect(sell.mock.calls[1][0].idempotencyKey).not.toBe(sell.mock.calls[0][0].idempotencyKey)
  })

  it('a stale quote asks for a fresh price and says so', async () => {
    vi.spyOn(servicesApi, 'sell').mockRejectedValue(apiError(409, 'stale_quote'))
    mount(<SellPage />, SELLER)
    await fillSale()
    const before = (servicesApi.preview as ReturnType<typeof vi.fn>).mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    expect(await screen.findByTestId('sale-error')).toHaveTextContent(SERVICE_ERROR_COPY.stale_quote)
    await waitFor(() => expect((servicesApi.preview as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(before))
  })

  it.each([
    ['gender_out_of_scope', 403, "outside the members you manage"],
    ['service_inactive', 409, SERVICE_ERROR_COPY.service_inactive],
    ['service_not_found', 404, SERVICE_ERROR_COPY.service_not_found],
  ])('shows %s in plain words', async (code, status, text) => {
    vi.spyOn(servicesApi, 'sell').mockRejectedValue(apiError(status as number, code as string))
    mount(<SellPage />, SELLER)
    await fillSale()
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    expect(await screen.findByTestId('sale-error')).toHaveTextContent(text as string)
  })

  it('without services.sell the Sell page offers nothing', async () => {
    mount(<SellPage />, withPermissions(frontDeskContext, ['services.view']))
    expect(await screen.findByTestId('no-sell')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Record sale' })).not.toBeInTheDocument()
  })

  it('from a member profile the member is fixed and the sale carries their id', async () => {
    const sell = vi.spyOn(servicesApi, 'sell').mockResolvedValue(ok(sale()) as never)
    mount(<SellServiceButton memberId="u1" memberName="Ali Raza" />, SELLER)
    fireEvent.click(await screen.findByTestId('sell-service-button'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Ali Raza')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Find the member')).not.toBeInTheDocument()
    await within(dialog).findByRole('option', { name: 'Personal training' })
    fireEvent.change(within(dialog).getByLabelText('Service *'), { target: { value: 's1' } })
    fireEvent.change(await within(dialog).findByLabelText('Option *'), { target: { value: 'o1' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record sale' }))
    await waitFor(() => expect(sell).toHaveBeenCalled())
    expect(sell.mock.calls[0][0]).toMatchObject({ memberId: 'u1', serviceId: 's1', optionId: 'o1', method: 'CASH' })
  })

  it('the Sell button is not shown without services.sell', async () => {
    mount(<SellServiceButton memberId="u1" />, withPermissions(frontDeskContext, ['services.view']))
    await waitFor(() => expect(meApi.getContext).toHaveBeenCalled())
    expect(screen.queryByTestId('sell-service-button')).not.toBeInTheDocument()
  })
})

describe('NEW-433: purchases list', () => {
  it('a failed list is an error with words (the route is real, there is no "not available yet" state)', async () => {
    vi.spyOn(servicePurchasesApi, 'list').mockRejectedValue(apiError(500, 'server_error'))
    mount(<PurchasesPage />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('an empty list says nothing has been sold', async () => {
    vi.spyOn(servicePurchasesApi, 'list').mockResolvedValue(ok({ purchases: [], pagination: { page: 1, limit: 20, total: 0 } }) as never)
    mount(<PurchasesPage />)
    expect(await screen.findByText('No purchases')).toBeInTheDocument()
  })

  it('lists purchases per branch with the status filter', async () => {
    const list = vi.spyOn(servicePurchasesApi, 'list').mockResolvedValue(ok({ purchases: [purchaseRow()], pagination: { page: 1, limit: 20, total: 1 } }) as never)
    mount(<PurchasesPage />)
    const row = await screen.findByTestId('purchase-row-p1')
    expect(row).toHaveTextContent('Personal training · 10 sessions')
    expect(row).toHaveTextContent('Ali Raza')
    expect(row).toHaveTextContent('Rs 12,000')
    expect(list).toHaveBeenLastCalledWith({ branchId: 'branch-1', page: 1, limit: 20 })
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'PENDING' } })
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ branchId: 'branch-1', status: 'PENDING', page: 1, limit: 20 }))
  })

  it('the API layer calls the real staff routes and passes every error through', async () => {
    const axios = (await import('@/lib/api/client')).default
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: ok({ purchases: [] }) } as never)
    await servicePurchasesApi.list({ branchId: 'branch-1', memberId: 'u1' })
    expect(get).toHaveBeenLastCalledWith('/host/services/purchases', { params: { branchId: 'branch-1', memberId: 'u1' } })
    get.mockResolvedValueOnce({ data: ok({ purchase: purchaseRow() }) } as never)
    await servicePurchasesApi.get('p1')
    expect(get).toHaveBeenLastCalledWith('/host/services/purchases/p1')
    get.mockRejectedValueOnce(apiError(404, undefined as never))
    await expect(servicePurchasesApi.list({})).rejects.toBeTruthy()
    get.mockRejectedValueOnce(apiError(404, 'service_purchase_not_found'))
    await expect(servicePurchasesApi.get('x')).rejects.toBeTruthy()
  })

  it('the member profile Services tab shows the empty state and the rows', async () => {
    vi.spyOn(servicePurchasesApi, 'list').mockResolvedValue(ok({ purchases: [] }) as never)
    mount(<MemberServicesTab memberId="u1" />)
    expect(await screen.findByTestId('member-services-empty')).toBeInTheDocument()
    cleanup()
    const list = vi.spyOn(servicePurchasesApi, 'list').mockResolvedValue(ok({ purchases: [purchaseRow()] }) as never)
    mount(<MemberServicesTab memberId="u1" />)
    expect(await screen.findByTestId('member-service-p1')).toHaveTextContent('8 sessions left')
    expect(list).toHaveBeenCalledWith({ memberId: 'u1' })
  })
})

describe('NEW-433: purchase detail and actions', () => {
  const A = { allowed: true, reasonCode: null }
  const ALL_ALLOWED = { view: A, recordPayment: A, useSession: A, restoreSession: A, cancel: A }
  /** The staff detail as the server sends it (e13f2dc): allowedActions on the purchase unless a test sets its own. */
  const detail = (purchase: ServicePurchase, extra: Record<string, unknown> = {}) =>
    vi.spyOn(servicePurchasesApi, 'get').mockResolvedValue(ok({ purchase: { allowedActions: ALL_ALLOWED, ...purchase }, ...extra }) as never)

  it('shows the invoice lines and payment state as sent', async () => {
    detail(purchaseRow(), { invoice: sale().invoice, payment: sale().payment })
    mount(<PurchasePage />, OPS)
    expect(await screen.findByTestId('purchase-title')).toHaveTextContent('Personal training · 10 sessions')
    expect(screen.getByTestId('sessions-left')).toHaveTextContent('8')
    expect(screen.getByTestId('payment-state')).toHaveTextContent('Paid and verified')
    expect(screen.getByTestId('purchase-invoice')).toHaveTextContent('INV-77')
    expect(screen.getByTestId('purchase-invoice')).toHaveTextContent('Rs 12,000')
  })

  it('Record payment posts a SERVICE payment with the exact quoted amount and the quote id, with an idempotency key', async () => {
    detail(purchaseRow({ status: 'PENDING', quoteId: 'q9', remainingSessions: 10 }))
    const pay = vi.spyOn(paymentsApi, 'recordPayment').mockResolvedValue(ok({ payment: {}, invoice: null }) as never)
    mount(<PurchasePage />, OPS)
    fireEvent.click(await screen.findByRole('button', { name: 'Record payment' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByTestId('payment-amount')).toHaveTextContent('Rs 12,000')
    expect(within(dialog).queryByRole('textbox', { name: /amount/i })).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('Payment method *'), { target: { value: 'BANK_TRANSFER' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    await waitFor(() => expect(pay).toHaveBeenCalledTimes(1))
    expect(pay.mock.calls[0][0]).toEqual({ userId: 'u1', paymentFor: 'SERVICE', referenceEntityId: 'p1', quoteId: 'q9', branchId: 'branch-1', amount: 12000, method: 'BANK_TRANSFER' })
    expect(typeof pay.mock.calls[0][1]).toBe('string')
  })

  it('without the quote id from the server it cannot record a payment, and says why', async () => {
    detail(purchaseRow({ status: 'PENDING', quoteId: null }))
    const pay = vi.spyOn(paymentsApi, 'recordPayment')
    mount(<PurchasePage />, OPS)
    fireEvent.click(await screen.findByRole('button', { name: 'Record payment' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByTestId('no-quote-note')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Record payment' })).toBeDisabled()
    expect(pay).not.toHaveBeenCalled()
  })

  it.each(['quote_amount_mismatch', 'pending_payment_exists'])('%s on Record payment is shown in plain words', async (code) => {
    detail(purchaseRow({ status: 'PENDING', quoteId: 'q9' }))
    vi.spyOn(paymentsApi, 'recordPayment').mockRejectedValue(apiError(409, code))
    mount(<PurchasePage />, OPS)
    fireEvent.click(await screen.findByRole('button', { name: 'Record payment' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    expect(await within(dialog).findByTestId('payment-error')).toHaveTextContent(SERVICE_ERROR_COPY[code])
  })

  it('uses and restores sessions with quantity and reason', async () => {
    detail(purchaseRow())
    const use = vi.spyOn(servicesApi, 'useSessions').mockResolvedValue(ok({ purchaseId: 'p1', status: 'ACTIVE', remainingSessions: 6, allowedActions: { use: A, restore: A } }) as never)
    const restore = vi.spyOn(servicesApi, 'restoreSessions').mockResolvedValue(ok({ purchaseId: 'p1', status: 'ACTIVE', remainingSessions: 7, allowedActions: { use: A, restore: { allowed: false, reasonCode: 'restore_exceeds_used_sessions' } } }) as never)
    mount(<PurchasePage />, OPS)
    fireEvent.click(await screen.findByRole('button', { name: 'Use sessions' }))
    let dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Number of sessions *'), { target: { value: '2' } })
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Attended Tuesday' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use sessions' }))
    await waitFor(() => expect(use).toHaveBeenCalledWith('p1', { quantity: 2, reason: 'Attended Tuesday' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Restore sessions' }))
    dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore sessions' }))
    await waitFor(() => expect(restore).toHaveBeenCalledWith('p1', { quantity: 1 }))
  })

  it.each(['insufficient_sessions', 'restore_exceeds_used_sessions', 'invalid_session_quantity', 'service_purchase_not_active', 'sessions_not_applicable'])('%s on a session change is shown in plain words', async (code) => {
    detail(purchaseRow())
    vi.spyOn(servicesApi, 'useSessions').mockRejectedValue(apiError(code === 'invalid_session_quantity' ? 422 : 409, code))
    mount(<PurchasePage />, OPS)
    fireEvent.click(await screen.findByRole('button', { name: 'Use sessions' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use sessions' }))
    expect(await within(dialog).findByTestId('session-error')).toHaveTextContent(SERVICE_ERROR_COPY[code])
  })

  it('session buttons are not shown for a purchase with no session count', async () => {
    detail(purchaseRow({ remainingSessions: null }))
    mount(<PurchasePage />, OPS)
    await screen.findByTestId('purchase-actions')
    expect(screen.queryByRole('button', { name: 'Use sessions' })).not.toBeInTheDocument()
  })

  it('the server alone decides: a cancelled purchase it marks not allowed has disabled buttons with its reason, and the use/restore reason codes have words', async () => {
    const no = (reasonCode: string) => ({ allowed: false, reasonCode })
    detail(purchaseRow({ status: 'CANCELLED', allowedActions: { view: A, recordPayment: no('service_purchase_not_active'), useSession: no('insufficient_sessions'), restoreSession: no('restore_exceeds_used_sessions'), cancel: no('service_purchase_not_cancellable') } as never }))
    mount(<PurchasePage />, OPS)
    expect(await screen.findByRole('button', { name: 'Use sessions' })).toHaveAttribute('title', 'No sessions are left.')
    expect(screen.getByRole('button', { name: 'Restore sessions' })).toHaveAttribute('title', 'There are no used sessions to give back.')
    expect(screen.getByRole('button', { name: 'Cancel purchase' })).toBeDisabled()
  })

  it('shows the session history from sessionEvents as sent', async () => {
    detail(purchaseRow(), { sessionEvents: [
      { id: 'e2', eventType: 'SESSION_RESTORED', quantity: 1, reason: 'Wrong day', actorUserId: 'a1', beforeBalance: 7, afterBalance: 8, createdAt: '2026-12-12T00:00:00Z' },
      { id: 'e1', eventType: 'SESSION_USED', quantity: 3, reason: null, actorUserId: 'a1', beforeBalance: 10, afterBalance: 7, createdAt: '2026-12-11T00:00:00Z' },
    ] })
    mount(<PurchasePage />, OPS)
    const events = await screen.findByTestId('session-events')
    expect(within(events).getByTestId('session-event-e1')).toHaveTextContent('Sessions used · 3')
    expect(within(events).getByTestId('session-event-e1')).toHaveTextContent('10 → 7')
    expect(within(events).getByTestId('session-event-e2')).toHaveTextContent('Sessions restored · 1 · Wrong day')
  })

  it('no history card without sessionEvents', async () => {
    detail(purchaseRow(), { sessionEvents: [] })
    mount(<PurchasePage />, OPS)
    await screen.findByTestId('purchase-actions')
    expect(screen.queryByTestId('session-events')).not.toBeInTheDocument()
  })

  it('cancelling needs a reason, and a refund goes through the existing Payments screen', async () => {
    detail(purchaseRow())
    const cancel = vi.spyOn(servicesApi, 'cancelPurchase').mockResolvedValue(ok({}) as never)
    mount(<PurchasePage />, OPS)
    expect(await screen.findByRole('link', { name: 'Refund from Payments' })).toHaveAttribute('href', '/gym/payments')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel purchase' }))
    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Cancel purchase' })
    expect(confirm).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText('Reason *'), { target: { value: 'Member moved away' } })
    fireEvent.click(confirm)
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('p1', 'Member moved away'))
  })

  it('purchase_not_cancellable is shown in plain words', async () => {
    detail(purchaseRow())
    vi.spyOn(servicesApi, 'cancelPurchase').mockRejectedValue(apiError(409, 'purchase_not_cancellable'))
    mount(<PurchasePage />, OPS)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel purchase' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Reason *'), { target: { value: 'Member moved away' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel purchase' }))
    expect(await within(dialog).findByText(SERVICE_ERROR_COPY.purchase_not_cancellable)).toBeInTheDocument()
  })

  it('the staff allowedActions switch each button off with a reason', async () => {
    const off = { allowed: false, reasonCode: 'service_payment_decision_required' }
    detail(purchaseRow({ allowedActions: { view: { allowed: true }, recordPayment: { allowed: false, reasonCode: 'x' }, useSession: off, restoreSession: { allowed: true }, cancel: off } as never }))
    const use = vi.spyOn(servicesApi, 'useSessions')
    mount(<PurchasePage />, OPS)
    const useBtn = await screen.findByRole('button', { name: 'Use sessions' })
    expect(useBtn).toBeDisabled()
    expect(useBtn).toHaveAttribute('title', 'Verify or reject the waiting payment first.')
    expect(screen.getByRole('button', { name: 'Restore sessions' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Cancel purchase' })).toBeDisabled()
    fireEvent.click(useBtn)
    expect(use).not.toHaveBeenCalled()
  })

  it('has no request tier: a REQUEST row in the tier lookup changes nothing', async () => {
    tiers = [{ actionKey: 'services.cancel', tier: 'REQUEST' }]
    detail(purchaseRow())
    mount(<PurchasePage />, OPS)
    expect(await screen.findByRole('button', { name: 'Cancel purchase' })).toBeEnabled()
    expect(screen.queryByTestId('tier-note')).not.toBeInTheDocument()
  })

  it('an action the server did not send is not shown, whatever the CMS permission says', async () => {
    detail(purchaseRow({ allowedActions: { view: A } as never }))
    mount(<PurchasePage />, OPS)
    await screen.findByTestId('purchase-actions')
    expect(within(screen.getByTestId('purchase-actions')).queryAllByRole('button')).toHaveLength(0)
  })

  it('a wrong purchase is not found', async () => {
    vi.spyOn(servicePurchasesApi, 'get').mockRejectedValue(apiError(404, 'service_purchase_not_found'))
    mount(<PurchasePage />, OPS)
    expect(await screen.findByText(SERVICE_ERROR_COPY.service_purchase_not_found)).toBeInTheDocument()
  })
})

describe('NEW-433: SERVICE rows in the member profile payments', () => {
  const payment = (over: Record<string, unknown> = {}) => ({
    id: 'pay1', userId: 'u1', paymentFor: 'SERVICE', amount: 12000, currency: 'PKR', method: 'CASH', status: 'COMPLETED', createdAt: '2026-12-10T00:00:00Z',
    servicePurchase: { id: 'p1', serviceName: 'Personal training', optionName: '10 sessions' },
    invoice: { id: 'inv1', invoiceNo: 'INV-77', totalAmount: '12000.00', currency: 'PKR', lines: [{ type: 'SERVICE', description: 'Personal training · 10 sessions', amount: '12000.00' }] }, ...over,
  })

  it('shows the service, the option, a link to the purchase and the invoice lines as sent', () => {
    render(<PaymentForCell payment={payment() as never} />)
    const cell = screen.getByTestId('service-payment-pay1')
    expect(cell).toHaveTextContent('Service · Personal training · 10 sessions')
    expect(within(cell).getByRole('link', { name: 'View purchase' })).toHaveAttribute('href', '/gym/services/purchases/p1')
    expect(cell).toHaveTextContent('INV-77')
    expect(cell).toHaveTextContent('Rs 12,000')
  })

  it('a SERVICE payment with no extra context still reads "Service"; other payments are unchanged', () => {
    render(<PaymentForCell payment={payment({ servicePurchase: null, invoice: null }) as never} />)
    expect(screen.getByTestId('service-payment-pay1')).toHaveTextContent('Service')
    cleanup()
    render(<PaymentForCell payment={payment({ paymentFor: 'MEMBERSHIP' }) as never} />)
    expect(screen.getByText('MEMBERSHIP')).toBeInTheDocument()
    expect(screen.queryByTestId('service-payment-pay1')).not.toBeInTheDocument()
  })
})
