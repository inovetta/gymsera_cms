import { serverCode } from '@/lib/api/request-errors'
import { knownPricingError } from '@/lib/pricing/errors'
import { waiverErrorMessage } from '@/lib/waiver/copy'

/**
 * NEW-425 (API contract A13): the server says, for the person asking, which actions a membership
 * offers. The CMS shows a button only when its action is `allowed`; the API still decides on submit.
 * A server without `allowedActions` gets the screens as they were before (see `readAllowedActions`).
 */
export interface AllowedAction {
  allowed: boolean
  /** Why not: `permission_denied`, `invalid_state`, … (older actions say `reason`, the waiver actions say `reasonCode`). */
  reason?: string
  reasonCode?: string | null
}

export interface StartDateAction extends AllowedAction {
  /** YYYY-MM-DD in the branch's timezone: the earliest start the server takes. */
  minStartDate?: string
  /** YYYY-MM-DD in the branch's timezone: the branch's today. */
  maxStartDate?: string
}

export interface AllowedActions {
  recordCollection?: AllowedAction
  collectAndVerify?: AllowedAction
  verify?: AllowedAction
  reject?: AllowedAction
  activateWithoutPayment?: AllowedAction
  cancel?: AllowedAction
  waiveJoiningFee?: AllowedAction
  /** The collector who may not waive may ask for a waiver (`payments.record`, no `payments.waive_joining_fee`). */
  requestJoiningFeeWaiver?: AllowedAction
  /** NEW-429: may review freeze requests, freeze directly and end a freeze early (`subscriptions.freeze.request.review`). */
  freezeReview?: AllowedAction
  setStartDate?: StartDateAction
  /** NEW-432: the server's price quotes for a renewal, a plan change and an upgrade (read-only). */
  renew?: AllowedAction
  changePlan?: AllowedAction
  upgrade?: AllowedAction
}

/** POST /subscriptions/staff/:id/collection-preview. Every amount is the server's, in major units. */
export interface CollectionPreview {
  planAmount: number
  joiningFee: number
  securityFee: number
  waivedAmount: number
  total: number
  startDate: string | null
  endDate: string | null
  currency: string
  /** NEW-432: set for an option-priced pending payment: the frozen total and its lines. Use these, not the old rows. */
  quotedTotal?: number | string
  quotedLines?: import('@/lib/pricing/types').PriceLine[]
  /** On a waiver: the server says the joining fee was waived. */
  joiningFeeWaived?: boolean
  /** An approved joining-fee waiver request applied to this collection: who asked, who approved, why. */
  waiverRequest?: import('@/lib/api/waiver-requests').WaiverProvenance | null
  /** Read again on every preview, so the ask follows a decision without reloading the membership. */
  allowedActions?: Pick<AllowedActions, 'waiveJoiningFee' | 'requestJoiningFeeWaiver'>
}

export interface CollectionPreviewPayload {
  waiveJoiningFee?: boolean
  startDate?: string
  reason?: string
}

/** The same words as the app (gyms_era). */
export const ACTION_LABELS = {
  recordCollection: 'Record collection',
  collectAndVerify: 'Collect and verify',
  activateWithoutPayment: 'Activate without payment',
  cancel: 'Cancel subscription',
  waiveJoiningFee: 'Waive joining fee',
} as const

/** The server's minimum for `reason` (validators: 10 to 500 characters). */
export const MIN_REASON_LENGTH = 10
export const MAX_REASON_LENGTH = 500

/** The detail's `allowedActions`, or null on a server that does not send it (keep the old screens). */
export function readAllowedActions(detail: unknown): AllowedActions | null {
  const actions = (detail as { allowedActions?: unknown } | null | undefined)?.allowedActions
  return actions && typeof actions === 'object' ? (actions as AllowedActions) : null
}

/** Why an action is refused, whichever key the server used. */
export const refusalCode = (action: AllowedAction | null | undefined): string | null => action?.reasonCode ?? action?.reason ?? null

export const isAllowed = (actions: AllowedActions | null | undefined, key: keyof AllowedActions) =>
  actions?.[key]?.allowed === true

/** The day range the start-date picker offers, or null when the server did not allow a choice. */
export function startDateRange(actions: AllowedActions | null | undefined): { min: string; max: string } | null {
  const action = actions?.setStartDate
  if (!action?.allowed || !action.minStartDate || !action.maxStartDate) return null
  return { min: action.minStartDate, max: action.maxStartDate }
}

