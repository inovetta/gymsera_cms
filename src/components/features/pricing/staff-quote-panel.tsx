'use client'

import { useEffect, useState } from 'react'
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
import { pricingErrorMessage } from '@/lib/pricing/errors'
import { optionDiscountText, optionTitle } from '@/lib/pricing/options'
import { formatCurrency, formatDate } from '@/lib/utils'
import type { Concession, MembershipType, PricingOption } from '@/lib/pricing/types'

export interface QuoteSelection {
  pricingOptionId: string
  membershipType: MembershipType
  quoteId: string
  /** Set when the joining fee was waived on this quote: enrol sends waiveJoiningFee and this reason. */
  waiverReason?: string
}

/**
 * NEW-432: the option choice and the server's quote for a first membership (POST /host/subscriptions/quote).
 * The CMS prices nothing: it sends who, which plan and option, and an optional concession, and shows the
 * lines the server returns. The quote id goes back on the enrol call, which uses it (10 minutes, once).
 */
export function StaffQuotePanel({ accountManaged, planId, branchId, options, currency, memberId, newMember, mayConcede, mayWaive, mayAttachReferral, organizationId, onChange }: {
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
  onChange: (selection: QuoteSelection | null) => void
}) {
  // A plan's backfilled Default option is preselected; with one option the picker simply shows it.
  const [optionId, setOptionId] = useState((options.find((o) => o.displayName === 'Default') ?? options[0])?.id ?? '')
  const [waiver, setWaiver] = useState<string | null>(null)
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

  const query = useQuery({
    queryKey: ['staff-quote', planId, branchId, option?.id, option?.membershipType, memberId ?? null, who && 'newMember' in who ? who.newMember : null, concession, waiver, referral],
    queryFn: () => staffQuoteApi.firstPayment({
      ...who!, planId, branchId, pricingOptionId: option!.id, membershipType: option!.membershipType, ...(concession ? { concession } : {}),
      ...(waiver ? { waiveJoiningFee: true, reason: waiver } : {}),
      ...(referral ?? {}),
    }),
    enabled: !!who && !!option && !referralIncomplete,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  const quote = referralIncomplete ? undefined : query.data?.data
  // A referral refusal is shown with the referral fields it is about; everything else under the price.
  const referralFailure = referral && query.error ? knownReferralError(query.error) : null
  const failure = query.error && !referralFailure ? pricingErrorMessage(query.error, 'The price could not be worked out.', { accountManaged }) : null

  useEffect(() => {
    onChange(quote?.quoteId && option ? { pricingOptionId: option.id, membershipType: option.membershipType, quoteId: quote.quoteId, ...(waiver && quote.joiningFeeWaived ? { waiverReason: waiver } : {}) } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote?.quoteId, option?.id, waiver, referralIncomplete])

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
      {who && query.isLoading && <p className="text-xs text-muted-foreground">Working out the amount…</p>}
      {failure && <p role="alert" className="text-sm text-destructive" data-testid="quote-error">{failure}</p>}

      {quote && (
        <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm" data-testid="charge-breakdown">
          <PriceLines lines={quote.lines ?? []} taxLine={quote.taxLine} total={quote.total} currency={quote.currency ?? currency} testIdPrefix="quote-line" />
          {quote.period?.startDate && quote.period?.endDate && (
            <p className="text-xs text-muted-foreground">{formatDate(quote.period.startDate)} to {formatDate(quote.period.endDate)}</p>
          )}
          {quote.joiningFeeIncluded === false && (
            quote.joiningFeeWaived || waiver
              ? <p className="text-xs text-muted-foreground" data-testid="fee-note">The joining fee is waived.</p>
              : <p className="text-xs text-muted-foreground" data-testid="fee-note">No joining fee: it is charged on a first membership only.</p>
          )}
        </div>
      )}

      {mayAttachReferral && who && (
        <DeskReferralFields branchId={branchId} organizationId={organizationId ?? null} value={desk} onChange={setDesk} error={referralFailure} />
      )}

      {mayWaive && who && (waiver || quote?.joiningFeeIncluded !== false) && (
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setWaiverOpen(true)} data-testid="waive-button">
            {waiver ? 'Edit fee waiver' : 'Waive joining fee'}
          </Button>
          {waiver && <span className="text-xs text-muted-foreground" data-testid="waiver-summary">Joining fee waived</span>}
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
        current={waiver}
        error={waiver && failure ? failure : null}
        onApply={(r) => { setWaiver(r); setWaiverOpen(false) }}
        onRemove={() => { setWaiver(null); setWaiverOpen(false) }}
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
