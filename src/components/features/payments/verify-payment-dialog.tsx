'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ChargeBreakdown } from '@/components/features/payments/charge-breakdown'
import { StartDateField, useBranchTimezone } from '@/components/features/payments/start-date-field'
import { SET_START_DATE_PERMISSION, startDateError } from '@/lib/subscriptions/start-date'
import { startsOnApproval } from '@/lib/subscriptions/dates'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { quotedFrom, WAIVE_JOINING_FEE_PERMISSION } from '@/lib/payments/charge'
import { holdsAtBranch, holdsPermission } from '@/lib/access/menu'
import { useGymAccess } from '@/hooks/use-gym-access'
import { formatMinor, toMinor } from '@/lib/money'
import { Payment } from '@/types'
import { readAllowedActions, reasonError } from '@/lib/subscriptions/allowed-actions'
import { WaiverAskSection, WaiverProvenanceBlock } from './waiver-ask-panel'
import { CollectionChoice, CollectionChoices, EMPTY_CHOICE, readChoice, useCollectionPreview } from './collection-choices'

/** A payment whose amount has a membership breakdown to look at before approving it. */
export const hasMembershipBreakdown = (payment: Payment) =>
  payment.paymentFor === 'MEMBERSHIP' && !!payment.referenceEntityId

interface VerifyPaymentDialogProps {
  /** The payment being approved; null keeps the dialog closed. */
  payment: Payment | null
  onClose: () => void
  onConfirm: (payment: Payment, choices: { waiveJoiningFee?: true; startDate?: string; reason?: string }) => void
  loading?: boolean
}

/**
 * NEW-407 / NEW-408: approving a membership payment shows the breakdown and, if allowed, the
 * joining fee waiver and (for a member's own request) the start date.
 */
export function VerifyPaymentDialog({ payment, onClose, onConfirm, loading }: VerifyPaymentDialogProps) {
  return (
    <Dialog open={!!payment} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Approve payment</DialogTitle>
          <DialogDescription>
            {payment ? `${formatMinor(toMinor(payment.amount), payment.currency || 'PKR')}${payment.user?.fullName ? ` from ${payment.user.fullName}` : ''}` : ''}
          </DialogDescription>
        </DialogHeader>
        {/* Keyed so the waiver never carries over from one payment to the next. */}
        {payment && <VerifyBody key={payment.id} payment={payment} onClose={onClose} onConfirm={onConfirm} loading={loading} />}
      </DialogContent>
    </Dialog>
  )
}

function VerifyBody({ payment, onClose, onConfirm, loading }: VerifyPaymentDialogProps & { payment: Payment }) {
  const { organization } = useGymAccess()
  const [waive, setWaive] = useState(false)
  const [waiveReason, setWaiveReason] = useState('')
  const [startDate, setStartDate] = useState('')
  const { data } = useQuery({
    queryKey: ['subscription-detail', payment.referenceEntityId],
    queryFn: () => subscriptionsApi.getStaffSubscription(payment.referenceEntityId!),
  })
  const subscription = data?.data?.subscription
  // NEW-425: a server that sends allowedActions decides the waiver and the start date, and prices it.
  const allowed = readAllowedActions(data?.data)
  const [choice, setChoice] = useState<CollectionChoice>(EMPTY_CHOICE)
  const [waiting, setWaiting] = useState(false)
  const preview = useCollectionPreview(allowed ? payment.referenceEntityId : null, allowed, choice, { pollMs: waiting ? 8000 : undefined })
  const branchId = payment.branchId ?? subscription?.branchId
  const mayWaive = branchId
    ? holdsAtBranch(organization, branchId, WAIVE_JOINING_FEE_PERMISSION)
    : holdsPermission(organization, WAIVE_JOINING_FEE_PERMISSION, 'branch')
  const maySetStart = !!subscription && startsOnApproval(subscription) && !!branchId &&
    holdsAtBranch(organization, branchId, SET_START_DATE_PERMISSION)
  const timeZone = useBranchTimezone(branchId, maySetStart)

  if (allowed) {
    const read = readChoice(allowed, choice)
    return (
      <>
        <WaiverProvenanceBlock paymentId={payment.id} />
        <CollectionChoices actions={allowed} choice={choice} onChange={setChoice} preview={preview} />
        <WaiverAskSection payment={payment} branchId={branchId} actions={allowed} preview={preview} method={String(payment.method)} startDate={choice.startDate} onWaiting={setWaiting} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            type="button"
            loading={loading}
            disabled={!read.ready || preview.error != null}
            onClick={() => onConfirm(payment, read.body)}
          >
            Approve payment
          </Button>
        </DialogFooter>
      </>
    )
  }

  return (
    <>
      <WaiverProvenanceBlock paymentId={payment.id} />
      {subscription && (
        <ChargeBreakdown
          planId={subscription.membershipPlanId}
          branchId={branchId}
          userId={payment.userId}
          currency={payment.currency}
          recordedAmount={payment.amount}
          quoted={quotedFrom(payment, subscription)}
          mayWaive={mayWaive}
          waive={waive}
          onWaiveChange={(on) => { setWaive(on); if (!on) setWaiveReason('') }}
          reason={waiveReason}
          onReasonChange={setWaiveReason}
        />
      )}
      {maySetStart && <StartDateField timeZone={timeZone} value={startDate} onChange={setStartDate} />}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button
          type="button"
          loading={loading}
          disabled={!!startDateError(startDate, new Date(), timeZone) || (waive && !!reasonError(waiveReason))}
          onClick={() => onConfirm(payment, {
            ...(waive ? { waiveJoiningFee: true as const, reason: waiveReason.trim() } : {}),
            ...(startDate ? { startDate } : {}),
          })}
        >
          Approve payment
        </Button>
      </DialogFooter>
    </>
  )
}
