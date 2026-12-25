'use client'

import { useEffect, useState } from 'react'
import { useDebounce } from '@/hooks/use-debounce'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { WaiverDialog } from '@/components/features/pricing/waiver-dialog'
import { ConcessionDialog } from '@/components/features/pricing/concession-dialog'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { DeskReferralFields, deskReferralBody } from '@/components/features/referrals/desk-referral'
import { knownReferralError } from '@/lib/referrals/errors'
import { staffQuoteApi } from '@/lib/api/pricing'
import { enrollStartDateError } from '@/lib/subscriptions/allowed-actions'
import { START_REASON_MIN, startReasonProblem } from '@/lib/subscriptions/start-date'
import { serverCode } from '@/lib/api/request-errors'
import { pricingErrorMessage } from '@/lib/pricing/errors'
import { optionDiscountText, optionTitle } from '@/lib/pricing/options'
import { formatCurrency, formatDate } from '@/lib/utils'
import type { Concession, MembershipType, PricingOption } from '@/lib/pricing/types'

const START_DATE_PERMISSION_COPY = "You don't have permission to set a start date in the past at this branch. Ask someone who does, or start the membership today."

export interface QuoteSelection {
  pricingOptionId: string
  membershipType: MembershipType
  quoteId: string
  /** Set when the joining fee was waived on this quote: enrol sends waiveJoiningFee and this reason. */
  waiverReason?: string
  /** The one reason this quote was worked out with (waiver and/or earlier start date), trimmed. Enrol sends exactly this. */
  reason?: string
  /** The start date this quote was worked out for (empty: today). */
  startDate?: string
  /** True when the joining fee was waived on the request this quote answers. */
  waiver?: boolean
}

/**
 * NEW-432: the option choice and the server's quote for a first membership (POST /host/subscriptions/quote).
 * The CMS prices nothing: it sends who, which plan and option, and an optional concession, and shows the
 * lines the server returns. The quote id goes back on the enrol call, which uses it (10 minutes, once).
 */
