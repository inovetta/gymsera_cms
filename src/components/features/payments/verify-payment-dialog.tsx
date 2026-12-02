'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ChargeBreakdown } from '@/components/features/payments/charge-breakdown'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { WAIVE_JOINING_FEE_PERMISSION } from '@/lib/payments/charge'
import { holdsAtBranch, holdsPermission } from '@/lib/access/menu'
import { useGymAccess } from '@/hooks/use-gym-access'
import { formatMinor, toMinor } from '@/lib/money'
import { Payment } from '@/types'

/** A payment whose amount has a membership breakdown to look at before approving it. */
export const hasMembershipBreakdown = (payment: Payment) =>
  payment.paymentFor === 'MEMBERSHIP' && !!payment.referenceEntityId

interface VerifyPaymentDialogProps {
  /** The payment being approved; null keeps the dialog closed. */
  payment: Payment | null
  onClose: () => void
  onConfirm: (payment: Payment, waiveJoiningFee: boolean) => void
  loading?: boolean
}

/** NEW-407: approving a membership payment shows the breakdown and, if allowed, the waiver. */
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
  const { data } = useQuery({
    queryKey: ['subscription-detail', payment.referenceEntityId],
    queryFn: () => subscriptionsApi.getStaffSubscription(payment.referenceEntityId!),
  })
  const subscription = data?.data?.subscription
  const branchId = payment.branchId ?? subscription?.branchId
  const mayWaive = branchId
    ? holdsAtBranch(organization, branchId, WAIVE_JOINING_FEE_PERMISSION)
    : holdsPermission(organization, WAIVE_JOINING_FEE_PERMISSION, 'branch')

  return (
    <>
      {subscription && (
        <ChargeBreakdown
          planId={subscription.membershipPlanId}
          branchId={branchId}
          userId={payment.userId}
          currency={payment.currency}
          recordedAmount={payment.amount}
          mayWaive={mayWaive}
          waive={waive}
          onWaiveChange={setWaive}
        />
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="button" loading={loading} onClick={() => onConfirm(payment, waive)}>Approve payment</Button>
      </DialogFooter>
    </>
  )
}
