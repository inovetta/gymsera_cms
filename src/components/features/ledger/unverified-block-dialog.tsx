import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LedgerPayment, UnverifiedBlock } from '@/lib/api/ledger'
import { formatMoney } from '@/lib/money'
import { entryDate } from './entries-table'

/** NEW-420: the server refused the close; there is no way past this dialog but verifying them. */
export function UnverifiedBlockDialog({ block, payments, onClose }: { block: UnverifiedBlock | null; payments: LedgerPayment[]; onClose: () => void }) {
  const byId = new Map(payments.map((p) => [p.id, p]))
  return (
    <Dialog open={!!block} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>This day cannot be closed yet</DialogTitle>
          <DialogDescription>
            {block ? `${block.count} collected payment${block.count === 1 ? '' : 's'} (${formatMoney(block.totalAmount)}) ${block.count === 1 ? 'is' : 'are'} awaiting verification. Verify or reject ${block.count === 1 ? 'it' : 'them'} first.` : ''}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-64 space-y-1 overflow-y-auto text-sm" data-testid="unverified-payments">
          {block?.paymentIds.map((id) => {
            const p = byId.get(id)
            return (
              <li key={id} className="flex justify-between gap-3 border-b py-1 last:border-0">
                {p ? (
                  <>
                    <span>{p.method?.replace(/_/g, ' ')} · {entryDate(p)}{p.collectedByName ? ` · ${p.collectedByName}` : ''}</span>
                    <span className="font-medium">{formatMoney(p.amount)}</span>
                  </>
                ) : (
                  <span className="text-muted-foreground">Payment {id.slice(0, 8)}</span>
                )}
              </li>
            )
          })}
        </ul>
        <DialogFooter>
          <Button onClick={onClose}>OK</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
