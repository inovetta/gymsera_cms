'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LedgerDayView, ledgerApi } from '@/lib/api/ledger'
import { paymentsApi } from '@/lib/api/payments'
import { describeRequestError } from '@/lib/api/request-errors'
import { holdsAtBranch } from '@/lib/access/menu'
import { useGymAccess } from '@/hooks/use-gym-access'
import { useToast } from '@/hooks/use-toast'
import { formatMoney } from '@/lib/money'
import { formatDate } from '@/lib/utils'
import { Payment } from '@/types'

/** The methods the server takes for a real collection (everything but TEST). */
export const COLLECTION_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'CARD', label: 'Card' },
  { value: 'WALLET', label: 'Wallet' },
  { value: 'ONLINE', label: 'Online' },
  { value: 'POS', label: 'POS' },
] as const

interface Props {
  /** The uncollected payment; null keeps the dialog closed. */
  payment: Payment | null
  branchId?: string | null
  memberName?: string | null
  onClose: () => void
}

/**
 * NEW-420 / NEW-423: records the collection of an existing payment (it never creates a second one).
 * The money is entered on the branch's current business day, which is the server's to say.
 */
export function RecordCollectionDialog({ payment, branchId, memberName, onClose }: Props) {
  return (
    <Dialog open={!!payment} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Record collection</DialogTitle>
          <DialogDescription>
            {payment ? `${formatMoney(payment.amount, payment.currency || 'PKR')}${memberName ? ` from ${memberName}` : ''}. ` : ''}
            Confirm the money has been received. It stays awaiting verification until someone verifies it.
          </DialogDescription>
        </DialogHeader>
        {payment && <Body key={payment.id} payment={payment} branchId={branchId ?? payment.branchId} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function Body({ payment, branchId, onClose }: { payment: Payment; branchId?: string | null; onClose: () => void }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { organization } = useGymAccess()
  const [method, setMethod] = useState<string>(payment.method)
  const [shift, setShift] = useState('')

  // The branch's "today" is the server's; without the ledger permission it is not shown as a date.
  const mayReadDay = !!branchId && holdsAtBranch(organization, branchId, 'ledger.today.view')
  const dayQuery = useQuery({
    queryKey: ['ledger', 'today', branchId],
    queryFn: () => ledgerApi.today(branchId),
    enabled: mayReadDay,
    retry: false,
  })
  const day = dayQuery.data?.data as LedgerDayView | undefined
  // NEW-423b: someone who may also verify does both in one step.
  const mayVerify = !!branchId && holdsAtBranch(organization, branchId, 'payments.verify')

  const refresh = () => {
    for (const key of ['payments', 'user-payments', 'user-subscriptions', 'staff-subscriptions', 'subscription-detail', 'ledger', 'gym-members']) {
      queryClient.invalidateQueries({ queryKey: [key] })
    }
  }

  // Two calls, in this order: `collect` puts the money on today's business day and is refused on a
  // closed one; `verify` then approves it. A refused verify leaves the money recorded.
  const mutation = useMutation({
    mutationFn: async (verify: boolean) => {
      await paymentsApi.paymentAction(payment.id, { action: 'collect', method, ...(shift.trim() ? { shift: shift.trim() } : {}) })
      if (!verify) return { verified: false, refused: null as string | null }
      try {
        await paymentsApi.paymentAction(payment.id, { action: 'verify' })
        return { verified: true, refused: null }
      } catch (error) {
        return { verified: false, refused: describeRequestError(error, 'Try verifying it again.') }
      }
    },
    onSuccess: ({ verified, refused }) => {
      refresh()
      if (refused) {
        toast({ title: 'Collected, but not verified', description: `It is awaiting verification. ${refused}`, variant: 'destructive' })
      } else if (verified) {
        toast({ title: 'Collected and verified' })
      } else {
        toast({ title: 'Collection recorded', description: 'It is now awaiting verification.' })
      }
      onClose()
    },
  })

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="collection-method">Method received</Label>
        <select
          id="collection-method"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          value={method}
          onChange={(e) => { setMethod(e.target.value); mutation.reset() }}
        >
          {COLLECTION_METHODS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}{m.value === payment.method ? ' (requested)' : ''}</option>
          ))}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="collection-shift">Shift (optional)</Label>
        <Input id="collection-shift" placeholder="e.g. Morning" maxLength={20} value={shift} onChange={(e) => setShift(e.target.value)} />
      </div>
      <p className="text-sm text-muted-foreground" data-testid="collection-day">
        {day?.businessDate
          ? `Recorded on business day ${formatDate(day.businessDate)} (today).`
          : 'Recorded on today’s business day at this branch.'}
        {day?.ledgerDay?.status === 'CLOSED' && ' That day is already closed.'}
      </p>
      {mayVerify && (
        <p className="text-xs text-muted-foreground">
          To waive a joining fee or choose a start date, record the collection first, then verify.
        </p>
      )}
      {mutation.isError && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {describeRequestError(mutation.error, 'The collection was not recorded. Reload and try again.')}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button
          type="button"
          variant={mayVerify ? 'outline' : 'default'}
          loading={mutation.isPending && !mutation.variables}
          disabled={mutation.isPending}
          onClick={() => mutation.mutate(false)}
        >
          Record collection
        </Button>
        {mayVerify && (
          <Button
            type="button"
            loading={mutation.isPending && mutation.variables === true}
            disabled={mutation.isPending}
            onClick={() => mutation.mutate(true)}
          >
            Collect and verify
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
