import { holdsAtBranch, holdsPermission } from '@/lib/access/menu'
import type { OrgMembership } from '@/lib/api/me'
import { serverCode, httpStatus } from '@/lib/api/request-errors'

/**
 * What a person may do with plans. The server (gymsera_be fix/rbac-plans-expenses-family) works in tiers:
 *   the base key held                → the change is sent for approval (REQUEST)
 *   the base key + its `.direct` twin → the change is made at once (DIRECT)
 *   neither                          → refused (OFF)
 * These only decide which controls are shown. The server decides every request again and answers
 * with what happened; nothing here grants anything.
 */
export type PlanTier = 'OFF' | 'REQUEST' | 'DIRECT'

export type PlanKey = 'plans.create' | 'plans.update' | 'plans.price.update' | 'plans.archive' | 'plans.pricing.manage'

/** Keys with a request tier. `plans.pricing.manage` is a single key: held means direct. */
const APPROVABLE: ReadonlySet<PlanKey> = new Set(['plans.create', 'plans.update', 'plans.price.update', 'plans.archive'])

/**
 * Where it is held: a branch id (the plan's branch), `'org'` (a gym-wide plan: organization-wide grants only,
 * as the server resolves it) or `'any'` (at least one branch, for the page-level Create button).
 */
export type PlanWhere = string | 'org' | 'any'

export function planTier(org: OrgMembership | null, key: PlanKey, where: PlanWhere, whenNoContext: PlanTier = 'OFF'): PlanTier {
  // No team context to read: closed, unless the person is the account's owner (see `usePlanAccess`).
  if (!org) return whenNoContext
  const held = (k: string) => where === 'any' ? holdsPermission(org, k, 'branch') : where === 'org' ? holdsPermission(org, k, 'org') : holdsAtBranch(org, where, k)
  if (!held(key)) return 'OFF'
  if (!APPROVABLE.has(key)) return 'DIRECT'
  return held(`${key}.direct`) ? 'DIRECT' : 'REQUEST'
}

/** Where a plan's grants are read: its own branch, or the organization for a gym-wide plan. */
export const planWhere = (plan: { branchId?: string | null }): PlanWhere => plan.branchId || 'org'

export const mayAct = (tier: PlanTier) => tier !== 'OFF'

/** The server answered 202 `{ status: 'PENDING', requestId, summary }`: the change is waiting for approval, not made. */
export function isSentForApproval(res: unknown): boolean {
  return (res as { data?: { status?: string } } | null | undefined)?.data?.status === 'PENDING'
}

export const SENT_FOR_APPROVAL = {
  title: 'Sent for approval',
  description: 'Nothing has changed yet. The change is made when someone with approval rights accepts it.',
} as const

export const NO_PLAN_PERMISSION = "You don't have permission to do this. Ask the owner or an administrator."
export const NO_PRICE_PERMISSION = 'Only the owner or an organization admin can change plan prices.'
export const NO_PRICING_OPTION_PERMISSION = "You don't have permission to manage pricing for this plan's branch."

/** A refusal for lack of permission (403, or the `permission_denied` code), else null. */
export function permissionDenied(error: unknown): boolean {
  return httpStatus(error) === 403 || serverCode(error) === 'permission_denied'
}

/** Plain words for a permission refusal; null when the error is something else. */
export function denialMessage(error: unknown, copy: string = NO_PLAN_PERMISSION): string | null {
  return permissionDenied(error) ? copy : null
}

export const NO_CONTEXT_NOTE = "We couldn't load your permissions, so the plan controls are turned off. Reload the page to try again."
