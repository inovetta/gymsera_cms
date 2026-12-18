import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, within, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PaymentsPage from '@/app/(dashboard)/gym/payments/page'
import PurchasePage from '@/app/(dashboard)/gym/services/purchases/[id]/page'
import { ReceiptDialog } from '@/components/features/ledger/receipt-dialog'
import { paymentsApi } from '@/lib/api/payments'
import { servicePurchasesApi } from '@/lib/api/services'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { frontDeskContext, withPermissions } from '../fixtures/context'

/**
 * NEW-433 at 52e7c3f: staff GET /payments (list) and /payments/:id (detail) carry `servicePurchase` and `invoice` on SERVICE rows;
 * broken links come back as null. There is no staff renew route: renewal is member-only (`/me/services/:id/renew*`), so the CMS has no renew flow.
 */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useParams: () => ({ id: 'p1' }), usePathname: () => '/gym/services/purchases/p1' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'u', role: 'MEMBER' }, logout: vi.fn(), isPlatformAdmin: false, isGymHost: false, isBranchManager: false }) }))

const servicePayment = (over: Record<string, unknown> = {}) => ({
  id: 'pay1', userId: 'u1', paymentFor: 'SERVICE', amount: 12000, currency: 'PKR', method: 'CASH', status: 'COMPLETED', branchId: 'branch-1',
  createdAt: '2026-12-10T00:00:00Z', user: { fullName: 'Ali Raza' },
  servicePurchase: { id: 'p1', branchId: 'branch-1', serviceId: 's1', optionId: 'o1', serviceName: 'Personal training', optionName: '10 sessions', trainerId: 't1', trainerName: 'Alice K.', status: 'ACTIVE', amount: '12000.00', currency: 'PKR', periodStart: '2026-12-10', periodEnd: null, remainingSessions: 10 },
  invoice: { id: 'inv1', invoiceNo: 'INV-77', invoiceType: 'SERVICE', status: 'PAID', subtotal: '12000.00', discountAmount: '0.00', taxAmount: '0.00', totalAmount: '12000.00', dueDate: null, paidAt: '2026-12-10', currency: 'PKR', lines: [{ id: 'l1', type: 'SERVICE', description: 'Personal training · 10 sessions', quantity: 1, unitAmount: '12000.00', amount: '12000.00', currency: 'PKR' }] },
  ...over,
})
const ctx = withPermissions(frontDeskContext, ['payments.view', 'services.view'])
const wrap = (node: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>)

beforeEach(() => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ctx) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' }, subscription: null }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [{ id: 'branch-1', branchName: 'Uptown' }] }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('NEW-433: staff Payments with SERVICE context', () => {
  it('a SERVICE row names the service, option and trainer, links to the purchase and shows the server invoice lines', async () => {
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [servicePayment()] }) as never)
    wrap(<PaymentsPage />)
    const cell = await screen.findByTestId('service-payment-pay1')
    expect(cell).toHaveTextContent('Service · Personal training · 10 sessions · Alice K.')
    expect(within(cell).getByRole('link', { name: 'View purchase' })).toHaveAttribute('href', '/gym/services/purchases/p1')
    expect(cell).toHaveTextContent('INV-77')
    expect(cell).toHaveTextContent('Rs 12,000')
  })

  it('broken links (null context) still read "Service" with no link, and a membership row is unchanged', async () => {
    vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [
      servicePayment({ servicePurchase: null, invoice: null }),
      { id: 'pay2', userId: 'u2', paymentFor: 'MEMBERSHIP', amount: 3000, currency: 'PKR', method: 'CASH', status: 'COMPLETED', branchId: 'branch-1', createdAt: '2026-12-10T00:00:00Z', user: { fullName: 'Sara Khan' } },
    ] }) as never)
    wrap(<PaymentsPage />)
    const cell = await screen.findByTestId('service-payment-pay1')
    expect(cell).toHaveTextContent('Service')
    expect(within(cell).queryByRole('link')).toBeNull()
    expect(screen.queryByTestId('service-payment-pay2')).toBeNull()
  })

  it('the receipt (payment detail) names what the SERVICE payment paid for and its invoice number', async () => {
    vi.spyOn(paymentsApi, 'getPayment').mockResolvedValue(ok({ payment: servicePayment() }) as never)
    wrap(<ReceiptDialog paymentId="pay1" gymName="Iron Gym" branchName="Uptown" onClose={() => {}} />)
    const receipt = await screen.findByTestId('payment-receipt')
    expect(receipt).toHaveTextContent('Personal training · 10 sessions')
    expect(receipt).toHaveTextContent('INV-77')
  })

  it('the purchase page shows the trainer and the payment method from the staff detail', async () => {
    vi.spyOn(servicePurchasesApi, 'get').mockResolvedValue(ok({
      purchase: { id: 'p1', userId: 'u1', branchId: 'branch-1', serviceId: 's1', optionId: 'o1', trainerId: 't1', trainerName: 'Alice K.', status: 'ACTIVE', amount: '12000.00', currency: 'PKR', remainingSessions: 10, serviceName: 'Personal training', optionName: '10 sessions', allowedActions: { view: { allowed: true, reasonCode: null } } },
      payment: { id: 'pay1', status: 'COMPLETED', amount: '12000.00', currency: 'PKR', method: 'BANK_TRANSFER', businessDate: '2026-12-10' }, invoice: null, sessionEvents: [],
    }) as never)
    wrap(<PurchasePage />)
    expect(await screen.findByTestId('purchase-trainer')).toHaveTextContent('Alice K.')
    expect(screen.getByTestId('payment-state')).toHaveTextContent('BANK TRANSFER')
  })
})
