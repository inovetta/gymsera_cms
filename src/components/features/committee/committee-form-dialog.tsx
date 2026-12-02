'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { Committee, CommitteeFrequency, CommitteeInput, CommitteeUpdate } from '@/lib/api/committees'
import { WEEKDAYS, todayIn, weekdayOf } from '@/lib/committee/view'
import { parseAmountInput, toApiAmount, toMinor } from '@/lib/money'

const SELECT = 'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm'

interface Values {
  name: string
  amount: string
  participants: string
  frequency: CommitteeFrequency
  startDate: string
  dueDay: string
  payoutTurn: string
  expected: string
  notes: string
  status: 'ACTIVE' | 'COMPLETED'
}

const text = (value: number | string | null | undefined) => {
  const minor = toMinor(value)
  return minor === null ? '' : String(toApiAmount(minor))
}

const wholeNumber = (value: string) => (/^\d+$/.test(value.trim()) ? Number(value) : null)

/** Amount x participants, the default expected payout. */
const defaultExpected = (amount: string, participants: string): string => {
  const minor = parseAmountInput(amount)
  const count = wholeNumber(participants)
  return minor === null || count === null ? '' : String(toApiAmount(minor * count))
}

const defaultDueDay = (frequency: CommitteeFrequency, startDate: string) =>
  !startDate ? '' : String(frequency === 'WEEKLY' ? weekdayOf(startDate) : Number(startDate.slice(8, 10)))

const valuesOf = (committee?: Committee | null): Values =>
  committee
    ? {
        name: committee.name,
        amount: text(committee.amountPerRound),
        participants: String(committee.participants),
        frequency: committee.frequency,
        startDate: committee.startDate.slice(0, 10),
        dueDay: String(committee.dueDay),
        payoutTurn: String(committee.payoutTurn),
        expected: text(committee.expectedPayoutAmount),
        notes: committee.notes ?? '',
        status: committee.status === 'COMPLETED' ? 'COMPLETED' : 'ACTIVE',
      }
    : {
        name: '',
        amount: '',
        participants: '',
        frequency: 'MONTHLY',
        startDate: todayIn(),
        dueDay: defaultDueDay('MONTHLY', todayIn()),
        payoutTurn: '',
        expected: '',
        notes: '',
        status: 'ACTIVE',
      }

type Errors = Partial<Record<keyof Values, string>>

function validate(v: Values): Errors {
  const errors: Errors = {}
  const amount = parseAmountInput(v.amount)
  const expected = parseAmountInput(v.expected)
  const participants = wholeNumber(v.participants)
  const turn = wholeNumber(v.payoutTurn)
  const dueDay = wholeNumber(v.dueDay)
  const maxDueDay = v.frequency === 'WEEKLY' ? 7 : 31
  if (!v.name.trim()) errors.name = 'Enter a name'
  if (amount === null || amount <= 0) errors.amount = 'Enter an amount above zero (at most two decimals)'
  if (participants === null || participants < 2) errors.participants = 'Enter 2 or more'
  if (!v.startDate) errors.startDate = 'Choose a start date'
  if (dueDay === null || dueDay < 1 || dueDay > maxDueDay) errors.dueDay = `Enter a day from 1 to ${maxDueDay}`
  if (turn === null || turn < 1 || (participants !== null && turn > participants)) {
    errors.payoutTurn = participants && participants >= 2 ? `Enter a round from 1 to ${participants}` : 'Enter your round number'
  }
  if (expected === null || expected <= 0) errors.expected = 'Enter an amount above zero (at most two decimals)'
  return errors
}

const toInput = (v: Values): CommitteeInput => ({
  name: v.name.trim(),
  amountPerRound: toApiAmount(parseAmountInput(v.amount) as number),
  participants: Number(v.participants),
  frequency: v.frequency,
  startDate: v.startDate,
  dueDay: Number(v.dueDay),
  payoutTurn: Number(v.payoutTurn),
  expectedPayoutAmount: toApiAmount(parseAmountInput(v.expected) as number),
  notes: v.notes.trim(),
})

/** On edit only what the person changed is sent, so an unchanged schedule is never regenerated. */
const changesOnly = (before: Values, after: Values): CommitteeUpdate => {
  const was = toInput(before)
  const now = toInput(after)
  const changed: Record<string, unknown> = {}
  for (const key of Object.keys(now) as (keyof CommitteeInput)[]) {
    if (was[key] !== now[key]) changed[key] = now[key]
  }
  if (before.status !== after.status) changed.status = after.status
  return changed as CommitteeUpdate
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Set to edit; empty to create. */
  committee?: Committee | null
  saving: boolean
  /** The server's refusal, shown in the dialog. */
  error?: string | null
  onCreate?: (body: CommitteeInput) => void
  onUpdate?: (body: CommitteeUpdate) => void
}

