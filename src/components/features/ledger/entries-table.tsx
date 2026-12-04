import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { LedgerPayment } from '@/lib/api/ledger'
import { formatMoney } from '@/lib/money'
import { isAwaitingVerification, paymentActions, paymentState } from '@/lib/payments/status'
import { formatDate } from '@/lib/utils'

export const entryDate = (p: LedgerPayment) => {
  const at = p.collectedAt ?? p.paidAt ?? p.businessDate
  return at ? formatDate(at) : '—'
}

const sourceLabel = (p: LedgerPayment) =>
  p.source === 'PROVIDER' ? `Provider${p.provider ? ` (${p.provider})` : ''}` : p.source === 'STAFF' ? 'Staff' : '—'

interface Props {
  payments: LedgerPayment[]
  /** NEW-420: payments.verify at the entry's branch. */
  mayVerify: (payment: LedgerPayment) => boolean
  onVerify: (payment: LedgerPayment) => void
  verifyingId?: string | null
}

/** NEW-420: the ledger's entries (only collected or verified payments are entries). */
export function EntriesTable({ payments, mayVerify, onVerify, verifyingId }: Props) {
  const showBranch = payments.some((p) => p.branchName)
  return (
    <Table data-testid="ledger-entries">
      <TableHeader>
        <TableRow>
          <TableHead>Member</TableHead>
          <TableHead>Amount</TableHead>
          <TableHead>Method</TableHead>
          <TableHead>Date</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Collected by</TableHead>
          <TableHead>Verified by</TableHead>
          <TableHead>Source</TableHead>
          {showBranch && <TableHead>Branch</TableHead>}
          <TableHead><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {payments.map((p) => {
          const state = paymentState(p)
          return (
            <TableRow key={p.id} data-testid="ledger-entry">
              <TableCell>
                <p className="font-medium">{p.memberName ?? p.user?.fullName ?? '—'}</p>
                {/* Only what the server sends beside the entry: it decides who sees contact details. */}
                {p.email && <p className="text-xs text-muted-foreground">{p.email}</p>}
                {p.phone && <p className="text-xs text-muted-foreground">{p.phone}</p>}
              </TableCell>
              <TableCell className="font-medium">{formatMoney(p.amount)}</TableCell>
              <TableCell>{p.method?.replace(/_/g, ' ') ?? '—'}</TableCell>
              <TableCell className="whitespace-nowrap">{entryDate(p)}</TableCell>
              <TableCell><Badge variant={state.tone} className="whitespace-nowrap">{state.label}</Badge></TableCell>
              <TableCell>{p.collectedByName ?? p.collector?.fullName ?? '—'}</TableCell>
              <TableCell>{p.verifiedByName ?? '—'}</TableCell>
              <TableCell>{sourceLabel(p)}</TableCell>
              {showBranch && <TableCell>{p.branchName ?? '—'}</TableCell>}
              <TableCell className="text-right">
                {paymentActions(p).verify && isAwaitingVerification(p.status) && mayVerify(p) && (
                  <Button size="sm" variant="outline" loading={verifyingId === p.id} disabled={!!verifyingId} onClick={() => onVerify(p)}>
                    Verify
                  </Button>
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
