import { PriceLines } from '@/components/features/pricing/price-lines'
import type { FamilyActivation, FamilyQuote, FamilyQuoteLine } from '@/lib/api/family'
import { formatCurrency } from '@/lib/utils'

/** The line as the server sent it, with the person's name in front so each member's lines read together. */
export const withMember = (lines: FamilyQuoteLine[]) =>
  lines.map((l) => ({ ...l, description: [l.memberName, l.description].filter(Boolean).join(': ') }))

/** Required, minimum, maximum and filled: the server's numbers, shown as sent. */
export function ActivationInfo({ activation }: { activation?: FamilyActivation }) {
  if (!activation) return null
  return (
    <dl className="grid grid-cols-2 gap-2 rounded-md border p-3 text-sm md:grid-cols-4" data-testid="activation-info">
      <div><dt className="text-xs text-muted-foreground">Required</dt><dd data-testid="act-required">{activation.requiredMembers}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Minimum</dt><dd data-testid="act-minimum">{activation.minimumMembers}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Maximum</dt><dd data-testid="act-maximum">{activation.maximumMembers}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Filled</dt><dd data-testid="act-filled">{activation.filledMembers}</dd></div>
      {activation.canActivate !== undefined && <p className="col-span-full text-xs text-muted-foreground">{activation.canActivate ? 'The family can start.' : 'The family cannot start yet.'}</p>}
    </dl>
  )
}

/** One quote: per-member lines, ONE total, no tax row when `taxLine` is null, and the activation numbers. */
export function FamilyQuoteView({ quote }: { quote: FamilyQuote }) {
  return (
    <div className="space-y-3" data-testid="family-quote">
      <PriceLines lines={withMember(quote.lines)} taxLine={quote.taxLine} total={quote.total} currency={quote.currency} />
      {quote.period?.startDate && <p className="text-xs text-muted-foreground">{quote.period.startDate}{quote.period.endDate ? ` to ${quote.period.endDate}` : ''}{quote.durationLabel ? ` · ${quote.durationLabel}` : ''}</p>}
      {quote.effectiveMonthly != null && <p className="text-xs text-muted-foreground">{formatCurrency(Number(quote.effectiveMonthly), quote.currency)}/mo</p>}
      <ActivationInfo activation={quote.activation} />
    </div>
  )
}