export function StaffQuotePanel({ accountManaged, planId, branchId, options, currency, memberId, newMember, mayConcede, mayWaive, mayAttachReferral, organizationId, startDate = '', pastStart = false, startBlocked = false, reason: reasonProp, onReasonChange: onReasonChangeProp, onWaiverChange, onPendingChange, onChange }: {
  planId: string
  branchId: string
  options: PricingOption[]
  currency?: string | null
  /** An existing member; otherwise `newMember` (name needed before a quote can be made). */
  memberId?: string
  /** The API's `genderManagedByAccount` for the found member (only an exact true changes the wording). */
  accountManaged?: boolean
  /** Built by `enrollIdentity` (the same helper the enrol call uses): the server binds the quote to name, phone and email. */
  newMember?: { fullName: string; phone?: string; email?: string; gymGender?: 'MALE' | 'FEMALE' | null }
  mayConcede: boolean
  /** Holds payments.waive_joining_fee at the branch. */
  mayWaive?: boolean
  /** NEW-435: holds referrals.attach at the branch. Shows the Referral partner picker and its required reason. */
  mayAttachReferral?: boolean
  /** Keys the partner list to the organization the person is acting in. */
  organizationId?: string | null
  /** The start date to price for: empty, today, or a valid earlier date (then `pastStart` and a valid reason are needed). */
  startDate?: string
  /** The date is before the branch's today: the reason is required and travels with the quote. */
  pastStart?: boolean
  /** The date is not one the server takes (too far back): no quote is asked for. */
  startBlocked?: boolean
  /** The ONE reason: the waiver dialog and the start-date box on the page both read and edit it. */
  reason?: string
  onReasonChange?: (reason: string) => void
  /** Tells the page whether the waiver is switched on (so its reason box can be labelled for both). */
  onWaiverChange?: (on: boolean) => void
  /** True while a price is being asked for (so the page can say it is updating, not missing). */
  onPendingChange?: (pending: boolean) => void
  onChange: (selection: QuoteSelection | null) => void
}) {
  // A plan's backfilled Default option is preselected; with one option the picker simply shows it.
  const [optionId, setOptionId] = useState((options.find((o) => o.displayName === 'Default') ?? options[0])?.id ?? '')
  // Other screens use the panel on its own: then it keeps the one reason itself.
  const [ownReason, setOwnReason] = useState('')
  const reason = reasonProp ?? ownReason
  const onReasonChange = onReasonChangeProp ?? setOwnReason
  const [waiverOn, setWaiverOn] = useState(false)
  const [waiverOpen, setWaiverOpen] = useState(false)
  const [concession, setConcession] = useState<Concession | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [desk, setDesk] = useState({ partnerId: '', reason: '' })
  const option = options.find((o) => o.id === optionId) ?? options[0]
  const who = memberId ? { memberId } : newMember?.fullName.trim() ? { newMember: { fullName: newMember.fullName.trim(), ...(newMember.phone ? { phone: newMember.phone } : {}), ...(newMember.email ? { email: newMember.email } : {}), ...(newMember.gymGender ? { gymGender: newMember.gymGender } : {}) } } : null
  const money = (n: number | string) => formatCurrency(Number(n), currency || undefined)
  // Both desk fields travel together or not at all. A partner without a valid reason holds the quote back
  // (no price to confirm) rather than quietly pricing the member without the referral.
  const referral = mayAttachReferral ? deskReferralBody(desk) : null
  const referralIncomplete = !!mayAttachReferral && !!desk.partnerId && !referral
  // One reason for the waiver and for an earlier start date. The quote is asked for once typing settles.
  const reasonNeeded = waiverOn || pastStart
  // Typing in the page's box settles after a moment; a reason applied from the waiver dialog is final and is used at once.
  const [applied, setApplied] = useState<string | null>(null)
  const typedReason = useDebounce(reason.trim(), 600)
  const settledReason = applied !== null && applied === reason.trim() ? applied : typedReason
  const reasonReady = !reasonNeeded || startReasonProblem(settledReason) === null
  const sentReason = reasonNeeded ? settledReason : ''
  const sentStart = startDate
  const held = referralIncomplete || startBlocked || !reasonReady

  const query = useQuery({
    queryKey: ['staff-quote', planId, branchId, option?.id, option?.membershipType, memberId ?? null, who && 'newMember' in who ? who.newMember : null, concession, waiverOn, sentStart, sentReason, referral],
    queryFn: () => staffQuoteApi.firstPayment({
      ...who!, planId, branchId, pricingOptionId: option!.id, membershipType: option!.membershipType, ...(concession ? { concession } : {}),
      ...(sentStart ? { startDate: sentStart } : {}),
      ...(waiverOn ? { waiveJoiningFee: true } : {}),
      ...(sentReason ? { reason: sentReason } : {}),
      ...(referral ?? {}),
    }),
    enabled: !!who && !!option && !held,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  const quote = held ? undefined : query.data?.data
  // A referral refusal is shown with the referral fields it is about; everything else under the price.
  const referralFailure = referral && query.error ? knownReferralError(query.error) : null
  const failure = query.error && !referralFailure && !held
    ? (enrollStartDateError(query.error) ?? (pastStart && serverCode(query.error) === 'permission_denied' ? START_DATE_PERMISSION_COPY : null) ?? pricingErrorMessage(query.error, 'The price could not be worked out.', { accountManaged }))
    : null

  useEffect(() => {
    onChange(quote?.quoteId && option ? {
      pricingOptionId: option.id, membershipType: option.membershipType, quoteId: quote.quoteId,
      ...(sentStart ? { startDate: sentStart } : {}),
      ...(sentReason ? { reason: sentReason } : {}),
      ...(waiverOn ? { waiver: true } : {}),
      ...(waiverOn && quote.joiningFeeWaived && sentReason ? { waiverReason: sentReason } : {}),
    } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote?.quoteId, option?.id, waiverOn, sentReason, sentStart, held])
  useEffect(() => { onWaiverChange?.(waiverOn) }, [waiverOn, onWaiverChange])
  const pending = !!who && !held && query.isFetching
  useEffect(() => { onPendingChange?.(pending) }, [pending, onPendingChange])

  return (
    <div className="space-y-3" data-testid="staff-quote-panel">
      <div className="space-y-1.5">
        <Label htmlFor="quote-option">Duration and price *</Label>
        <Select value={option?.id ?? ''} onValueChange={setOptionId}>
          <SelectTrigger id="quote-option" aria-label="Duration and price"><SelectValue placeholder="Choose a duration" /></SelectTrigger>
          <SelectContent>
            {options.map((o) => {
              const off = optionDiscountText(o, money)
              return <SelectItem key={o.id} value={o.id}>{optionTitle(o)} · {money(o.price)}{off ? ` · ${off}` : ''}</SelectItem>
            })}
          </SelectContent>
        </Select>
      </div>

      {!who && <p className="text-xs text-muted-foreground">Enter the member&apos;s name to see the price.</p>}
      {referralIncomplete && <p className="text-xs text-muted-foreground" data-testid="referral-pending">Add the reason for the referral to see the price with it.</p>}
      {!referralIncomplete && !startBlocked && !reasonReady && who && <p className="text-xs text-muted-foreground" data-testid="reason-pending">Add the reason ({START_REASON_MIN} characters or more) to see the price.</p>}
      {who && !held && query.isLoading && <p className="text-xs text-muted-foreground" data-testid="quote-loading">Working out the amount…</p>}
      {failure && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive" data-testid="quote-error">{failure}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => query.refetch()} data-testid="quote-retry">Try again</Button>
        </div>
      )}

      {quote && (
        <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm" data-testid="charge-breakdown">
          <PriceLines lines={quote.lines ?? []} taxLine={quote.taxLine} total={quote.total} currency={quote.currency ?? currency} testIdPrefix="quote-line" />
          {quote.period?.startDate && quote.period?.endDate && (
            <p className="text-xs text-muted-foreground">{formatDate(quote.period.startDate)} to {formatDate(quote.period.endDate)}</p>
          )}
          {quote.joiningFeeIncluded === false && (
            quote.joiningFeeWaived || waiverOn
              ? <p className="text-xs text-muted-foreground" data-testid="fee-note">The joining fee is waived.</p>
              : <p className="text-xs text-muted-foreground" data-testid="fee-note">No joining fee: it is charged on a first membership only.</p>
          )}
        </div>
      )}

      {mayAttachReferral && who && (
        <DeskReferralFields branchId={branchId} organizationId={organizationId ?? null} value={desk} onChange={setDesk} error={referralFailure} />
      )}

      {mayWaive && who && (waiverOn || quote?.joiningFeeIncluded !== false) && (
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setWaiverOpen(true)} data-testid="waive-button">
            {waiverOn ? 'Edit fee waiver' : 'Waive joining fee'}
          </Button>
          {waiverOn && <span className="text-xs text-muted-foreground" data-testid="waiver-summary">Joining fee waived</span>}
        </div>
      )}
      {mayConcede && who && (
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setDialogOpen(true)}>
            {concession ? 'Edit concession' : 'Give a concession'}
          </Button>
          {concession && (
            <span className="text-xs text-muted-foreground" data-testid="concession-summary">
              {concession.type === 'PERCENT' ? `${concession.value}% off` : `${money(concession.value)} off`} requested
            </span>
          )}
        </div>
      )}
      <WaiverDialog
        open={waiverOpen}
        onOpenChange={setWaiverOpen}
        current={waiverOn ? reason : null}
        prefill={reason}
        error={waiverOn && failure ? failure : null}
        onApply={(r) => { setApplied(r); onReasonChange(r); setWaiverOn(true); setWaiverOpen(false) }}
        onRemove={() => { setWaiverOn(false); if (!pastStart) onReasonChange(''); setWaiverOpen(false) }}
      />
      <ConcessionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        current={concession}
        error={concession && failure ? failure : null}
        onApply={(c) => { setConcession(c); setDialogOpen(false) }}
        onRemove={() => { setConcession(null); setDialogOpen(false) }}
      />
    </div>
  )
}
