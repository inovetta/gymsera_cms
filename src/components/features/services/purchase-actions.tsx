'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ScrollDialog, ScrollDialogBody, ScrollDialogDescription, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle } from '@/components/ui/scroll-dialog'
import { ReasonDialog } from '@/components/features/pricing/reason-dialog'
import { SELECT_CLASS } from '@/components/features/services/select-class'
import { newIdempotencyKey } from '@/lib/api/idempotency'
import { servicesApi, type SaleMethod, type ServicePurchase } from '@/lib/api/services'
import { serviceErrorMessage, isServiceRequote } from '@/lib/services/errors'
import { SALE_METHODS } from '@/lib/services/view'
import { useServiceAccess } from '@/hooks/use-service-access'
import { useToast } from '@/hooks/use-toast'
import { formatCurrency } from '@/lib/utils'
import { holdsAtBranch } from '@/lib/access/menu'

/**
 * Services have no request tier. Every button comes from the server's detail `allowedActions`: an action the
 * server did not send is not shown, `{allowed:false, reasonCode}` shows it off with the reason. The client
 * computes no permission. (Whether a purchase counts sessions is shown data, not a permission.)
 */
type ActionKey = keyof NonNullable<ServicePurchase['allowedActions']>
const REASON_COPY: Record<string, string> = {
  permission_denied: 'You do not have the permission for this at this branch.',
  service_purchase_not_active: 'The purchase is not active.',
  service_purchase_not_cancellable: 'The purchase can no longer be cancelled.',
  service_payment_decision_required: 'Verify or reject the waiting payment first.',
  sessions_not_applicable: 'This purchase has no session count.',
  insufficient_sessions: 'No sessions are left.',
  restore_exceeds_used_sessions: 'There are no used sessions to give back.',
  service_purchase_not_found: 'This purchase could not be found.',
}
const offReason = (p: ServicePurchase, key: ActionKey): string | null => {
  const a = p.allowedActions?.[key]
  if (!a || a.allowed) return null
  return (a.reasonCode && REASON_COPY[a.reasonCode]) || 'Not available right now.'
}
const sent = (p: ServicePurchase, key: ActionKey) => !!p.allowedActions?.[key]

function SessionDialog({ open, onOpenChange, mode, pending, error, onConfirm }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'use' | 'restore'
  pending?: boolean
  error?: string | null
  onConfirm: (quantity: number, reason: string) => void
}) {
  const [quantity, setQuantity] = useState('1')
  const [reason, setReason] = useState('')
  const ok = /^\d+$/.test(quantity.trim()) && Number(quantity) >= 1 && reason.length <= 500
  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="sm">
      <ScrollDialogHeader>
        <ScrollDialogTitle>{mode === 'use' ? 'Use sessions' : 'Restore sessions'}</ScrollDialogTitle>
        <ScrollDialogDescription>{mode === 'use' ? 'Takes sessions off the balance. Every change is kept in the purchase history.' : 'Gives back sessions that were used by mistake. You cannot restore more than were used.'}</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-3">
        <div className="space-y-1.5"><Label htmlFor="session-qty">Number of sessions *</Label><Input id="session-qty" inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="session-reason">Reason</Label><Textarea id="session-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        {error && <p role="alert" className="text-sm text-destructive" data-testid="session-error">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" loading={pending} disabled={!ok} onClick={() => onConfirm(Number(quantity), reason.trim())}>{mode === 'use' ? 'Use sessions' : 'Restore sessions'}</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}

