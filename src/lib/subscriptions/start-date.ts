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
