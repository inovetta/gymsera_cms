'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { activateErrorMessage } from '@/lib/subscriptions/activate'
import { ACTION_LABELS, AllowedActions, actionErrorMessage, startDateRange } from '@/lib/subscriptions/allowed-actions'
import { useToast } from '@/hooks/use-toast'
import { genderErrorMessage } from '@/lib/members/gym-gender'
import type { ApprovalExtras } from '@/lib/subscriptions/approval-extras'
import { CollectionChoice, CollectionChoices, EMPTY_CHOICE, readChoice, refreshAfterCollection, useCollectionPreview } from './collection-choices'

const ACTIVATE_REFRESH_KEYS = ['staff-subscriptions', 'subscription-detail', 'gym-members', 'ledger']

interface Props {
  /** The pending membership; null keeps the dialog closed. */
  subscriptionId: string | null
  actions: AllowedActions | null
  memberName?: string | null
  /** NEW-426: sent with the approval (only fields that were chosen). */
  approvalExtras?: ApprovalExtras
  onClose: () => void
}

/**
 * NEW-425: Activate without payment, shown only when the server allows it. A start date (today or
 * up to the server's earliest day) is offered only when `setStartDate` is allowed; the end date
 * shown is the server's.
 */
export function ActivateWithoutPaymentDialog({ subscriptionId, actions, memberName, approvalExtras, onClose }: Props) {
  const open = !!subscriptionId && !!actions
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{ACTION_LABELS.activateWithoutPayment}</DialogTitle>
          <DialogDescription>
            {memberName ? `${memberName}'s membership becomes active ` : 'The membership becomes active '}
            without any money recorded.
          </DialogDescription>
        </DialogHeader>
        {open && <Body key={subscriptionId} subscriptionId={subscriptionId!} actions={actions!} approvalExtras={approvalExtras} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function Body({ subscriptionId, actions, approvalExtras, onClose }: { subscriptionId: string; actions: AllowedActions; approvalExtras?: ApprovalExtras; onClose: () => void }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  // No money is taken, so there is nothing to waive.
  const dateOnly: AllowedActions = { ...actions, waiveJoiningFee: { allowed: false } }
  const [choice, setChoice] = useState<CollectionChoice>(EMPTY_CHOICE)
  const hasRange = !!startDateRange(dateOnly)
  const preview = useCollectionPreview(hasRange ? subscriptionId : null, dateOnly, choice)
  const read = readChoice(dateOnly, choice)

  const mutation = useMutation({
    mutationFn: () => subscriptionsApi.activateSubscription(subscriptionId, {
      ...(read.body.startDate ? { startDate: read.body.startDate } : {}),
      ...(read.body.reason ? { reason: read.body.reason } : {}),
      ...approvalExtras,
    }),
    onSuccess: () => {
      refreshAfterCollection(queryClient, ACTIVATE_REFRESH_KEYS)
      toast({ title: 'Subscription activated' })
      onClose()
    },
    // Refused: read the membership again so its buttons follow the server; the refusal stays shown.
    onError: () => refreshAfterCollection(queryClient, ACTIVATE_REFRESH_KEYS),
  })

  return (
    <>
      {hasRange && (
        <CollectionChoices
          actions={dateOnly}
          choice={choice}
          onChange={(next) => { setChoice(next); mutation.reset() }}
          preview={preview}
          showAmounts={false}
        />
      )}
      {mutation.isError && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {(approvalExtras?.gymGender ? genderErrorMessage(mutation.error) : null) ?? actionErrorMessage(mutation.error) ?? activateErrorMessage(mutation.error)}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button
          type="button"
          loading={mutation.isPending}
          disabled={!read.ready || (hasRange && preview.error != null) || mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          {ACTION_LABELS.activateWithoutPayment}
        </Button>
      </DialogFooter>
    </>
  )
}