/** A chosen start before the branch's today. */
export const isPastStart = (startDate: string, range: { max: string } | null) =>
  !!startDate && !!range && startDate < range.max

/** A reason is asked for when the joining fee is waived or the start is in the past. */
export const needsReason = (choice: { waive: boolean; startDate: string }, range: { max: string } | null) =>
  choice.waive || isPastStart(choice.startDate, range)

export const reasonError = (reason: string): string | null =>
  reason.trim().length < MIN_REASON_LENGTH ? `Give a reason of at least ${MIN_REASON_LENGTH} characters.` : null

export function rangeError(startDate: string, range: { min: string; max: string } | null): string | null {
  if (!startDate || !range) return null
  return startDate < range.min || startDate > range.max ? `Choose a date from ${range.min} to ${range.max}.` : null
}

/** Why the switch is missing on an online or gateway payment (`allowedActions.waiveJoiningFee.reason`). */
export const WAIVE_ONLINE_NOTE = 'The joining fee cannot be waived on an online payment. The member pays the quoted amount through the payment provider.'
export const waiveBlockedOnline = (actions: AllowedActions | null | undefined) =>
  actions?.waiveJoiningFee?.allowed === false && refusalCode(actions.waiveJoiningFee) === 'joining_fee_waiver_not_allowed_online'

/** The server's refusals of a collection, a start date, a waiver or a reason, worded for the screen. */
export const START_DATE_ERROR_COPY: Record<string, string> = {
  start_date_too_old: 'That start date is too far back. Choose a date within the allowed range.',
  start_date_overlaps_previous_period: 'That start date overlaps the member’s previous membership period. Choose a later date.',
  start_date_out_of_range: 'That start date is too far ahead. Choose a date within the next 30 days.',
  period_already_ended: 'With that start date the membership would already have ended. Choose a later date.',
  permission_denied: 'You do not have permission to do this at this branch. Ask a manager or the owner to do it, or to give you access.',
  reason_required: `A reason of at least ${MIN_REASON_LENGTH} characters is required.`,
  payment_already_collected: 'This payment has already been collected. Verify or reject it instead.',
  subscription_not_collectable: 'This membership can no longer be collected.',
  // Waiving the joining fee on a payment that already has an invoice.
  joining_fee_waiver_reason_required: `Say why the joining fee is waived: a reason of ${MIN_REASON_LENGTH} to ${MAX_REASON_LENGTH} characters is required.`,
  joining_fee_not_owed: 'There is no joining fee to waive on this payment. The membership price and the deposit cannot be waived.',
  family_quote_required: 'A family membership’s joining fee is waived when the family is priced, not here.',
  joining_fee_invoice_unavailable: 'The joining fee could not be waived because this payment has no open invoice to change. Nothing was changed.',
  joining_fee_waiver_not_allowed_online: WAIVE_ONLINE_NOTE,
  joining_fee_waiver_unavailable: 'The joining fee cannot be waived on this payment. Nothing was changed.',
  joining_fee_waiver_audit_failed: 'The waiver could not be recorded just now, so nothing was changed. Please try again in a moment.',
}

/** Add Member: only the start-date refusals, so the gender and pricing wording of the same screen is left alone. */
export function enrollStartDateError(error: unknown): string | null {
  const code = serverCode(error)
  return code && ['reason_required', 'start_date_too_old', 'start_date_out_of_range', 'period_already_ended'].includes(code) ? START_DATE_ERROR_COPY[code] : null
}

/** The plain message for one of the codes above, else null (the caller falls back to the server's text). */
export function actionErrorMessage(error: unknown): string | null {
  const code = serverCode(error)
  // `validation_failed` is generic: it is worded only when the server names the waiver flag; any other
  // validation refusal keeps the server's own text. The code is read from the body for any status (a 500 too).
  if (code === 'validation_failed') {
    const text = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message
    return typeof text === 'string' && text.includes('waiveJoiningFee')
      ? 'The waiver request was not valid, so nothing was changed. Switch the waiver off and on again, or refresh and try again.'
      : null
  }
  return (code ? START_DATE_ERROR_COPY[code] : null) ?? waiverErrorMessage(error) ?? knownPricingError(error)
}
