'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { ScrollDialog, ScrollDialogBody, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle, ScrollDialogDescription } from '@/components/ui/scroll-dialog'

const MAX_REASON = 500

/** NEW-432: deactivate and archive both ask for a reason; the server keeps it in the audit trail. */
export function ReasonDialog({ open, onOpenChange, title, description, confirmLabel, pending, error, onConfirm }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  confirmLabel: string
  pending?: boolean
  error?: string | null
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  const trimmed = reason.trim()
  return (
    <ScrollDialog open={open} onOpenChange={(o) => { if (!o) setReason(''); onOpenChange(o) }} size="sm">
      <ScrollDialogHeader>
        <ScrollDialogTitle>{title}</ScrollDialogTitle>
        <ScrollDialogDescription>{description}</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-2">
        <Label htmlFor="option-reason">Reason *</Label>
        <Textarea id="option-reason" rows={3} maxLength={MAX_REASON} value={reason} onChange={(e) => setReason(e.target.value)} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" loading={pending} disabled={!trimmed} onClick={() => onConfirm(trimmed)}>{confirmLabel}</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
