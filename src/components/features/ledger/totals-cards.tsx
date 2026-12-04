import { Card, CardContent } from '@/components/ui/card'
import { LedgerTotals, ledgerBuckets } from '@/lib/api/ledger'
import { formatMoney } from '@/lib/money'

/**
 * NEW-420: Awaiting verification, Verified and Total, as the server totals them. Every payment is in
 * one of the first two, and Total is the server's own sum.
 */
export function TotalsCards({ totals }: { totals?: LedgerTotals }) {
  const { awaiting, verified, total } = ledgerBuckets(totals)
  const cells = [
    { label: 'Awaiting verification', ...awaiting },
    { label: 'Verified', ...verified },
    { label: 'Total', ...total },
  ]
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="ledger-totals">
      {cells.map((c) => (
        <Card key={c.label}>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
            <p className="mt-1 text-lg font-bold">{formatMoney(c.amount)}</p>
            {c.count !== undefined && (
              <p className="text-xs text-muted-foreground">{c.count} payment{c.count === 1 ? '' : 's'}</p>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
