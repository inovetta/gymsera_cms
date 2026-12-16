/**
 * NEW-432: the server's lines everywhere money is itemised (charge breakdown, invoice), the shared
 * scrolling dialog, and the helpers that read a plan whose server may not know pricing options.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import InvoicesPage from '@/app/(dashboard)/gym/invoices/page'
import { ChargeBreakdown } from '@/components/features/payments/charge-breakdown'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { ScrollDialog, ScrollDialogBody, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle } from '@/components/ui/scroll-dialog'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { invoicesApi } from '@/lib/api/invoices'
import { meApi } from '@/lib/api/me'
import { organizationsApi } from '@/lib/api/organizations'
import { readCharge } from '@/lib/payments/charge'
import { cardPrice, hasPricingContract, mayDo, optionDuration, visibleSavings } from '@/lib/pricing/options'
import { presetFor } from '@/lib/pricing/duration-presets'
import { ok } from '../fixtures/team'
import { ownerContext } from '../fixtures/context'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'user-1', role: 'GYM_HOST' }, isPlatformAdmin: false, isGymHost: true, isBranchManager: false, logout: vi.fn() }),
}))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const text = (el: HTMLElement) => (el.textContent ?? '').replace(/ /g, ' ')
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
afterEach(() => vi.restoreAllMocks())

const LINES = [
  { type: 'MEMBERSHIP', description: 'Premium, 3 months', quantity: 1, unitAmount: '12000.00', amount: '12000.00' },
  { type: 'DISCOUNT', description: 'Duration discount', amount: '-600.00' },
  { type: 'JOINING_FEE', description: 'Joining fee', amount: '1500.00' },
  { type: 'SECURITY_DEPOSIT', description: 'Security deposit', amount: '500.00' },
]

describe('NEW-432: PriceLines', () => {
  it('shows each line as the server sent it, a discount negative, and the server total', () => {
    render(<PriceLines lines={LINES} total="13400.00" currency="PKR" />)
    expect(text(screen.getByTestId('line-DISCOUNT'))).toContain('-Rs 600')
    expect(text(screen.getByTestId('line-SECURITY_DEPOSIT'))).toContain('Security deposit')
    expect(text(screen.getByTestId('lines-total'))).toBe('TotalRs 13,400')
  })

  it('shows no tax row without a tax line, and one when the server sent it', () => {
    const { rerender } = render(<PriceLines lines={LINES} taxLine={null} total="13400.00" />)
    expect(screen.queryByTestId('line-TAX')).not.toBeInTheDocument()
    rerender(<PriceLines lines={LINES} taxLine={{ type: 'TAX', description: 'Sales tax', amount: '200.00' }} total="13600.00" />)
    expect(text(screen.getByTestId('line-TAX'))).toContain('Rs 200')
  })

  it('does not add a total of its own: with none given it shows none', () => {
    render(<PriceLines lines={LINES} />)
    expect(screen.queryByTestId('lines-total')).not.toBeInTheDocument()
  })
})

describe('NEW-432: ChargeBreakdown with the server lines', () => {
  const wrap = (node: React.ReactElement) => render(<QueryClientProvider client={client()}>{node}</QueryClientProvider>)

  it('shows the lines when the preview carries them, keeping the server total', async () => {
    vi.spyOn(subscriptionsApi, 'previewSubscription').mockResolvedValue(
      ok({ price: 12000, joiningFee: 1500, securityFee: 500, total: 13400, isNewMember: true, lines: LINES, taxLine: null }) as never
    )
    wrap(<ChargeBreakdown planId="p1" branchId="b1" userId="u1" />)
    expect(await screen.findByTestId('charge-line-DISCOUNT')).toBeInTheDocument()
    expect(screen.getByTestId('charge-total')).toHaveTextContent('13,400')
    expect(screen.queryByTestId('charge-plan')).not.toBeInTheDocument()
  })

  it('keeps the three fixed rows when the preview has no lines (an older API)', async () => {
    vi.spyOn(subscriptionsApi, 'previewSubscription').mockResolvedValue(
      ok({ price: 2500, joiningFee: 1500, securityFee: 250, total: 4250, isNewMember: true }) as never
    )
    wrap(<ChargeBreakdown planId="p1" branchId="b1" userId="u1" />)
    expect(await screen.findByTestId('charge-plan')).toHaveTextContent('2,500')
    expect(screen.getByTestId('charge-total')).toHaveTextContent('4,250')
    expect(screen.queryByTestId('charge-line-DISCOUNT')).not.toBeInTheDocument()
  })

  it('readCharge passes lines and a tax line through and ignores a malformed one', () => {
    const c = readCharge({ price: 1, total: 1, lines: LINES, taxLine: { type: 'TAX', description: 'Tax', amount: '1.00' }, durationLabel: '3 months' })!
    expect(c.lines).toHaveLength(4)
    expect(c.taxLine?.type).toBe('TAX')
    expect(c.durationLabel).toBe('3 months')
    const plain = readCharge({ price: 1, total: 1, lines: [], taxLine: null })!
    expect(plain.lines).toBeUndefined()
    expect(plain.taxLine).toBeUndefined()
  })
})

describe('NEW-432: invoice lines', () => {
  const base = {
    id: 'i1', userId: 'u1', invoiceNo: 'INV-1', invoiceType: 'MEMBERSHIP', subtotal: 13400, totalAmount: 13400,
    status: 'PAID', createdAt: '2026-10-01T10:00:00.000Z', user: { fullName: 'Ali Raza' }, currency: 'PKR',
  }
  const open = async (invoice: Record<string, unknown>) => {
    vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ownerContext) as never)
    vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' }, subscription: null }) as never)
    vi.spyOn(invoicesApi, 'getInvoices').mockResolvedValue(ok({ invoices: [invoice] }) as never)
    render(<QueryClientProvider client={client()}><InvoicesPage /></QueryClientProvider>)
    fireEvent.click(await screen.findByTitle('View invoice'))
    return screen.findByRole('dialog')
  }

  it('lists the lines with a negative discount and the total, and no tax row for a null taxLine', async () => {
    const dialog = await open({ ...base, lines: LINES, taxLine: null })
    const lines = within(dialog).getByTestId('invoice-lines')
    expect(text(within(lines).getByTestId('invoice-line-DISCOUNT'))).toContain('-Rs 600')
    expect(within(lines).queryByTestId('invoice-line-TAX')).not.toBeInTheDocument()
    expect(text(within(lines).getByTestId('invoice-lines-total'))).toBe('TotalRs 13,400')
  })

  it('an invoice without lines keeps its subtotal and total', async () => {
    const dialog = await open(base)
    expect(within(dialog).queryByTestId('invoice-lines')).not.toBeInTheDocument()
    expect(within(dialog).getByText('Subtotal')).toBeInTheDocument()
  })

  it('the invoice dialog keeps its close button in a footer outside the scrolling body', async () => {
    const dialog = await open({ ...base, lines: LINES })
    const body = within(dialog).getByTestId('scroll-dialog-body')
    expect(body).toHaveClass('overflow-y-auto')
    const close = within(dialog).getAllByRole('button', { name: /close/i }).find((b) => !b.className.includes('absolute'))!
    expect(body.contains(close)).toBe(false)
  })
})

describe('NEW-432: ScrollDialog', () => {
  it('is never taller than the window; only the body scrolls; header and footer stay outside it', () => {
    render(
      <ScrollDialog open onOpenChange={() => {}} size="lg">
        <ScrollDialogHeader><ScrollDialogTitle>Title</ScrollDialogTitle></ScrollDialogHeader>
        <ScrollDialogBody><div style={{ height: 4000 }}>tall</div></ScrollDialogBody>
        <ScrollDialogFooter><button>Save</button></ScrollDialogFooter>
      </ScrollDialog>
    )
    const dialog = screen.getByTestId('scroll-dialog')
    expect(dialog.className).toContain('max-h-[calc(100dvh-2rem)]')
    expect(dialog).toHaveClass('flex', 'flex-col', 'overflow-hidden', 'max-w-lg')
    const body = screen.getByTestId('scroll-dialog-body')
    expect(body).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto')
    expect(body.contains(screen.getByRole('button', { name: 'Save' }))).toBe(false)
    expect(body.contains(screen.getByText('Title'))).toBe(false)
  })
})

describe('NEW-432: reading a plan without the contract', () => {
  const bare = { price: '4000.00' } as never
  it('shows the plan price, no from, no savings, and offers nothing', () => {
    expect(cardPrice(bare)).toEqual({ amount: '4000.00', from: false })
    expect(visibleSavings(bare)).toBeNull()
    expect(hasPricingContract(bare)).toBe(false)
    expect(mayDo(bare, 'add')).toBe(false)
  })

  it('"from" needs more than one active option; zero savings are hidden', () => {
    const o = (id: string, status = 'ACTIVE') => ({ id, status }) as never
    expect(cardPrice({ price: 5, startingPrice: '3', pricingOptions: [o('a'), o('b')] } as never)).toEqual({ amount: '3', from: true })
    expect(cardPrice({ price: 5, startingPrice: '3', pricingOptions: [o('a'), o('b', 'INACTIVE')] } as never)).toEqual({ amount: '3', from: false })
    expect(visibleSavings({ savings: { amount: '0.00', percent: '0' } } as never)).toBeNull()
  })

  it('an option action beats the plan action; the server label wins over the fallback', () => {
    const plan = { allowedActions: { pricingOptions: { edit: { allowed: true } } } } as never
    expect(mayDo(plan, 'edit')).toBe(true)
    expect(mayDo(plan, 'edit', { allowedActions: { edit: { allowed: false, reasonCode: 'in_use' } } } as never)).toBe(false)
    expect(optionDuration({ durationLabel: '3 months', durationUnit: 'MONTH', durationValue: 3 })).toBe('3 months')
    expect(optionDuration({ durationUnit: 'WEEK', durationValue: 1 })).toBe('1 week')
  })

  it('presets: annual is 12 months, an odd length is custom', () => {
    expect(presetFor('MONTH', 12)).toBe('annual')
    expect(presetFor('MONTH', 6)).toBe('half_yearly')
    expect(presetFor('MONTH', 4)).toBe('custom')
    expect(presetFor('YEAR', 1)).toBe('custom')
  })
})