export function CommitteeFormDialog({ open, onOpenChange, committee, saving, error, onCreate, onUpdate }: Props) {
  const [values, setValues] = useState<Values>(() => valuesOf(committee))
  const [errors, setErrors] = useState<Errors>({})
  // The two defaults follow the fields they come from until the person types their own.
  const [ownExpected, setOwnExpected] = useState(false)
  const [ownDueDay, setOwnDueDay] = useState(false)

  useEffect(() => {
    if (!open) return
    const start = valuesOf(committee)
    setValues(start)
    setErrors({})
    setOwnExpected(!!committee && start.expected !== defaultExpected(start.amount, start.participants))
    setOwnDueDay(!!committee)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const set = (patch: Partial<Values>) =>
    setValues((current) => {
      const next = { ...current, ...patch }
      if (!ownExpected && patch.expected === undefined && ('amount' in patch || 'participants' in patch)) {
        next.expected = defaultExpected(next.amount, next.participants)
      }
      // A weekday number and a day of the month are not the same thing, so a change of
      // frequency always starts the due day again.
      if ('frequency' in patch || (!ownDueDay && 'startDate' in patch)) {
        next.dueDay = defaultDueDay(next.frequency, next.startDate)
      }
      return next
    })

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const found = validate(values)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    if (!committee) {
      onCreate?.(toInput(values))
      return
    }
    const changes = changesOnly(valuesOf(committee), values)
    if (Object.keys(changes).length === 0) onOpenChange(false)
    else onUpdate?.(changes)
  }

  const field = (key: keyof Values, label: string, control: React.ReactNode, hint?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`committee-${key}`}>{label}</Label>
      {control}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {errors[key] && <p role="alert" className="text-xs text-destructive">{errors[key]}</p>}
    </div>
  )

  const input = (key: 'name' | 'amount' | 'participants' | 'startDate' | 'payoutTurn', props: React.ComponentProps<typeof Input>) => (
    <Input id={`committee-${key}`} value={values[key]} onChange={(e) => set({ [key]: e.target.value })} {...props} />
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{committee ? 'Edit committee' : 'Add committee'}</DialogTitle>
          <DialogDescription>Only your own money. It is not part of your gym&apos;s accounts.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {field('name', 'Name', input('name', { placeholder: 'For example, Market committee' }))}
          <div className="grid gap-4 sm:grid-cols-2">
            {field('amount', 'I pay each round (Rs)', input('amount', { inputMode: 'decimal' }))}
            {field('participants', 'Participants (including me)', input('participants', { inputMode: 'numeric' }), 'One round for each participant.')}
            {field(
              'frequency',
              'How often',
              <select id="committee-frequency" className={SELECT} value={values.frequency} onChange={(e) => set({ frequency: e.target.value as CommitteeFrequency })}>
                <option value="MONTHLY">Monthly</option>
                <option value="WEEKLY">Weekly</option>
              </select>
            )}
            {field('startDate', 'Start date', input('startDate', { type: 'date' }))}
            {field(
              'dueDay',
              values.frequency === 'WEEKLY' ? 'Due every' : 'Due day of the month',
              values.frequency === 'WEEKLY' ? (
                <select id="committee-dueDay" className={SELECT} value={values.dueDay} onChange={(e) => { setOwnDueDay(true); set({ dueDay: e.target.value }) }}>
                  {WEEKDAYS.map((day, i) => <option key={day} value={String(i + 1)}>{day}</option>)}
                </select>
              ) : (
                <Input id="committee-dueDay" inputMode="numeric" value={values.dueDay} onChange={(e) => { setOwnDueDay(true); set({ dueDay: e.target.value }) }} />
              )
            )}
            {field('payoutTurn', 'My payout round', input('payoutTurn', { inputMode: 'numeric' }), 'The round in which the committee pays you.')}
          </div>
          {field(
            'expected',
            'Expected payout (Rs)',
            <Input id="committee-expected" inputMode="decimal" value={values.expected} onChange={(e) => { setOwnExpected(true); set({ expected: e.target.value }) }} />,
            'Filled in as your amount × participants. Change it if you expect a different sum.'
          )}
          {field('notes', 'Notes (optional)', <Textarea id="committee-notes" rows={3} value={values.notes} onChange={(e) => set({ notes: e.target.value })} />)}
          {committee &&
            field(
              'status',
              'Status',
              <select id="committee-status" className={SELECT} value={values.status} onChange={(e) => set({ status: e.target.value as Values['status'] })}>
                <option value="ACTIVE">Active</option>
                <option value="COMPLETED">Completed</option>
              </select>
            )}
          {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" loading={saving}>{committee ? 'Save changes' : 'Add committee'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
