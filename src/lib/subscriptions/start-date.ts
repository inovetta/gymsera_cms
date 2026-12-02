import { addDays, format } from 'date-fns'

/** NEW-408: choosing the start date while approving a member's request. The API decides. */
export const SET_START_DATE_PERMISSION = 'subscriptions.set_start_date'
export const MAX_START_DAYS_AHEAD = 30

export const startDateBounds = (now: Date = new Date()) => ({
  min: format(now, 'yyyy-MM-dd'),
  max: format(addDays(now, MAX_START_DAYS_AHEAD), 'yyyy-MM-dd'),
})

/** Null when the value may be sent; an empty value means "the day it is approved". */
export function startDateError(value: string, now: Date = new Date()): string | null {
  if (!value) return null
  const { min, max } = startDateBounds(now)
  return value < min || value > max ? `Choose a date from today to ${MAX_START_DAYS_AHEAD} days ahead.` : null
}

/** An API without the field ignores it (it only logs unknown fields), so say when the date was not used. */
export const activatedToast = (subscription: { startDate?: string } | undefined, chosen?: string) =>
  chosen && subscription?.startDate && subscription.startDate.slice(0, 10) !== chosen
    ? {
        title: 'Subscription activated',
        description: `The chosen start date was not used. It starts on ${subscription.startDate.slice(0, 10)}.`,
        variant: 'destructive' as const,
      }
    : { title: 'Subscription activated' }
