'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AxiosResponse } from 'axios'
import { useMutation } from '@tanstack/react-query'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { withMember } from '@/components/features/family/quote-view'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ScrollDialog, ScrollDialogBody, ScrollDialogDescription, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle } from '@/components/ui/scroll-dialog'
import { newIdempotencyKey } from '@/lib/api/idempotency'
import { readApprovalOutcome } from '@/lib/api/approvals'
import type { ChangePreview } from '@/lib/api/family'
import { familyErrorMessage, isFamilyRequote } from '@/lib/family/errors'
import { REASON_MIN } from '@/lib/family/view'
import { formatCurrency } from '@/lib/utils'

/** What the member change costs, exactly as the server worked it out: the lines and `amountDelta`. */
export function ChangePreviewView({ preview }: { preview: ChangePreview }) {
  const rp = preview.refundPolicy
  const policy = typeof rp === 'string' ? rp : rp?.summary ?? (rp?.automaticRefund === false ? 'No refund is made automatically. A refund or credit goes through the usual staff refund path.' : undefined)
  return (
    <div className="space-y-3" data-testid="change-preview">
      {preview.lines.length > 0 && <PriceLines lines={withMember(preview.lines)} currency={preview.currency} />}
      <div className="flex items-center justify-between border-t pt-2 font-semibold" data-testid="amount-delta">
        <span>Amount to pay now</span><span>{formatCurrency(Number(preview.amountDelta), preview.currency)}</span>
      </div>
      {preview.period?.startDate && <p className="text-xs text-muted-foreground">{preview.period.startDate}{preview.period.endDate ? ` to ${preview.period.endDate}` : ''}</p>}
      {policy && <p className="text-xs text-muted-foreground" data-testid="refund-policy">{policy}</p>}
    </div>
  )
}

/**
 * Preview, then confirm: add, remove and replace share it. The preview is the server's quote; confirming sends only its
 * id, the reason and an idempotency key, the same key on a retry. A stale quote is priced again for staff to look at.
 */
export function ChangeFlow({ title, description, children, inputsValid, autoPreview, fetchPreview, apply, needsReason, reasonLabel = 'Reason *', confirmLabel, onClose, onDone }: {
  title: string
  description: string
  children?: ReactNode
  inputsValid: boolean
  autoPreview?: boolean
  fetchPreview: () => Promise<ChangePreview | undefined>
  apply: (preview: ChangePreview, key: string, reason: string) => Promise<AxiosResponse>
  needsReason?: boolean
  reasonLabel?: string
  confirmLabel: string
  onClose: () => void
  /** `pending` is true when the server answered 202: it was sent for approval, not done. */
  onDone: (outcome: { pending: boolean; summary?: string | null; requestId?: string | null }) => void
}) {
  const [preview, setPreview] = useState<ChangePreview | null>(null)
  const [reason, setReason] = useState('')
  const attempt = useRef<{ quote: string; key: string } | null>(null)

  const price = useMutation({ mutationFn: fetchPreview, onSuccess: (p) => setPreview(p ?? null), onError: () => setPreview(null) })
  // Price once when the dialog opens (remove has no inputs to wait for).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (autoPreview) price.mutate() }, [])
  const confirm = useMutation({
    mutationFn: () => {
      const p = preview as ChangePreview
      const id = p.quoteId ?? 'preview'
      if (!attempt.current || attempt.current.quote !== id) attempt.current = { quote: id, key: newIdempotencyKey() }
      return apply(p, attempt.current.key, reason.trim())
    },
    onSuccess: (res) => { attempt.current = null; const o = readApprovalOutcome(res); onDone({ pending: o.pending, summary: o.summary, requestId: o.requestId }) },
    onError: (err) => { if (isFamilyRequote(err)) { attempt.current = null; price.mutate() } },
  })
  const reasonOk = !needsReason || reason.trim().length >= REASON_MIN

  return (
    <ScrollDialog open onOpenChange={(o) => !o && onClose()} size="md">
      <ScrollDialogHeader><ScrollDialogTitle>{title}</ScrollDialogTitle><ScrollDialogDescription>{description}</ScrollDialogDescription></ScrollDialogHeader>
      <ScrollDialogBody className="space-y-4">
        {!autoPreview && !preview && children}
        {preview && <ChangePreviewView preview={preview} />}
        {preview && needsReason && (
          <div className="space-y-1.5"><Label htmlFor="change-reason">{reasonLabel} (at least {REASON_MIN} characters)</Label>
            <Textarea id="change-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        )}
        {price.error && <p role="alert" className="text-sm text-destructive" data-testid="preview-error">{familyErrorMessage(price.error, 'The price could not be worked out.')}</p>}
        {confirm.error && <p role="alert" className="text-sm text-destructive" data-testid="change-error">{familyErrorMessage(confirm.error, 'The change could not be made.')}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        {preview ? (
          <>
            {!autoPreview && <Button type="button" variant="outline" onClick={() => setPreview(null)}>Back</Button>}
            <Button type="button" loading={confirm.isPending} disabled={!reasonOk} onClick={() => confirm.mutate()}>{confirmLabel}</Button>
          </>
        ) : (
          !autoPreview && <Button type="button" loading={price.isPending} disabled={!inputsValid} onClick={() => price.mutate()}>Show price</Button>
        )}
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
