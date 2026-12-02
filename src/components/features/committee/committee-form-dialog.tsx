'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { CommitteeDetail, CommitteeFrequency, CommitteeInput, CommitteeUpdate } from '@/lib/api/committees'
import type { CommitteeError } from '@/lib/committee/errors'
import { WEEKDAYS, currencyLabel, todayIn, weekdayOf } from '@/lib/committee/view'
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
  status: 'active' | 'completed'
}

const MAX_AMOUNT_MINOR = 99_999_999_999
const MAX_PARTICIPANTS = 200

/** The form's fields by the server's names, to put its field errors under the right input. */
const SERVER_FIELD: Partial<Record<keyof Values, string>> = { amount: 'roundAmount', expected: 'expectedPayoutAmount' }
export const COMMITTEE_FORM_FIELDS = [
  'name', 'roundAmount', 'participants', 'frequency', 'startDate', 'dueDay', 'payoutTurn', 'expectedPayoutAmount', 'notes', 'status',
]

/** The wire format: a decimal string with two places. */
const decimal = (typed: string) => toApiAmount(parseAmountInput(typed) as number).toFixed(2)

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
  !startDate ? '' : String(frequency === 'weekly' ? weekdayOf(startDate) : Number(startDate.slice(8, 10)))

const valuesOf = (committee?: CommitteeDetail | null): Values =>
  committee
    ? {
        name: committee.name,
        amount: text(committee.roundAmount),
        participants: String(committee.participants),
        frequency: committee.frequency,
        startDate: committee.startDate.slice(0, 10),
        dueDay: String(committee.dueDay),
        payoutTurn: String(committee.payoutTurn),
        expected: text(committee.expectedPayoutAmount),
        notes: committee.notes ?? '',
        status: committee.status === 'completed' ? 'completed' : 'active',
      }
    : {
        name: '',
        amount: '',
        participants: '',
        frequency: 'monthly',
        startDate: todayIn(),
        dueDay: defaultDueDay('monthly', todayIn()),
        payoutTurn: '',
        expected: '',
        notes: '',
        status: 'active',
      }

type Errors = Partial<Record<keyof Values, string>>

/** `before` is what is saved (edit); the stricter CMS rule applies only to what the person changes. */
function validate(v: Values, before: Values | null): Errors {
  const errors: Errors = {}
  const amount = parseAmountInput(v.amount)
  const expected = parseAmountInput(v.expected)
  const participants = wholeNumber(v.participants)
  const turn = wholeNumber(v.payoutTurn)
  const dueDay = wholeNumber(v.dueDay)
  const maxDueDay = v.frequency === 'weekly' ? 7 : 31
  const badAmount = (minor: number | null) => minor === null || minor <= 0 || minor > MAX_AMOUNT_MINOR
  const minParticipants = before && before.participants === v.participants ? 1 : 2
  if (!v.name.trim()) errors.name = 'Enter a name'
  else if (v.name.trim().length > 150) errors.name = 'Use 150 characters or fewer'
  if (badAmount(amount)) errors.amount = 'Enter an amount above zero (at most two decimals)'
  if (participants === null || participants < minParticipants || participants > MAX_PARTICIPANTS) {
    errors.participants = `Enter a number from 2 to ${MAX_PARTICIPANTS}`
  }
  if (!v.startDate) errors.startDate = 'Choose a start date'
  // On a new committee an empty due day is allowed: the server takes it from the start date.
  const noDueDay = !before && v.dueDay.trim() === ''
  if (!noDueDay && (dueDay === null || dueDay < 1 || dueDay > maxDueDay)) errors.dueDay = `Enter a day from 1 to ${maxDueDay}`
  if (turn === null || turn < 1 || (participants !== null && turn > participants)) {
    errors.payoutTurn = participants && participants >= 1 ? `Enter a round from 1 to ${participants}` : 'Enter your round number'
  }
  if (badAmount(expected)) errors.expected = 'Enter an amount above zero (at most two decimals)'
  if (v.notes.trim().length > 2000) errors.notes = 'Use 2000 characters or fewer'
  return errors
}

