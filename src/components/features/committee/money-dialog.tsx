'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { CommitteeError } from '@/lib/committee/errors'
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
  initialNote?: string
  /** The server's name for the date, to show its error under the input. */
  dateField: 'paidDate' | 'receivedDate'
  saving: boolean
  error?: CommitteeError | null
  onClose: () => void
  /** `amount` is the decimal string the API takes. */
  onSave: (value: { amount: string; date: string; note: string }) => void
}

/** Amount, date and note for a round payment or for the payout. Mounted only while open. */
export function MoneyDialog(props: Props) {
  const [amount, setAmount] = useState(props.initialAmount)
  const [date, setDate] = useState(props.initialDate)
  const [note, setNote] = useState(props.initialNote ?? '')
  const [errors, setErrors] = useState<{ amount?: string; date?: string }>({})

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const minor = parseAmountInput(amount)
    const found: typeof errors = {}
    if (minor === null || minor <= 0) found.amount = 'Enter an amount above zero (at most two decimals)'
    if (!date) found.date = 'Choose a date'
    // A date already saved (from another device) may be kept; a new one cannot be ahead.
    else if (date > props.maxDate && date !== props.initialDate) found.date = 'The date cannot be in the future'
    setErrors(found)
    if (Object.keys(found).length > 0) return
    props.onSave({ amount: toApiAmount(minor as number).toFixed(2), date, note: note.trim() })
  }

  const amountError = errors.amount || props.error?.fields.amount
  const dateError = errors.date || props.error?.fields[props.dateField]
  const noteError = props.error?.fields.note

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
            {amountError && <p role="alert" className="text-xs text-destructive">{amountError}</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor="committee-money-date">{props.dateLabel}</Label>
            <Input id="committee-money-date" type="date" max={props.maxDate} value={date} onChange={(e) => setDate(e.target.value)} />
            {dateError && <p role="alert" className="text-xs text-destructive">{dateError}</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor="committee-money-note">Note (optional)</Label>
            <Textarea id="committee-money-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            {noteError && <p role="alert" className="text-xs text-destructive">{noteError}</p>}
          </div>
          {props.error && <p role="alert" className="text-sm font-medium text-destructive">{props.error.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onClose} disabled={props.saving}>Cancel</Button>
            <Button type="submit" loading={props.saving}>{props.confirmLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
