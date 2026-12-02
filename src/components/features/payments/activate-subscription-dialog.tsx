'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { StartDateField } from '@/components/features/payments/start-date-field'
import { startDateError } from '@/lib/subscriptions/start-date'
import { MemberSubscription } from '@/types'

interface Props {
  subscription: MemberSubscription | null
  onClose: () => void
  onConfirm: (id: string, startDate?: string) => void
  loading?: boolean
}

/** NEW-408: activating a member's request without a payment, with an optional start date. */
export function ActivateSubscriptionDialog({ subscription, onClose, onConfirm, loading }: Props) {
  return (
    <Dialog open={!!subscription} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Activate subscription</DialogTitle>
          <DialogDescription>No payment is recorded by this.</DialogDescription>
        </DialogHeader>
        {subscription && (
          <Body key={subscription.id} subscription={subscription} onClose={onClose} onConfirm={onConfirm} loading={loading} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function Body({ subscription, onClose, onConfirm, loading }: Props & { subscription: MemberSubscription }) {
  const [startDate, setStartDate] = useState('')
  return (
    <>
      <StartDateField value={startDate} onChange={setStartDate} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button
          type="button"
          loading={loading}
          disabled={!!startDateError(startDate)}
          onClick={() => onConfirm(subscription.id, startDate || undefined)}
        >
          Activate
        </Button>
      </DialogFooter>
    </>
  )
}
