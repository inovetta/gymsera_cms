'use client'

import { useId } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { MAX_REASON_LENGTH, WAIVE_ONLINE_NOTE, reasonError } from '@/lib/subscriptions/allowed-actions'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { readCharge, type QuotedCharge } from '@/lib/payments/charge'
import { formatMinor, toMinor } from '@/lib/money'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { useDebounce } from '@/hooks/use-debounce'

interface ChargeBreakdownProps {
  planId?: string
  branchId?: string
  /** Absent for a person who has no account yet. */
  userId?: string
  currency?: string | null
  /** The amount already on a payment being verified. The breakdown must add up to it. */
  recordedAmount?: number | string | null
  /** The server's `waiveJoiningFee.allowed` for this payment (Add Member has no server gate yet and passes the local permission). */
  mayWaive?: boolean
  waive?: boolean
  onWaiveChange?: (waive: boolean) => void
  /** NEW-432: the payment's frozen quote. Shown instead of working the amount out again. A waiver is offered on it only when the quote still holds a joining fee. */
  quoted?: QuotedCharge | null
  /** Why the fee is waived (10 to 500 characters). Asked for whenever the switch is on; the server refuses a waiver without it. */
  reason?: string
  onReasonChange?: (reason: string) => void
  /** The server refused the waiver because the payment is online: say so instead of showing the switch. */
  onlineNote?: boolean
  /**
   * Add Member only, where no server gate exists yet (there is no payment to ask about): also require that the quote
   * shows a joining fee. Every path with the server's `waiveJoiningFee` leaves this off and follows the gate alone.
   */
  feeOwedOnly?: boolean
}

/** The reason box shown under the waiver switch, with its counter. */
function WaiverReason({ id, value, onChange }: { id: string; value: string; onChange: (reason: string) => void }) {
  return (
    <div className="space-y-1 border-t pt-2">
      <label htmlFor={id} className="text-sm font-medium">Reason *</label>
      <Textarea id={id} rows={2} maxLength={MAX_REASON_LENGTH} placeholder="e.g. Joining fee waived for a returning member" value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="flex justify-between gap-2 text-xs text-muted-foreground">
        <span>{reasonError(value) ?? ''}</span>
        <span data-testid="waive-reason-count">{value.length}/{MAX_REASON_LENGTH}</span>
      </div>
    </div>
  )
}

/** `reason` goes with every waived preview (the server refuses a waiver without one, 10 to 500 characters). */
const useCharge = (params: { planId?: string; branchId?: string; userId?: string; waive: boolean; reason?: string; enabled: boolean }) =>
  useQuery({
    queryKey: ['charge-preview', params.planId, params.branchId, params.userId ?? null, params.waive, params.waive ? params.reason ?? '' : null],
    queryFn: async () =>
      readCharge(
        (
          await subscriptionsApi.previewSubscription({
            planId: params.planId!,
            branchId: params.branchId,
            ...(params.userId ? { userId: params.userId } : {}),
            ...(params.waive ? { waiveJoiningFee: true, reason: (params.reason ?? '').trim() } : {}),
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
  planId, branchId, userId, currency, recordedAmount, mayWaive, waive = false, onWaiveChange, quoted, reason = '', onReasonChange, onlineNote = false, feeOwedOnly = false,
}: ChargeBreakdownProps) {
  const switchId = useId()
  const base = useCharge({ planId, branchId, userId, waive: false, enabled: !quoted })
  // A waived amount is asked for only once the reason is valid: without one the server refuses the waiver.
  const settledReason = useDebounce(reason.trim(), 400)
  const reasonReady = !reasonError(settledReason) && settledReason.length <= MAX_REASON_LENGTH
  const waived = useCharge({ planId, branchId, userId, waive: true, reason: settledReason, enabled: waive && !quoted && reasonReady })

  const money = (amount: number | string) => formatMinor(toMinor(amount), currency || 'PKR')
  const recorded = toMinor(recordedAmount)
  const charge = base.data
  const shown = waive ? waived.data : charge
  // A payment recorded before a price change does not match today's plan: show only what it says.
  const matches = !!charge && (recorded === null || toMinor(charge.total) === recorded)
  // The switch follows `mayWaive` (the server's waiveJoiningFee.allowed) alone; the amounts are display only.
  const offerWaive = !!mayWaive && !!onWaiveChange && (!feeOwedOnly || (charge?.isNewMember === true && charge.joiningFee > 0))

  if (quoted) {
    const offerQuotedWaive = !!mayWaive && !!onWaiveChange
    return (
      <div data-testid="charge-breakdown" className="rounded-md border bg-muted/40 p-3 space-y-2 text-sm">
        <PriceLines lines={quoted.lines} total={quoted.total} currency={currency || 'PKR'} testIdPrefix="quoted-line" />
        {onlineNote && <p className="border-t pt-2 text-xs text-muted-foreground" data-testid="waive-online-note">{WAIVE_ONLINE_NOTE}</p>}
        {offerQuotedWaive && (
          <div className="flex items-center justify-between border-t pt-2">
            <label htmlFor={switchId} className="text-sm">Waive joining fee</label>
            <Switch id={switchId} checked={waive} onCheckedChange={onWaiveChange} />
          </div>
        )}
        {offerQuotedWaive && waive && onReasonChange && (
          <>
            <p className="text-xs text-muted-foreground">The server takes the joining fee off the amount when you approve.</p>
            <WaiverReason id={`${switchId}-reason`} value={reason} onChange={onReasonChange} />
          </>
        )}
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
      {onlineNote && <p className="text-xs text-muted-foreground" data-testid="waive-online-note">{WAIVE_ONLINE_NOTE}</p>}
      {offerWaive && waive && !reasonReady && <p className="text-xs text-muted-foreground" data-testid="waive-reason-needed">Give the reason to see the amount without the joining fee.</p>}
      {offerWaive && waive && onReasonChange && <WaiverReason id={`${switchId}-reason`} value={reason} onChange={onReasonChange} />}
    </div>
  )
}
