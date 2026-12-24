/**
 * NEW-432 (gymsera_be docs/changes/NEW-432.md): plan cards with pricing options, the full-page plan
 * form, Manage Pricing, the server's preview and the scrolling dialog. Everything must also work
 * when the server sends none of the new fields.
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PlansPage from '@/app/(dashboard)/gym/plans/page'
import ManagePricingPage from '@/app/(dashboard)/gym/plans/[id]/pricing/page'
import { PlanFormPage } from '@/components/features/plans/plan-form-page'
import { plansApi } from '@/lib/api/plans'
import { pricingApi } from '@/lib/api/pricing'
import { organizationsApi } from '@/lib/api/organizations'
import { ok } from '../fixtures/team'

// Radix Select and Dialog need these in jsdom.
Element.prototype.scrollIntoView ??= vi.fn()
Element.prototype.hasPointerCapture ??= vi.fn()
Element.prototype.releasePointerCapture ??= vi.fn()

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }), useParams: () => ({ id: 'p1' }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'GYM_HOST' }, isPlatformAdmin: false, isGymHost: true }) })) // the account owner: with no team context the plan controls stay on for the owner only
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
}))

const allowAll = { add: { allowed: true }, edit: { allowed: true }, deactivate: { allowed: true }, duplicate: { allowed: true }, archive: { allowed: true } }
const opt = (over: Record<string, unknown>) => ({
  id: 'o1', durationUnit: 'MONTH', durationValue: 1, membershipType: 'INDIVIDUAL', price: '4000.00',
  status: 'ACTIVE', durationLabel: '1 month', effectiveMonthly: '4000.00', audience: 'EVERYONE', ...over,
})
const legacy = {
  id: 'p1', businessId: 'g1', branchId: 'b1', name: 'Premium', durationType: 'MONTHLY', durationValue: 1, price: '4000.00',
  joiningFee: '0.00', securityFee: '0.00', freezeLimitDays: 0, isTrial: false, status: 'ACTIVE', isPublic: true, currency: 'PKR',
}
const withOptions = {
  ...legacy,
  startingPrice: '4000.00',
  savings: { amount: '600.00', percent: '5.00', comparisonLabel: 'against 3 monthly payments' },
  allowedActions: { pricingOptions: allowAll },
  pricingOptions: [
    opt({ id: 'o1' }),
    opt({ id: 'o3', durationValue: 3, durationLabel: '3 months', price: '11400.00', effectiveMonthly: '3800.00' }),
    opt({ id: 'o9', status: 'ARCHIVED', durationValue: 6, durationLabel: '6 months' }),
  ],
}
const branches = [{ id: 'b1', branchName: 'Uptown', status: 'ACTIVE', currency: 'PKR' }]

let plans: unknown[]
beforeEach(() => {
  push.mockClear()
  plans = [withOptions]
  vi.spyOn(plansApi, 'getHostPlans').mockImplementation(async () => ok({ plans }) as never)
  vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches }) as never)
})
afterEach(() => vi.restoreAllMocks())

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={client()}>{ui}</QueryClientProvider>)
const text = (el: HTMLElement) => (el.textContent ?? '').replace(/ /g, ' ')

describe('NEW-432: the plan card', () => {
  it('shows "From" the server starting price, the savings, and the options (archived ones left out)', async () => {
    wrap(<PlansPage />)
    const price = await screen.findByTestId('plan-price-p1')
    expect(text(price)).toBe('FromRs 4,000')
    expect(text(screen.getByTestId('plan-savings-p1'))).toBe('Save Rs 600 against 3 monthly payments')
    const list = screen.getByTestId('plan-options-p1')
    expect(within(list).getByText('3 months')).toBeInTheDocument()
    expect(within(list).getByText('Rs 11,400')).toBeInTheDocument()
    expect(within(list).queryByText('6 months')).not.toBeInTheDocument()
  })

  it('a plan with one active option shows no "From"', async () => {
    plans = [{ ...withOptions, savings: null, pricingOptions: [opt({ id: 'o1' })] }]
    wrap(<PlansPage />)
    expect(text(await screen.findByTestId('plan-price-p1'))).toBe('Rs 4,000')
    expect(screen.queryByTestId('plan-savings-p1')).not.toBeInTheDocument()
  })

  it('an API without pricing options shows the plan as before: its own price, no options, no Manage Pricing', async () => {
    plans = [legacy]
    wrap(<PlansPage />)
    expect(text(await screen.findByTestId('plan-price-p1'))).toBe('Rs 4,000')
    expect(screen.queryByTestId('plan-options-p1')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Manage Pricing' })).not.toBeInTheDocument()
  })

  it('Edit Plan, Manage Pricing and Create Plan go to their pages', async () => {
    wrap(<PlansPage />)
    const card = within(await screen.findByTestId('plan-card-p1'))
    fireEvent.click(card.getByRole('button', { name: 'Edit Plan' }))
    expect(push).toHaveBeenCalledWith('/gym/plans/p1/edit')
    fireEvent.click(card.getByRole('button', { name: 'Manage Pricing' }))
    expect(push).toHaveBeenCalledWith('/gym/plans/p1/pricing')
    fireEvent.click(screen.getAllByRole('button', { name: /create plan/i })[0])
    expect(push).toHaveBeenCalledWith('/gym/plans/new')
  })
})

describe('NEW-432: the full-page plan form', () => {
  it('has the sections, keeps the actions bar on screen and opens no dialog', async () => {
    wrap(<PlanFormPage />)
    await screen.findByLabelText(/plan name/i)
    for (const id of ['basics', 'price', 'fees', 'rules', 'visibility']) expect(screen.getByTestId(`section-${id}`)).toBeInTheDocument()
    expect(screen.getByTestId('plan-form-actions')).toHaveClass('sticky')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('edit loads the plan, says older apps sell the default price, and links to Manage Pricing', async () => {
    wrap(<PlanFormPage planId="p1" />)
    await waitFor(() => expect(screen.getByLabelText(/plan name/i)).toHaveValue('Premium'))
    expect(screen.getByText(/older app versions sell this one price/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /manage pricing/i })).toHaveAttribute('href', '/gym/plans/p1/pricing')
  })

  it('edit of a plan the server no longer has says so', async () => {
    wrap(<PlanFormPage planId="gone" />)
    expect(await screen.findByTestId('plan-not-found')).toBeInTheDocument()
  })
})

describe('NEW-432: Manage Pricing', () => {
  it('lists the options with the server labels and hides archived ones until asked', async () => {
    wrap(<ManagePricingPage />)
    const list = await screen.findByTestId('pricing-options')
    expect(within(list).getByTestId('option-price-o3')).toHaveTextContent('Rs 11,400')
    expect(within(list).getByTestId('option-monthly-o3')).toHaveTextContent('Rs 3,800 a month')
    expect(screen.queryByTestId('option-o9')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch', { name: /show archived/i }))
    expect(await screen.findByTestId('option-o9')).toBeInTheDocument()
  })

  it('an API without pricing options says so and offers nothing', async () => {
    plans = [legacy]
    wrap(<ManagePricingPage />)
    expect(await screen.findByTestId('pricing-unsupported')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /add option/i })).not.toBeInTheDocument()
  })

  it('without allowedActions, no add, edit, duplicate, deactivate or archive is offered', async () => {
    plans = [{ ...withOptions, allowedActions: { pricingOptions: {} } }]
    wrap(<ManagePricingPage />)
    await screen.findByTestId('pricing-options')
    expect(screen.queryByRole('button', { name: /add option/i })).not.toBeInTheDocument()
    for (const name of ['Edit', 'Duplicate', 'Archive', 'Deactivate']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Preview price' }).length).toBeGreaterThan(0)
  })

  it('adds a custom four-month option with the exact body of the contract', async () => {
    const create = vi.spyOn(pricingApi, 'createOption').mockResolvedValue(ok({}) as never)
    wrap(<ManagePricingPage />)
    await screen.findByTestId('pricing-options')
    fireEvent.click(screen.getByRole('button', { name: /add option/i }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/name \*/i), { target: { value: '4 months' } })
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Duration' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Custom' }))
    fireEvent.change(within(dialog).getByLabelText(/length/i), { target: { value: '4' } })
    fireEvent.change(within(dialog).getByLabelText(/price/i), { target: { value: '15000.50' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add option' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create).toHaveBeenCalledWith('p1', { label: '4 months', membershipType: 'INDIVIDUAL', durationUnit: 'MONTH', durationValue: 4, price: 15000.5 })
  })

  it('does not send an empty or malformed option', async () => {
    const create = vi.spyOn(pricingApi, 'createOption').mockResolvedValue(ok({}) as never)
    wrap(<ManagePricingPage />)
    await screen.findByTestId('pricing-options')
    fireEvent.click(screen.getByRole('button', { name: /add option/i }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add option' }))
    expect(await within(dialog).findByText('Enter a name for this option.')).toBeInTheDocument()
    expect(within(dialog).getByText(/Enter the price/)).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()
  })

  it('a price change asks why and sends the reason', async () => {
    const update = vi.spyOn(pricingApi, 'updateOption').mockResolvedValue(ok({}) as never)
    wrap(<ManagePricingPage />)
    const row = within(await screen.findByTestId('option-o1'))
    fireEvent.click(row.getByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/^price/i), { target: { value: '4200' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save option' }))
    expect(await within(dialog).findByText('Say why the price changes.')).toBeInTheDocument()
    expect(update).not.toHaveBeenCalled()
    fireEvent.change(within(dialog).getByLabelText(/reason for the price change/i), { target: { value: 'Rent went up' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save option' }))
    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(update.mock.calls[0][0]).toBe('p1')
    expect(update.mock.calls[0][1]).toBe('o1')
    expect(update.mock.calls[0][2]).toMatchObject({ price: 4200, reason: 'Rent went up' })
  })

  it('shows the server sentence when a save is refused', async () => {
    vi.spyOn(pricingApi, 'createOption').mockRejectedValue({
      response: { status: 409, data: { code: 'duplicate_active_pricing_option', message: 'An active option already exists for this plan, duration, and membership type.' } },
    })
    wrap(<ManagePricingPage />)
    await screen.findByTestId('pricing-options')
    fireEvent.click(screen.getByRole('button', { name: /add option/i }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/name \*/i), { target: { value: 'Monthly again' } })
    fireEvent.change(within(dialog).getByLabelText(/^price/i), { target: { value: '4000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add option' }))
    expect(await within(dialog).findByText(/An active option already exists/)).toBeInTheDocument()
  })

  it('deactivate and archive need a reason and send it', async () => {
    const deactivate = vi.spyOn(pricingApi, 'deactivateOption').mockResolvedValue(ok({}) as never)
    const archive = vi.spyOn(pricingApi, 'archiveOption').mockResolvedValue(ok({}) as never)
    wrap(<ManagePricingPage />)
    const row = within(await screen.findByTestId('option-o3'))
    fireEvent.click(row.getByRole('button', { name: 'Deactivate' }))
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Deactivate' })).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText(/reason/i), { target: { value: 'Not selling it' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(deactivate).toHaveBeenCalledWith('p1', 'o3', 'Not selling it'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.click(within(screen.getByTestId('option-o3')).getByRole('button', { name: 'Archive' }))
    dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/reason/i), { target: { value: 'Old price' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }))
    await waitFor(() => expect(archive).toHaveBeenCalledWith('p1', 'o3', 'Old price'))
  })

  it('duplicate creates a draft copy', async () => {
    const dup = vi.spyOn(pricingApi, 'duplicateOption').mockResolvedValue(ok({}) as never)
    wrap(<ManagePricingPage />)
    fireEvent.click(within(await screen.findByTestId('option-o3')).getByRole('button', { name: 'Duplicate' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/price/i), { target: { value: '11000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create draft' }))
    await waitFor(() => expect(dup).toHaveBeenCalledWith('p1', 'o3', { label: '3 months (copy)', price: 11000 }))
  })

  it('the preview shows the server lines and total, no tax row when taxLine is null, and adds nothing up', async () => {
    const preview = vi.spyOn(pricingApi, 'preview').mockResolvedValue(
      ok({
        currency: 'PKR', total: '12900.00', effectiveMonthly: '3800.00', joiningFeeIncluded: true, taxLine: null,
        lines: [
          { type: 'MEMBERSHIP', description: '3 months', quantity: 1, unitAmount: '12000.00', amount: '12000.00' },
          { type: 'DISCOUNT', description: 'Duration discount', amount: '-600.00' },
          { type: 'JOINING_FEE', description: 'Joining fee', amount: '1500.00' },
        ],
        period: { startDate: '2027-01-10', endDate: '2027-04-09' },
      }) as never
    )
    wrap(<ManagePricingPage />)
    fireEvent.click(within(await screen.findByTestId('option-o3')).getByRole('button', { name: 'Preview price' }))
    const box = await screen.findByTestId('pricing-preview')
    expect(preview).toHaveBeenCalledWith('p1', { pricingOptionId: 'o3', membershipType: 'INDIVIDUAL', branchId: 'b1' })
    expect(text(within(box).getByTestId('preview-line-DISCOUNT'))).toContain('-Rs 600')
    expect(text(within(box).getByTestId('preview-lines-total'))).toBe('TotalRs 12,900')
    expect(within(box).queryByTestId('preview-line-TAX')).not.toBeInTheDocument()
    expect(text(within(box).getByTestId('preview-monthly'))).toContain('Rs 3,800 a month')
  })
})
