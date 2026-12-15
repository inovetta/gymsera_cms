'use client'

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { subscriptionsApi, staffActionToast } from '@/lib/api/subscriptions'
import { startDateBounds } from '@/lib/subscriptions/start-date'
import { freezeEndDate, freezeErrorMessage, type FreezeAllowance } from '@/lib/subscriptions/freeze'
import { formatDate } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  subscriptionId: string
  /** From the staff detail when the server sends it, else the plan's total (`freezeLimitDays`). */
  allowance: FreezeAllowance | null
  timeZone?: string
  onDone: () => void
}

/**
 * NEW-429: staff freeze directly with `{startDate, days, reason?}`. The reason is optional here.
 * The server checks the permission, the allowance and the dates, and answers with a coded error
 * that is shown as it is; the form only stops an empty or non-numeric entry.
 */
export function StaffFreezeDialog({ open, onOpenChange, subscriptionId, allowance, timeZone, onDone }: Props) {
  const { toast } = useToast()
  const today = startDateBounds(new Date(), timeZone).min
  const [startDate, setStartDate] = useState('')
  const [days, setDays] = useState('')
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)

  const start = startDate || today
  const dayCount = /^\d+$/.test(days.trim()) ? Number(days.trim()) : 0
  const daysError = dayCount < 1 ? 'Enter the number of days, 1 or more.' : null
  const remaining = allowance?.remainingDays ??
    (typeof allowance?.allowanceDays === 'number' ? Math.max(0, allowance.allowanceDays - (allowance.usedDays ?? 0)) : null)
  const endsOn = dayCount >= 1 ? freezeEndDate(start, dayCount) : null

  const reset = () => { setStartDate(''); setDays(''); setReason(''); setTouched(false) }
  const mutation = useMutation({
    mutationFn: () => subscriptionsApi.freezeSubscription(subscriptionId, {
      startDate: start,
      days: dayCount,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    }),
    onSuccess: (res) => { reset(); onOpenChange(false); onDone(); toast(staffActionToast(res?.data, 'Subscription frozen')) },
    onError: (err) => toast({ title: 'Could not freeze', description: freezeErrorMessage(err), variant: 'destructive' }),
  })

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o) }}>
      <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Freeze Subscription</DialogTitle>
          <DialogDescription data-testid="freeze-allowance">
            {allowance && typeof allowance.allowanceDays === 'number'
              ? `${allowance.usedDays ?? 0} of ${allowance.allowanceDays} freeze days used${remaining !== null ? ` · ${remaining} left` : ''}.`
              : 'The plan’s freeze allowance is checked when you save.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => { e.preventDefault(); setTouched(true); if (!daysError) mutation.mutate() }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="staff-freeze-start">Start date</Label>
              <Input id="staff-freeze-start" type="date" min={today} value={startDate || today} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="staff-freeze-days">Days</Label>
              <Input id="staff-freeze-days" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
            </div>
          </div>
          {endsOn && <p className="text-xs text-muted-foreground">Frozen through {formatDate(endsOn)}; the end date moves forward by the same days.</p>}
          {touched && daysError && <p role="alert" className="text-xs text-destructive">{daysError}</p>}
          <div className="space-y-1">
            <Label htmlFor="staff-freeze-reason">Reason <span className="text-xs text-muted-foreground">(optional)</span></Label>
            <Textarea id="staff-freeze-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={mutation.isPending}>Freeze</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
