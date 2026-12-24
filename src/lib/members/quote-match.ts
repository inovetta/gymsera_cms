/**
 * Enroll may send a quote only when it was made for exactly what is on screen: the start date, the reason and the
 * waiver (who the member is is checked separately). No reason and an empty reason are the same; no reason against
 * a reason, or the other way round, is different.
 */
export interface ShownQuoteInputs { startDate: string; reason: string; waiver: boolean }

export const quoteIsStale = (
  quote: { startDate?: string; reason?: string; waiver?: boolean } | null | undefined,
  shown: ShownQuoteInputs
): boolean =>
  !!quote && (
    (quote.startDate ?? '') !== shown.startDate
    || (quote.reason ?? '').trim() !== shown.reason.trim()
    || !!quote.waiver !== shown.waiver
  )
