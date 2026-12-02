import { format } from 'date-fns'
import type { Committee, CommitteeFrequency, CommitteeRound } from '@/lib/api/committees'
import { formatMinor, formatMoney, toMinor } from '@/lib/money'
import { startDateBounds } from '@/lib/subscriptions/start-date'

/** A round that is not yet late but falls due within this many days is "Due soon". */
export const DUE_SOON_DAYS = 3

export type RoundState = 'PAID' | 'OVERDUE' | 'PARTLY_PAID' | 'DUE_SOON' | 'UPCOMING'

export const ROUND_STATE: Record<RoundState, { label: string; variant: 'success' | 'destructive' | 'warning' | 'secondary' | 'outline' }> = {
  PAID: { label: 'Paid', variant: 'success' },
  OVERDUE: { label: 'Overdue', variant: 'destructive' },
  PARTLY_PAID: { label: 'Partly paid', variant: 'warning' },
  DUE_SOON: { label: 'Due soon', variant: 'warning' },
  UPCOMING: { label: 'Not due yet', variant: 'secondary' },
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/** Today as YYYY-MM-DD in the committee's timezone; the browser's when none is known. */
export const todayIn = (timeZone?: string | null, now: Date = new Date()) => startDateBounds(now, timeZone).min

const asLocalDate = (day: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day)
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null
}

/** A calendar day from the API. Never parsed as UTC, so it cannot slip a day. */
export const formatDay = (day: string | null | undefined): string => {
  const date = day ? asLocalDate(day) : null
  return date ? format(date, 'd MMM yyyy') : '—'
}

/** The day of the week of a YYYY-MM-DD value, 1 = Monday. */
export const weekdayOf = (day: string): number => {
  const date = asLocalDate(day)
  return date ? ((date.getDay() + 6) % 7) + 1 : 1
}

/** What is still owed on a round, in minor units (never below zero). */
export const roundRemainingMinor = (round: CommitteeRound): number =>
  Math.max(0, (toMinor(round.amountDue) ?? 0) - (toMinor(round.amountPaid) ?? 0))

export function roundState(round: CommitteeRound, today: string): RoundState {
  if (roundRemainingMinor(round) === 0) return 'PAID'
  const due = round.dueDate.slice(0, 10)
  if (due < today) return 'OVERDUE'
  if ((toMinor(round.amountPaid) ?? 0) > 0) return 'PARTLY_PAID'
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000)
  return days <= DUE_SOON_DAYS ? 'DUE_SOON' : 'UPCOMING'
}

export const money = (committee: Pick<Committee, 'currency'>, value: number | string | null | undefined) =>
  formatMoney(value, committee.currency || 'PKR')

/** Net position in words, so a minus sign is never the only clue. */
export const netText = (committee: Committee): string => {
  const net = toMinor(committee.summary.netPosition) ?? 0
  const amount = formatMinor(Math.abs(net), committee.currency || 'PKR')
  if (net === 0) return `${amount} (even)`
  return net > 0 ? `${amount} more received than paid` : `${amount} more paid than received`
}

export const nextDueText = (committee: Committee): string => {
  const { nextDueDate, nextDueAmount } = committee.summary
  return nextDueDate ? `${money(committee, nextDueAmount)} on ${formatDay(nextDueDate)}` : 'Nothing left to pay'
}

export const progressPercent = (committee: Committee): number => {
  const { paidRounds, totalRounds } = committee.summary
  return totalRounds > 0 ? Math.round((paidRounds / totalRounds) * 100) : 0
}

export const frequencyLabel = (frequency: CommitteeFrequency) => (frequency === 'WEEKLY' ? 'Weekly' : 'Monthly')
