'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ScrollDialog, ScrollDialogBody, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle, ScrollDialogDescription } from '@/components/ui/scroll-dialog'
import type { Concession, DiscountType } from '@/lib/pricing/types'

export const DISCOUNT_APPLY_PERMISSION = 'subscriptions.discount.apply'
const MAX_REASON = 500

/**
 * NEW-432: a manual concession. It is only a candidate the server prices: it competes with the option's
 * own discount (the highest eligible wins) and the server checks the permission, the role and the reason.
 */
export function ConcessionDialog({ open, onOpenChange, current, error, onApply, onRemove }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  current?: Concession | null
  /** The server's sentence if the last quote refused it. */
  error?: string | null
  onApply: (concession: Concession) => void
  onRemove?: () => void
}) {
  const [type, setType] = useState<DiscountType>('PERCENT')
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  useEffect(() => {
    if (!open) return
    setType(current?.type ?? 'PERCENT')
    setValue(current ? String(current.value) : '')
    setReason(current?.reason ?? '')
    setTouched(false)
  }, [open, current])

  const num = Number(value)
  const problems: string[] = []
  if (value.trim() === '' || !Number.isFinite(num) || num <= 0) problems.push('Enter a discount greater than 0.')
  else if (type === 'PERCENT' && num > 100) problems.push('A percent discount can be at most 100.')
  if (!reason.trim()) problems.push('Say why this discount is given. A reason is required.')

  const apply = () => {
    setTouched(true)
    if (problems.length) return
    onApply({ type, value: num, reason: reason.trim() })
  }

  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="sm">
      <ScrollDialogHeader>
        <ScrollDialogTitle>Manual concession</ScrollDialogTitle>
        <ScrollDialogDescription>
          A discount for this one purchase. The server prices it, keeps the reason on record, and uses the larger of this and the option&apos;s own discount.
        </ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="con-type">Type</Label>
            <Select value={type} onValueChange={(v) => setType(v as DiscountType)}>
              <SelectTrigger id="con-type" aria-label="Concession type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="PERCENT">Percent</SelectItem>
                <SelectItem value="FIXED_AMOUNT">Fixed amount</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="con-value">{type === 'PERCENT' ? 'Percent off *' : 'Amount off *'}</Label>
            <Input id="con-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="con-reason">Reason *</Label>
          <Textarea id="con-reason" rows={3} maxLength={MAX_REASON} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {touched && problems.length > 0 && (
          <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-destructive">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        {current && onRemove && <Button type="button" variant="ghost" onClick={onRemove}>Remove concession</Button>}
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" onClick={apply}>Apply to quote</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