function RecordPaymentDialog({ purchase, open, onOpenChange, onDone }: { purchase: ServicePurchase; open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [method, setMethod] = useState<SaleMethod>('CASH')
  const key = useRef<{ fingerprint: string; key: string } | null>(null)
  const quoteId = purchase.quoteId
  const pay = useMutation({
    mutationFn: () => {
      const fingerprint = `${purchase.id}|${quoteId}|${method}`
      if (!key.current || key.current.fingerprint !== fingerprint) key.current = { fingerprint, key: newIdempotencyKey() }
      return servicesApi.recordPayment({ ...purchase, quoteId: quoteId as string }, method, key.current.key)
    },
    onSuccess: () => {
      key.current = null
      queryClient.invalidateQueries({ queryKey: ['service-purchase'] })
      queryClient.invalidateQueries({ queryKey: ['service-purchases'] })
      queryClient.invalidateQueries({ queryKey: ['payments'] })
      toast({ title: 'Payment recorded' })
      onOpenChange(false)
      onDone()
    },
    onError: (err) => { if (isServiceRequote(err)) queryClient.invalidateQueries({ queryKey: ['service-purchase'] }) },
  })
  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="sm">
      <ScrollDialogHeader>
        <ScrollDialogTitle>Record payment</ScrollDialogTitle>
        <ScrollDialogDescription>The amount is the price that was quoted for this purchase. It cannot be changed.</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-3">
        <p className="text-sm">Amount: <span className="font-semibold" data-testid="payment-amount">{formatCurrency(Number(purchase.amount), purchase.currency)}</span></p>
        <div className="space-y-1.5">
          <Label htmlFor="pay-method">Payment method *</Label>
          <select id="pay-method" className={SELECT_CLASS} value={method} onChange={(e) => setMethod(e.target.value as SaleMethod)}>
            {SALE_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </div>
        {!quoteId && <p className="text-sm text-muted-foreground" data-testid="no-quote-note">The server did not send the quote for this purchase, so a payment cannot be recorded from here yet.</p>}
        {pay.error && <p role="alert" className="text-sm text-destructive" data-testid="payment-error">{serviceErrorMessage(pay.error, 'The payment could not be recorded.')}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" loading={pay.isPending} disabled={!quoteId} onClick={() => pay.mutate()}>Record payment</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}

/**
 * NEW-433: what staff can do with one purchase. Shown by permission at the purchase's branch and by the
 * the server's allowedActions. Services have no request tier.
 * Refunds go through the existing Payments refund screen.
 */
export function PurchaseActions({ purchase, onChanged }: { purchase: ServicePurchase; onChanged: () => void }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const access = useServiceAccess()
  const [dialog, setDialog] = useState<null | 'use' | 'restore' | 'cancel' | 'pay'>(null)
  const done = () => { queryClient.invalidateQueries({ queryKey: ['service-purchase'] }); queryClient.invalidateQueries({ queryKey: ['service-purchases'] }); onChanged() }

  const session = useMutation({
    mutationFn: (v: { mode: 'use' | 'restore'; quantity: number; reason: string }) =>
      (v.mode === 'use' ? servicesApi.useSessions : servicesApi.restoreSessions)(purchase.id, { quantity: v.quantity, ...(v.reason ? { reason: v.reason } : {}) }),
    onSuccess: (res, v) => { setDialog(null); toast({ title: v.mode === 'use' ? 'Sessions used' : 'Sessions restored', description: res.data ? `${res.data.remainingSessions ?? 0} left.` : undefined }); done() },
  })
  const cancel = useMutation({
    mutationFn: (reason: string) => servicesApi.cancelPurchase(purchase.id, reason),
    onSuccess: () => { setDialog(null); toast({ title: 'Purchase cancelled' }); done() },
  })

  const sessionsCounted = purchase.remainingSessions !== null && purchase.remainingSessions !== undefined
  const maySessions = sessionsCounted && (sent(purchase, 'useSession') || sent(purchase, 'restoreSession'))
  const mayCancel = sent(purchase, 'cancel')
  const mayRecord = sent(purchase, 'recordPayment')
  const useOff = offReason(purchase, 'useSession')
  const restoreOff = offReason(purchase, 'restoreSession')
  const cancelOff = offReason(purchase, 'cancel')
  const payOff = offReason(purchase, 'recordPayment')
  const mayRefund = (purchase.status === 'ACTIVE' || purchase.status === 'CANCELLED') && holdsAtBranch(access.organization, purchase.branchId, 'payments.view')

  return (
    <div className="space-y-2" data-testid="purchase-actions">
      <div className="flex flex-wrap gap-2">
        {mayRecord && <Button size="sm" disabled={!!payOff} title={payOff ?? undefined} onClick={() => setDialog('pay')}>Record payment</Button>}
        {maySessions && (
          <>
            {sent(purchase, 'useSession') && <Button size="sm" variant="outline" disabled={!!useOff} title={useOff ?? undefined} onClick={() => { session.reset(); setDialog('use') }}>Use sessions</Button>}
            {sent(purchase, 'restoreSession') && <Button size="sm" variant="outline" disabled={!!restoreOff} title={restoreOff ?? undefined} onClick={() => { session.reset(); setDialog('restore') }}>Restore sessions</Button>}
          </>
        )}
        {mayCancel && <Button size="sm" variant="outline" disabled={!!cancelOff} title={cancelOff ?? undefined} onClick={() => { cancel.reset(); setDialog('cancel') }}>Cancel purchase</Button>}
        {mayRefund && <Link href="/gym/payments" className={buttonVariants({ size: 'sm', variant: 'ghost' })}>Refund from Payments</Link>}
      </div>

      {dialog === 'pay' && <RecordPaymentDialog purchase={purchase} open onOpenChange={(o) => !o && setDialog(null)} onDone={onChanged} />}
      {(dialog === 'use' || dialog === 'restore') && (
        <SessionDialog open mode={dialog} onOpenChange={(o) => !o && setDialog(null)} pending={session.isPending}
          error={session.error ? serviceErrorMessage(session.error, 'The sessions could not be changed.') : null}
          onConfirm={(quantity, reason) => session.mutate({ mode: dialog, quantity, reason })} />
      )}
      <ReasonDialog open={dialog === 'cancel'} onOpenChange={(o) => !o && setDialog(null)} title="Cancel this purchase?"
        description="The purchase stops. Money already taken is not removed: refund it from Payments if it should be given back."
        confirmLabel="Cancel purchase" pending={cancel.isPending}
        error={cancel.error ? serviceErrorMessage(cancel.error, 'The purchase could not be cancelled.') : null}
        onConfirm={(reason) => cancel.mutate(reason)} />
    </div>
  )
}
