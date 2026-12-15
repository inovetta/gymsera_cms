import { httpStatus, serverCode, serverMessage } from '@/lib/api/request-errors'

/**
 * NEW-429 (gymsera_be docs/changes/NEW-429.md): a member asks for a freeze; staff with
 * `subscriptions.freeze.request.review` decide. Staff can also freeze directly. The API owns every
 * rule (allowance, dates, who may); these helpers only word what it returns.
 */
export type FreezeStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'ENDED_EARLY' | 'COMPLETED' | 'CANCELLED'
export type FreezeSource = 'MEMBER' | 'STAFF' | 'LEGACY'

export interface FreezeRequest {
  id: string
  subscriptionId: string
  branchId: string
  memberId?: string
  /** Agent A adds the member's name and code to queue rows; both shapes are read until the contract says which. */
  memberName?: string | null
  memberCode?: string | null
  member?: { fullName?: string | null; memberCode?: string | null; code?: string | null } | null
  planName?: string | null
  allowanceDays?: number | null
  usedDays?: number | null
  source?: FreezeSource
  requestedAt?: string | null
  startDate: string
  requestedDays: number
  approvedDays?: number | null
  actualDays?: number | null
  reason?: string | null
  status: FreezeStatus
  reviewedAt?: string | null
  reviewNote?: string | null
}

export const FREEZE_STATUS_LABEL: Record<FreezeStatus, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
  ENDED_EARLY: 'Ended early',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
}

export const freezeMemberName = (r: FreezeRequest): string => r.memberName ?? r.member?.fullName ?? 'Member'
export const freezeMemberCode = (r: FreezeRequest): string | null => r.memberCode ?? r.member?.memberCode ?? r.member?.code ?? null

/** Days still free to approve: the plan's allowance minus what is already used. Null when the server did not say. */
export function remainingAllowance(r: Pick<FreezeRequest, 'allowanceDays' | 'usedDays'>): number | null {
  if (typeof r.allowanceDays !== 'number') return null
  return Math.max(0, r.allowanceDays - (r.usedDays ?? 0))
}

/** null = send the request as asked (leave `approvedDays` out); otherwise the number or the reason it cannot be sent. */
export function approvedDaysInput(value: string, remaining: number | null): { days?: number; error?: string } {
  const text = value.trim()
  if (!text) return {}
  if (!/^\d+$/.test(text) || Number(text) < 1) return { error: 'Enter a whole number of days, 1 or more.' }
  const days = Number(text)
  if (remaining !== null && days > remaining) return { error: `Only ${remaining} day${remaining === 1 ? '' : 's'} of the allowance are left.` }
  return { days }
}

export const REJECT_REASON_REQUIRED = 'A reason is required when declining a freeze request.'

/** The server's codes worded for the screen. Used only when the server sent no sentence of its own. */
export const FREEZE_ERROR_COPY: Record<string, string> = {
  freeze_not_allowed: 'This plan does not allow freezing.',
  freeze_allowance_exceeded: 'These days are more than the freeze allowance that is left.',
  freeze_start_out_of_range: 'A freeze must start today or later, and before the membership expires.',
  freeze_notice_window_exceeded: 'A freeze can be set no more than 30 days ahead.',
  invalid_freeze_dates: 'The freeze end date must be after its start date.',
  freeze_request_exists: 'There is already a pending or approved freeze for this membership.',
  freeze_membership_not_active: 'Only an active membership can be frozen.',
  freeze_review_reason_required: REJECT_REASON_REQUIRED,
  invalid_decision: 'Choose approve or reject.',
  freeze_not_active: 'Only an approved freeze that is under way can be ended early.',
  freeze_request_decided: 'This request was already decided by someone else.',
  permission_denied: 'You do not have permission to manage membership freezes.',
}

export const FREEZE_GONE_COPY = 'This freeze request is no longer available.'

/** True when the request cannot be seen any more (decided elsewhere, or outside the person's scope). */
export const isFreezeGone = (error: unknown): boolean => httpStatus(error) === 404 || serverCode(error) === 'not_found'

/** The words for a failed freeze call: the server's own sentence first, then the code's copy. */
export function freezeErrorMessage(error: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (isFreezeGone(error)) return FREEZE_GONE_COPY
  const code = serverCode(error)
  return serverMessage(error) ?? (code ? FREEZE_ERROR_COPY[code] : undefined) ?? fallback
}

/** The last frozen day (YYYY-MM-DD) of a freeze of `days` days from `startDate`; null if unreadable. */
export function freezeEndDate(startDate: string, days: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate)
  if (!m || !Number.isInteger(days) || days < 1) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  d.setUTCDate(d.getUTCDate() + days - 1)
  return d.toISOString().slice(0, 10)
}

/** The freeze history a staff detail carries, if it carries one (the contract lists none yet). */
export function readFreezeHistory(detail: unknown): FreezeRequest[] {
  const d = detail as { freezes?: unknown; freezeHistory?: unknown; subscription?: { freezes?: unknown } } | null | undefined
  const list = d?.freezes ?? d?.freezeHistory ?? d?.subscription?.freezes
  return Array.isArray(list) ? (list as FreezeRequest[]) : []
}

/** The staff detail's allowance block (same shape as the member's `freeze`), if the server sends it. */
export interface FreezeAllowance { allowed?: boolean; allowanceDays?: number; usedDays?: number; remainingDays?: number }
export function readFreezeAllowance(detail: unknown): FreezeAllowance | null {
  const d = detail as { freeze?: FreezeAllowance; subscription?: { freeze?: FreezeAllowance } } | null | undefined
  const f = d?.freeze ?? d?.subscription?.freeze
  return f && typeof f === 'object' ? f : null
}
