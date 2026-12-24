'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ScrollDialog, ScrollDialogBody, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle, ScrollDialogDescription } from '@/components/ui/scroll-dialog'

/** The server refuses a waiver reason shorter than this on enrolment (validator `reason`, 10 to 500). */
export const WAIVER_REASON_MIN = 10
const MAX_REASON = 500

/**
 * NEW-432: waive the joining fee on a quoted purchase. Needs `payments.waive_joining_fee`; the reason is
 * required and audited. The server re-prices the quote without the fee, so the total shown afterwards is its own.
 */
export function WaiverDialog({ open, onOpenChange, current, prefill, error, onApply, onRemove }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  current?: string | null
  /** Shown when there is no waiver yet (a reason already typed elsewhere on the screen). */
  prefill?: string
  error?: string | null
  onApply: (reason: string) => void
  onRemove?: () => void
}) {
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  useEffect(() => { if (open) { setReason(current ?? prefill ?? ''); setTouched(false) } }, [open, current]) // eslint-disable-line react-hooks/exhaustive-deps
  const ok = reason.trim().length >= WAIVER_REASON_MIN
  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="sm">
      <ScrollDialogHeader>
        <ScrollDialogTitle>Waive joining fee</ScrollDialogTitle>
        <ScrollDialogDescription>The joining fee is not charged. The reason is kept on record with your name.</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-2">
        <Label htmlFor="waive-reason">Reason *</Label>
        <Textarea id="waive-reason" rows={3} maxLength={MAX_REASON} value={reason} onChange={(e) => setReason(e.target.value)} />
        {touched && !ok && <p role="alert" className="text-sm text-destructive">Give a reason of at least {WAIVER_REASON_MIN} characters.</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        {current && onRemove && <Button type="button" variant="ghost" onClick={onRemove}>Charge the fee</Button>}
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" onClick={() => { setTouched(true); if (ok) onApply(reason.trim()) }}>Waive the fee</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
