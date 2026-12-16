'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ScrollDialog, ScrollDialogBody, ScrollDialogDescription, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle } from '@/components/ui/scroll-dialog'
import { REFERRAL_REASON_MAX, REFERRAL_REASON_MIN, validReason } from '@/lib/referrals/errors'

/** Suspend and End both need a reason of 10 to 500 characters (NEW-435 §3); the server keeps it in the audit trail. */
export function ReasonConfirmDialog({ open, onOpenChange, title, description, confirmLabel, destructive, pending, error, onConfirm }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmLabel: string
  destructive?: boolean
  pending?: boolean
  error?: string | null
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  const trimmed = reason.trim()
  const short = trimmed.length > 0 && trimmed.length < REFERRAL_REASON_MIN
  return (
    <ScrollDialog open={open} onOpenChange={(o) => { if (!o) setReason(''); onOpenChange(o) }} size="sm">
      <ScrollDialogHeader>
        <ScrollDialogTitle>{title}</ScrollDialogTitle>
        <ScrollDialogDescription>{description}</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-2">
        <Label htmlFor="referral-reason">Reason *</Label>
        <Textarea id="referral-reason" rows={3} maxLength={REFERRAL_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby="referral-reason-hint" />
        <p id="referral-reason-hint" className={`text-xs ${short ? 'text-destructive' : 'text-muted-foreground'}`}>
          At least {REFERRAL_REASON_MIN} characters. It is kept in the audit trail.
        </p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" variant={destructive ? 'destructive' : 'default'} loading={pending} disabled={!validReason(reason)} onClick={() => onConfirm(trimmed)}>{confirmLabel}</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
