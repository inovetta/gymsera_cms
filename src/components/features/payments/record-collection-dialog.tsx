'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LedgerDayView, ledgerApi } from '@/lib/api/ledger'
import { paymentsApi } from '@/lib/api/payments'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { describeRequestError } from '@/lib/api/request-errors'
import { knownPricingError } from '@/lib/pricing/errors'
import { holdsAtBranch } from '@/lib/access/menu'
import { useGymAccess } from '@/hooks/use-gym-access'
import { useToast } from '@/hooks/use-toast'
import { formatMoney } from '@/lib/money'
import { formatDate } from '@/lib/utils'
import { genderErrorMessage } from '@/lib/members/gym-gender'
import type { ApprovalExtras } from '@/lib/subscriptions/approval-extras'
import { ACTION_LABELS, AllowedActions, actionErrorMessage, isAllowed, readAllowedActions } from '@/lib/subscriptions/allowed-actions'
import { isAlreadyCollected } from '@/lib/waiver/copy'
import { WaiverAskSection } from './waiver-ask-panel'
import { CollectionChoice, CollectionChoices, EMPTY_CHOICE, readChoice, refreshAfterCollection, useCollectionPreview } from './collection-choices'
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

/** Record only, collect and verify in one step, or (left out) whichever the server allows. */
export type CollectionMode = 'record' | 'collectAndVerify'

interface Props {
  /** The uncollected payment; null keeps the dialog closed. */
  payment: Payment | null
  branchId?: string | null
  memberName?: string | null
  mode?: CollectionMode
  /** NEW-426: sent with the call that approves (collect and verify, or the verify step). */
  approvalExtras?: ApprovalExtras
  onClose: () => void
}

/** The membership a payment pays for, when it has one (its detail carries `allowedActions`). */
const membershipOf = (payment: Payment) =>
  payment.paymentFor === 'MEMBERSHIP' && payment.referenceEntityId ? payment.referenceEntityId : null

/**
 * NEW-420 / NEW-423: records the collection of an existing payment (it never creates a second one).
 * The money is entered on the branch's current business day, which is the server's to say.
 * NEW-425: for a membership on a server that sends `allowedActions`, the buttons, the joining fee
 * waiver and the start date follow it, and the amounts are the server's collection preview.
 */
