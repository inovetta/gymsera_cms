import { formatCurrency } from '@/lib/utils'
import type { PriceLine } from '@/lib/pricing/types'

interface PriceLinesProps {
  lines: PriceLine[]
  /** null or absent = no tax was charged: no tax row (contract NEW-432 §1). */
  taxLine?: PriceLine | null
  total?: number | string | null
  currency?: string | null
  totalLabel?: string
  testIdPrefix?: string
}

const TYPE_LABEL: Record<string, string> = {
  MEMBERSHIP: 'Membership',
  SERVICE: 'Service',
  JOINING_FEE: 'Joining fee',
  SECURITY_DEPOSIT: 'Security deposit (refundable)',
  DISCOUNT: 'Discount',
  TAX: 'Tax',
}

/**
 * NEW-432: the server's lines, in the server's order, exactly as sent. The CMS adds nothing up and
 * works out nothing: a discount's `amount` is already negative, the total is the server's, and a
 * tax row appears only when the server sent a tax line.
 */
export function PriceLines({ lines, taxLine, total, currency, totalLabel = 'Total', testIdPrefix = 'line' }: PriceLinesProps) {
  const money = (amount: number | string) => formatCurrency(Number(amount), currency || undefined)
  const hasTaxInLines = lines.some((l) => l.type === 'TAX')
  const shown = taxLine && !hasTaxInLines ? [...lines, taxLine] : lines
  return (
    <div className="space-y-2 text-sm" data-testid={`${testIdPrefix}s`}>
      {shown.map((l, i) => {
        const qty = Number(l.quantity ?? 1)
        const discount = l.type === 'DISCOUNT'
        return (
          <div key={`${l.type}-${i}`} className="flex items-start justify-between gap-3" data-testid={`${testIdPrefix}-${l.type}`}>
            <div className="min-w-0">
              <p className={discount ? 'text-success' : ''}>{l.description || TYPE_LABEL[l.type] || l.type}</p>
              {qty > 1 && l.unitAmount !== undefined && (
                <p className="text-xs text-muted-foreground">{qty} × {money(l.unitAmount)}</p>
              )}
            </div>
            {l.waived && l.originalAmount !== undefined ? (
              <span className="shrink-0 text-right font-medium" data-testid={`${testIdPrefix}-${l.type}-waived`}>
                <s className="mr-2 text-muted-foreground" data-testid={`${testIdPrefix}-${l.type}-original`}>{money(l.originalAmount)}</s>
                {money(l.amount)} <span className="text-xs text-success">Waived</span>
              </span>
            ) : (
              <span className={`shrink-0 font-medium ${discount ? 'text-success' : ''}`}>{money(l.amount)}</span>
            )}
          </div>
        )
      })}
      {total !== undefined && total !== null && (
        <div className="flex items-center justify-between border-t pt-2 font-semibold" data-testid={`${testIdPrefix}s-total`}>
          <span>{totalLabel}</span>
          <span>{money(total)}</span>
        </div>
      )}
    </div>
  )
}