const toInput = (v: Values): CommitteeInput => ({
  name: v.name.trim(),
  roundAmount: decimal(v.amount),
  participants: Number(v.participants),
  frequency: v.frequency,
  startDate: v.startDate,
  ...(v.dueDay.trim() ? { dueDay: Number(v.dueDay) } : {}),
  payoutTurn: Number(v.payoutTurn),
  expectedPayoutAmount: decimal(v.expected),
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
  // With a new frequency and no due day the server would take it from the start date, not from this form.
  if (changed.frequency) changed.dueDay = now.dueDay
  if (before.status !== after.status) changed.status = after.status
  return changed as CommitteeUpdate
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Set to edit; empty to create. */
  committee?: CommitteeDetail | null
  saving: boolean
  /** The server's refusal, shown in the dialog. */
  error?: CommitteeError | null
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
    const found = validate(values, committee ? valuesOf(committee) : null)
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

  // The server refuses a change of the schedule once any payment exists (committee_schedule_locked).
  const locked = !!committee?.rounds.some((round) => round.payments.length > 0)
  const unit = currencyLabel(committee?.currency)
  const serverError = (key: keyof Values) => error?.fields[SERVER_FIELD[key] ?? key]

  const field = (key: keyof Values, label: string, control: React.ReactNode, hint?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`committee-${key}`}>{label}</Label>
      {control}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {(errors[key] || serverError(key)) && (
        <p role="alert" className="text-xs text-destructive">{errors[key] || serverError(key)}</p>
      )}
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
          {locked && (
            <p className="rounded-md border p-3 text-sm text-muted-foreground" data-testid="schedule-locked">
              A payment is recorded, so these cannot be changed: amount each round, participants, how often, start date and due day.
              Remove every payment first if one of them is wrong.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {field('amount', `I pay each round (${unit})`, input('amount', { inputMode: 'decimal', disabled: locked }))}
            {field('participants', 'Participants (including me)', input('participants', { inputMode: 'numeric', disabled: locked }), 'One round for each participant.')}
            {field(
              'frequency',
              'How often',
              <select id="committee-frequency" disabled={locked} className={SELECT} value={values.frequency} onChange={(e) => set({ frequency: e.target.value as CommitteeFrequency })}>
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
              </select>
            )}
            {field('startDate', 'Start date', input('startDate', { type: 'date', disabled: locked }), 'Round 1 is the first due day on or after this date.')}
            {field(
              'dueDay',
              values.frequency === 'weekly' ? 'Due every' : 'Due day of the month',
              values.frequency === 'weekly' ? (
                <select id="committee-dueDay" disabled={locked} className={SELECT} value={values.dueDay} onChange={(e) => { setOwnDueDay(true); set({ dueDay: e.target.value }) }}>
                  {WEEKDAYS.map((day, i) => <option key={day} value={String(i + 1)}>{day}</option>)}
                </select>
              ) : (
                <Input id="committee-dueDay" disabled={locked} inputMode="numeric" value={values.dueDay} onChange={(e) => { setOwnDueDay(true); set({ dueDay: e.target.value }) }} />
              ),
              values.frequency === 'monthly' ? 'In a shorter month, the last day is used.' : undefined
            )}
            {field('payoutTurn', 'My payout round', input('payoutTurn', { inputMode: 'numeric' }), 'The round in which the committee pays you.')}
          </div>
          {field(
            'expected',
            `Expected payout (${unit})`,
            <Input id="committee-expected" inputMode="decimal" value={values.expected} onChange={(e) => { setOwnExpected(true); set({ expected: e.target.value }) }} />,
            'Filled in as your amount × participants. Change it if you expect a different sum.'
          )}
          {field('notes', 'Notes (optional)', <Textarea id="committee-notes" rows={3} value={values.notes} onChange={(e) => set({ notes: e.target.value })} />)}
          {committee &&
            field(
              'status',
              'Status',
              <select id="committee-status" className={SELECT} value={values.status} onChange={(e) => set({ status: e.target.value as Values['status'] })}>
                <option value="active">Active</option>
                <option value="completed">Completed</option>
              </select>
            )}
          {error && <p role="alert" className="text-sm font-medium text-destructive">{error.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" loading={saving}>{committee ? 'Save changes' : 'Add committee'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
