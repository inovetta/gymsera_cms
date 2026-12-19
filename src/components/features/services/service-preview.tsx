'use client'

import { useQuery } from '@tanstack/react-query'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { servicesApi, type ServiceQuote } from '@/lib/api/services'
import { serviceErrorMessage } from '@/lib/services/errors'
import { scopeErrorMessage } from '@/lib/members/no-contact'
import { formatCurrency } from '@/lib/utils'

/** The member-scope sentence only when the refusal is not a service code (a coded 404 is about the service). */
export function saleErrorMessage(error: unknown, fallback: string): string {
  const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code
  const service = serviceErrorMessage(error, fallback)
  if (code && code.startsWith('service')) return service
  return scopeErrorMessage(error) ?? service
}

/**
 * The server's non-consuming price for one option (GET /host/services/:id/pricing-preview): the lines as
 * sent, the total as sent, no tax row when `taxLine` is null. It creates no purchase, payment or invoice.
 */
export function ServicePreview({ serviceId, optionId, memberId, quantity, enabled = true, currency, onQuote }: {
  serviceId: string
  optionId: string
  memberId?: string
  quantity?: number
  enabled?: boolean
  currency?: string
  onQuote?: (quote: ServiceQuote | null) => void
}) {
  const query = useQuery({
    queryKey: ['service-preview', serviceId, optionId, memberId ?? null, quantity ?? 1],
    queryFn: async () => {
      const res = await servicesApi.preview(serviceId, { optionId, ...(memberId ? { memberId } : {}), ...(quantity && quantity > 1 ? { quantity } : {}) })
      onQuote?.(res.data ?? null)
      return res
    },
    enabled: enabled && !!serviceId && !!optionId,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
  const quote = query.data?.data
  if (!enabled || !optionId) return null
  if (query.isLoading) return <p className="text-xs text-muted-foreground">Working out the price…</p>
  if (query.error) return <p role="alert" className="text-sm text-destructive" data-testid="preview-error">{saleErrorMessage(query.error, 'The price could not be worked out.')}</p>
  if (!quote) return null
  const cur = quote.currency ?? currency
  return (
    <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm" data-testid="service-preview">
      <PriceLines lines={quote.lines ?? []} taxLine={quote.taxLine} total={quote.total} currency={cur} testIdPrefix="preview-line" />
      {quote.option?.durationLabel && <p className="text-xs text-muted-foreground">{quote.option.durationLabel}</p>}
      {quote.option?.effectiveMonthly != null && <p className="text-xs text-muted-foreground" data-testid="preview-monthly">About {formatCurrency(Number(quote.option.effectiveMonthly), cur || undefined)} a month</p>}
    </div>
  )
}
