import { Card, CardContent } from '@/components/ui/card'
import { LedgerBranchSummary, LedgerTotals } from '@/lib/api/ledger'
import { formatMoney } from '@/lib/money'

/** A count over the branches, only when every branch sends it (the merged totals carry none). */
function branchCount(branches: LedgerBranchSummary[] | undefined, key: 'awaitingVerification' | 'verifiedBucket') {
  if (!branches?.length) return undefined
  const counts = branches.map((b) => b.totals?.[key]?.count)
  return counts.every((c) => typeof c === 'number') ? (counts as number[]).reduce((a, b) => a + b, 0) : undefined
}

/**
 * NEW-420: Awaiting verification, Verified and Total, as the server totals them. Every payment is in
 * one of the first two, and Total is the server's own sum.
 */
export function TotalsCards({ totals, branches }: { totals?: LedgerTotals; branches?: LedgerBranchSummary[] }) {
  const cells = [
    {
      label: 'Awaiting verification',
      amount: totals?.awaitingVerification?.amount ?? totals?.pending,
      count: totals?.awaitingVerification?.count ?? branchCount(branches, 'awaitingVerification'),
    },
    {
      label: 'Verified',
      amount: totals?.verifiedBucket?.amount ?? totals?.verified,
      count: totals?.verifiedBucket?.count ?? branchCount(branches, 'verifiedBucket'),
    },
    { label: 'Total', amount: totals?.total ?? totals?.expected, count: undefined },
  ]
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="ledger-totals">
      {cells.map((c) => (
        <Card key={c.label}>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
            <p className="mt-1 text-lg font-bold">{formatMoney(c.amount ?? 0)}</p>
            {c.count !== undefined && (
              <p className="text-xs text-muted-foreground">{c.count} payment{c.count === 1 ? '' : 's'}</p>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