export function RecordCollectionDialog({ payment, branchId, memberName, mode, approvalExtras, onClose }: Props) {
  return (
    <Dialog open={!!payment} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{mode === 'collectAndVerify' ? ACTION_LABELS.collectAndVerify : ACTION_LABELS.recordCollection}</DialogTitle>
          <DialogDescription>
            {payment ? `${formatMoney(payment.amount, payment.currency || 'PKR')}${memberName ? ` from ${memberName}` : ''}. ` : ''}
            {mode === 'collectAndVerify'
              ? 'Confirm the money has been received. It is verified at the same time.'
              : 'Confirm the money has been received. It stays awaiting verification until someone verifies it.'}
          </DialogDescription>
        </DialogHeader>
        {payment && <Chooser key={payment.id} payment={payment} branchId={branchId ?? payment.branchId} mode={mode} approvalExtras={approvalExtras} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

/** Reads the membership's `allowedActions`; an older server (or none to read) keeps the old dialog. */
function Chooser({ payment, branchId, mode, approvalExtras, onClose }: { payment: Payment; branchId?: string | null; mode?: CollectionMode; approvalExtras?: ApprovalExtras; onClose: () => void }) {
  const subscriptionId = membershipOf(payment)
  const detail = useQuery({
    queryKey: ['subscription-detail', subscriptionId],
    queryFn: () => subscriptionsApi.getStaffSubscription(subscriptionId!),
    enabled: !!subscriptionId,
    retry: false,
  })
  if (subscriptionId && detail.isLoading) {
    return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
  }
  const actions = subscriptionId ? readAllowedActions(detail.data?.data) : null
  if (subscriptionId && actions) {
    return <ActionBody payment={payment} subscriptionId={subscriptionId} actions={actions} branchId={branchId} mode={mode} approvalExtras={approvalExtras} onClose={onClose} />
  }
  return <Body payment={payment} branchId={branchId} approvalExtras={approvalExtras} onClose={onClose} />
}

const REFRESH_KEYS = ['payments', 'user-payments', 'user-subscriptions', 'staff-subscriptions', 'subscription-detail', 'ledger', 'gym-members']


/** Method, shift and the branch's business day: the same for both bodies. */
function MethodAndDay({ payment, branchId, method, setMethod, shift, setShift }: {
  payment: Payment; branchId?: string | null; method: string; setMethod: (m: string) => void; shift: string; setShift: (s: string) => void
}) {
  const { organization } = useGymAccess()
  // The branch's "today" is the server's; without the ledger permission it is not shown as a date.
  const mayReadDay = !!branchId && holdsAtBranch(organization, branchId, 'ledger.today.view')
  const dayQuery = useQuery({
    queryKey: ['ledger', 'today', branchId],
    queryFn: () => ledgerApi.today(branchId),
    enabled: mayReadDay,
    retry: false,
  })
  const day = dayQuery.data?.data as LedgerDayView | undefined
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="collection-method">Method received</Label>
        <select
          id="collection-method"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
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
    </>
  )
}

/** NEW-425: one call, `collect` or `collectAndVerify`, with what the server allowed this person to choose. */
function ActionBody({ payment, subscriptionId, actions, branchId, mode, approvalExtras, onClose }: {
  payment: Payment; subscriptionId: string; actions: AllowedActions; branchId?: string | null; mode?: CollectionMode; approvalExtras?: ApprovalExtras; onClose: () => void
}) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [method, setMethod] = useState<string>(payment.method)
  const [shift, setShift] = useState('')
  const [choice, setChoice] = useState<CollectionChoice>(EMPTY_CHOICE)
  // While a waiver request waits for its decision the preview is read again every few seconds.
  const [waiting, setWaiting] = useState(false)
  const preview = useCollectionPreview(subscriptionId, actions, choice, { pollMs: waiting ? 8000 : undefined })
  const read = readChoice(actions, choice)

  const mayRecord = mode !== 'collectAndVerify' && isAllowed(actions, 'recordCollection')
  const mayCollectAndVerify = mode !== 'record' && isAllowed(actions, 'collectAndVerify')

  const mutation = useMutation({
    mutationFn: (action: 'collect' | 'collectAndVerify') =>
      paymentsApi.paymentAction(payment.id, {
        action,
        method,
        ...(shift.trim() ? { shift: shift.trim() } : {}),
        ...read.body,
        ...(action === 'collectAndVerify' ? approvalExtras : {}),
      }),
    onSuccess: (res, action) => {
      refreshAfterCollection(queryClient, REFRESH_KEYS)
      const waiver = res?.data?.joiningFeeWaiver
      const waived = waiver ? `Joining fee waived${waiver.approvedBy?.name ? `, approved by ${waiver.approvedBy.name}` : ''}.` : null
      toast(action === 'collectAndVerify'
        ? { title: 'Collected and verified', ...(waived ? { description: waived } : {}) }
        : { title: 'Collection recorded', description: `${waived ? `${waived} ` : ''}It is now awaiting verification.` })
      onClose()
    },
    // The membership may have changed meanwhile (e.g. someone else collected it): read the detail
    // again so the buttons follow the server's new allowedActions. The refusal stays on screen.
    onError: () => refreshAfterCollection(queryClient, REFRESH_KEYS),
  })

  const blocked = !read.ready || !preview.preview || preview.error != null || mutation.isPending
  const change = (next: CollectionChoice) => { setChoice(next); mutation.reset() }

  return (
    <>
      <MethodAndDay payment={payment} branchId={branchId} method={method} setMethod={(m) => { setMethod(m); mutation.reset() }} shift={shift} setShift={setShift} />
      <CollectionChoices actions={actions} choice={choice} onChange={change} preview={preview} />
      <WaiverAskSection payment={payment} actions={actions} preview={preview} onWaiting={setWaiting} />
      {!mayRecord && !mayCollectAndVerify && !mutation.isError && (
        <p className="text-sm text-muted-foreground" role="status">This payment cannot be collected by you here.</p>
      )}
      {mutation.isError && isAlreadyCollected(mutation.error) && (
        <p className="text-sm font-medium" role="status" data-testid="already-collected">
          {actionErrorMessage(mutation.error)}
        </p>
      )}
      {mutation.isError && !isAlreadyCollected(mutation.error) && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {(mutation.variables === 'collectAndVerify' && approvalExtras?.gymGender ? genderErrorMessage(mutation.error) : null) ?? actionErrorMessage(mutation.error) ?? describeRequestError(mutation.error, 'The collection was not recorded. Reload and try again.')}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        {mayRecord && (
          <Button
            type="button"
            variant={mayCollectAndVerify ? 'outline' : 'default'}
            loading={mutation.isPending && mutation.variables === 'collect'}
            disabled={blocked}
            onClick={() => mutation.mutate('collect')}
          >
            {ACTION_LABELS.recordCollection}
          </Button>
        )}
        {mayCollectAndVerify && (
          <Button
            type="button"
            loading={mutation.isPending && mutation.variables === 'collectAndVerify'}
            disabled={blocked}
            onClick={() => mutation.mutate('collectAndVerify')}
          >
            {ACTION_LABELS.collectAndVerify}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}

function Body({ payment, branchId, approvalExtras, onClose }: { payment: Payment; branchId?: string | null; approvalExtras?: ApprovalExtras; onClose: () => void }) {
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
        await paymentsApi.paymentAction(payment.id, { action: 'verify', ...approvalExtras })
        return { verified: true, refused: null }
      } catch (error) {
        return { verified: false, refused: (approvalExtras?.gymGender ? genderErrorMessage(error) : null) ?? knownPricingError(error) ?? describeRequestError(error, 'Try verifying it again.') }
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
      {mutation.isError && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {knownPricingError(mutation.error) ?? describeRequestError(mutation.error, 'The collection was not recorded. Reload and try again.')}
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
