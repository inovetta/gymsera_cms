'use client'

import { useId } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Switch } from '@/components/ui/switch'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { readCharge, type QuotedCharge } from '@/lib/payments/charge'
import { formatMinor, toMinor } from '@/lib/money'
import { PriceLines } from '@/components/features/pricing/price-lines'

interface ChargeBreakdownProps {
  planId?: string
  branchId?: string
  /** Absent for a person who has no account yet. */
  userId?: string
  currency?: string | null
  /** The amount already on a payment being verified. The breakdown must add up to it. */
  recordedAmount?: number | string | null
  /** Whether the person holds payments.waive_joining_fee at the branch. */
  mayWaive?: boolean
  waive?: boolean
  onWaiveChange?: (waive: boolean) => void
  /** NEW-432: the payment's frozen quote. Shown instead of working the amount out again; no waiver is offered on it. */
  quoted?: QuotedCharge | null
}

const useCharge = (params: { planId?: string; branchId?: string; userId?: string; waive: boolean; enabled: boolean }) =>
  useQuery({
    queryKey: ['charge-preview', params.planId, params.branchId, params.userId ?? null, params.waive],
    queryFn: async () =>
      readCharge(
        (
          await subscriptionsApi.previewSubscription({
            planId: params.planId!,
            branchId: params.branchId,
            ...(params.userId ? { userId: params.userId } : {}),
            ...(params.waive ? { waiveJoiningFee: true } : {}),
          })
        ).data
      ),
    enabled: params.enabled && !!params.planId,
  })

/**
 * NEW-407: plan, joining fee, security fee and total, as the API computes them. The waive switch
 * is offered only when the API says this is a new member with a joining fee to pay.
 */
export function ChargeBreakdown({
  planId, branchId, userId, currency, recordedAmount, mayWaive, waive = false, onWaiveChange, quoted,
}: ChargeBreakdownProps) {
  const switchId = useId()
  const base = useCharge({ planId, branchId, userId, waive: false, enabled: !quoted })
  const waived = useCharge({ planId, branchId, userId, waive: true, enabled: waive && !quoted })

  const money = (amount: number | string) => formatMinor(toMinor(amount), currency || 'PKR')
  const recorded = toMinor(recordedAmount)
  const charge = base.data
  const shown = waive ? waived.data : charge
  // A payment recorded before a price change does not match today's plan: show only what it says.
  const matches = !!charge && (recorded === null || toMinor(charge.total) === recorded)
  const offerWaive = !!mayWaive && !!onWaiveChange && charge?.isNewMember === true && charge.joiningFee > 0

  if (quoted) {
    return (
      <div data-testid="charge-breakdown" className="rounded-md border bg-muted/40 p-3 space-y-2 text-sm">
        <PriceLines lines={quoted.lines} total={quoted.total} currency={currency || 'PKR'} testIdPrefix="quoted-line" />
      </div>
    )
  }
  if (base.isLoading) return <p className="text-xs text-muted-foreground">Working out the amount…</p>
  if (!charge && recorded === null) {
    return base.isError ? <p className="text-xs text-muted-foreground">The amount could not be shown. The server works it out.</p> : null
  }

  const total = matches ? shown?.total : waive ? undefined : recordedAmount
  const rows: [string, number][] = matches && shown
    ? [['Plan', shown.price], ['Joining fee', shown.joiningFee], ['Security fee', shown.securityFee]]
    : []

  return (
    <div data-testid="charge-breakdown" className="rounded-md border bg-muted/40 p-3 space-y-2 text-sm">
      {/* NEW-432: the server's own lines when it sends them (discounts, deposit, tax); else the three fixed rows. */}
      {matches && shown?.lines ? (
        <PriceLines lines={shown.lines} taxLine={shown.taxLine} currency={currency || 'PKR'} testIdPrefix="charge-line" />
      ) : (
        rows.map(([label, amount]) => (
          <div key={label} className="flex justify-between">
            <span className="text-muted-foreground">{label}</span>
            <span data-testid={`charge-${label.split(' ')[0].toLowerCase()}`}>{money(amount)}</span>
          </div>
        ))
      )}
      <div className="flex justify-between font-semibold">
        <span>Total</span>
        <span data-testid="charge-total">{total === undefined || total === null ? '…' : money(total)}</span>
      </div>
      {recorded !== null && !matches && (
        <p className="text-xs text-muted-foreground">
          {waive ? 'The server takes the joining fee off the recorded amount.' : 'This is the amount recorded on the payment.'}
        </p>
      )}
      {charge?.isNewMember === true && charge.joiningFee > 0 && !waive && (
        <p className="text-xs text-primary">New member: joining fee {money(charge.joiningFee)} will be charged</p>
      )}
      {offerWaive && (
        <div className="flex items-center justify-between border-t pt-2">
          <label htmlFor={switchId} className="text-sm">Waive joining fee</label>
          <Switch id={switchId} checked={waive} onCheckedChange={onWaiveChange} />
        </div>
      )}
    </div>
  )
}
