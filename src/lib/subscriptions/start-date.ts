import { addDays, format } from 'date-fns'

/**
 * NEW-408 (API contract A9 N2): the start date of a member's request, chosen while approving its
 * payment. Sent only with `action: "verify"`. The API decides; these only keep the picker honest.
 */
export const SET_START_DATE_PERMISSION = 'subscriptions.set_start_date'
export const MAX_START_DAYS_AHEAD = 30

/** Today in the branch's timezone (the API's "today"); the browser's when the zone is unknown. */
const today = (now: Date, timeZone?: string | null): string => {
  if (timeZone) {
    try {
      // en-CA formats a date as YYYY-MM-DD.
      return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
    } catch {
      /* an unknown zone name */
    }
  }
  return format(now, 'yyyy-MM-dd')
}

export const startDateBounds = (now: Date = new Date(), timeZone?: string | null) => {
  const min = today(now, timeZone)
  const [y, m, d] = min.split('-').map(Number)
  return { min, max: format(addDays(new Date(y, m - 1, d), MAX_START_DAYS_AHEAD), 'yyyy-MM-dd') }
}

/** Null when the value may be sent; an empty value means "the day it is approved". */
export function startDateError(value: string, now: Date = new Date(), timeZone?: string | null): string | null {
  if (!value) return null
  const { min, max } = startDateBounds(now, timeZone)
  return value < min || value > max ? `Choose a date from today to ${MAX_START_DAYS_AHEAD} days ahead.` : null
}

/**
 * Add Member: a start date before the branch's own today is allowed up to 30 days back and needs a reason
 * (gymsera_be: `reason_required`, `start_date_too_old`). "Today" is the branch's, never the browser's or UTC's.
 */
export const DEFAULT_BRANCH_TIMEZONE = 'Asia/Karachi'
export const ENROLL_MAX_DAYS_BACK = 30
export const START_REASON_MIN = 10
export const START_REASON_MAX = 500

export const branchToday = (timeZone?: string | null, now: Date = new Date()): string =>
  startDateBounds(now, timeZone || DEFAULT_BRANCH_TIMEZONE).min

/** YYYY-MM-DD plus whole days, done on the calendar date alone (no clock, no zone). */
export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export const earliestEnrollStart = (timeZone?: string | null, now?: Date) => shiftDate(branchToday(timeZone, now), -ENROLL_MAX_DAYS_BACK)

export const isBackdatedStart = (startDate: string, timeZone?: string | null, now?: Date) =>
  !!startDate && startDate < branchToday(timeZone, now)

export const tooOldStart = (startDate: string, timeZone?: string | null, now?: Date) =>
  !!startDate && startDate < earliestEnrollStart(timeZone, now)

export const startReasonProblem = (reason: string): string | null =>
  reason.trim().length < START_REASON_MIN ? `Give a reason of at least ${START_REASON_MIN} characters.` : null

/**
 * A start date after the branch's today. gymsera_be accepts any future date on a direct enrolment and quote, but
 * refuses more than 30 days ahead when a request is approved (`start_date_out_of_range`), so the picker stops there.
 */
export const latestEnrollStart = (timeZone?: string | null, now?: Date) => shiftDate(branchToday(timeZone, now), MAX_START_DAYS_AHEAD)
export const tooFarStart = (startDate: string, timeZone?: string | null, now?: Date) =>
  !!startDate && startDate > latestEnrollStart(timeZone, now)
