'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { parseAmountInput, toApiAmount } from '@/lib/money'

interface Props {
  title: string
  description: string
  amountLabel: string
  dateLabel: string
  confirmLabel: string
  initialAmount: string
  initialDate: string
  /** Today for the committee: money is recorded after it moved, never ahead. */
  maxDate: string
  withNote?: boolean
  saving: boolean
  error?: string | null
  onClose: () => void
  onSave: (value: { amount: number; date: string; note: string }) => void
}

/** Amount and date (and a note) for a round payment or for the payout. Mounted only while open. */
export function MoneyDialog(props: Props) {
  const [amount, setAmount] = useState(props.initialAmount)
  const [date, setDate] = useState(props.initialDate)
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<{ amount?: string; date?: string }>({})

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const minor = parseAmountInput(amount)
    const found: typeof errors = {}
    if (minor === null || minor <= 0) found.amount = 'Enter an amount above zero (at most two decimals)'
    if (!date) found.date = 'Choose a date'
    else if (date > props.maxDate) found.date = 'The date cannot be in the future'
    setErrors(found)
    if (Object.keys(found).length > 0) return
    props.onSave({ amount: toApiAmount(minor as number), date, note: note.trim() })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>{props.description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1">
            <Label htmlFor="committee-money-amount">{props.amountLabel}</Label>
            <Input id="committee-money-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            {errors.amount && <p role="alert" className="text-xs text-destructive">{errors.amount}</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor="committee-money-date">{props.dateLabel}</Label>
            <Input id="committee-money-date" type="date" max={props.maxDate} value={date} onChange={(e) => setDate(e.target.value)} />
            {errors.date && <p role="alert" className="text-xs text-destructive">{errors.date}</p>}
          </div>
          {props.withNote && (
            <div className="space-y-1">
              <Label htmlFor="committee-money-note">Note (optional)</Label>
              <Textarea id="committee-money-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          )}
          {props.error && <p role="alert" className="text-sm font-medium text-destructive">{props.error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onClose} disabled={props.saving}>Cancel</Button>
            <Button type="submit" loading={props.saving}>{props.confirmLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
