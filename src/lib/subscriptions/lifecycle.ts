import type { AllowedActions } from '@/lib/subscriptions/allowed-actions'
import type { MembershipPlan } from '@/types'
import { planAudience } from '@/lib/pricing/options'

/**
 * Renew, change plan and upgrade from the member profile.
 *
 * The staff detail of a membership (GET /subscriptions/staff/:id) does not send `renew`, `changePlan` or
 * `upgrade` in `allowedActions` (only the member's own detail does), so when the key is missing the CMS falls back
 * to the person's permission at the membership's branch and the membership's status, the same rules the server
 * applies. When the server does send the key, its answer is the only one that counts. The server prices and
 * refuses; nothing here prices anything.
 */
export type LifecycleKind = 'renew' | 'changePlan' | 'upgrade'

export const RENEW_PERMISSION = 'subscriptions.create'
export const PLAN_CHANGE_PERMISSION = 'subscriptions.plan.change'

const NOT_RENEWABLE = ['CANCELLED', 'REJECTED', 'FAILED', 'PENDING']
const CHANGEABLE = ['ACTIVE', 'FROZEN']

export function lifecycleAllowed(
  kind: LifecycleKind,
  allowed: AllowedActions | null | undefined,
  subscription: { status?: string | null },
  holds: (permission: string) => boolean,
): boolean {
  if (!allowed) return false
  const server = allowed[kind]
  if (server) return server.allowed === true
  const status = String(subscription.status ?? '').toUpperCase()
  if (kind === 'renew') return holds(RENEW_PERMISSION) && !NOT_RENEWABLE.includes(status)
  return holds(PLAN_CHANGE_PERMISSION) && CHANGEABLE.includes(status)
}

interface SubscriptionLike { id: string; branchId?: string | null; status?: string | null; endDate?: string | null; startDate?: string | null }

/**
 * The ids of the memberships that carry the actions: the newest live one at each branch. A member's older rows are
 * history; renewing one of them would renew the wrong period.
 */
export function currentSubscriptions(subscriptions: SubscriptionLike[], serverCurrent: Record<string, string | undefined> = {}): Set<string> {
  const best = new Map<string, SubscriptionLike>()
  const live = (s: SubscriptionLike) => !['CANCELLED', 'REJECTED', 'FAILED'].includes(String(s.status ?? '').toUpperCase())
  // The server's own `currentSubscription` for a branch wins, when it is one of this member's listed live memberships.
  for (const [branchId, id] of Object.entries(serverCurrent)) {
    const named = subscriptions.find((s) => s.id === id && (s.branchId ?? '') === branchId && live(s))
    if (named) best.set(branchId, named)
  }
  for (const s of subscriptions) {
    if (best.has(s.branchId ?? '') && serverCurrent[s.branchId ?? ''] && best.get(s.branchId ?? '')?.id === serverCurrent[s.branchId ?? '']) continue
    if (['CANCELLED', 'REJECTED', 'FAILED'].includes(String(s.status ?? '').toUpperCase())) continue
    const key = s.branchId ?? ''
    const held = best.get(key)
    const rank = (x: SubscriptionLike) => `${String(x.endDate ?? '').slice(0, 10)}|${String(x.startDate ?? '').slice(0, 10)}`
    if (!held || rank(s) > rank(held)) best.set(key, s)
  }
  return new Set([...best.values()].map((s) => s.id))
}

/** The gym's record of a member's gender. `undefined` = this person may not see it; `null` = seen, not set. */
/** The id in a member row's `currentSubscription`: the server may send the id itself or the membership object. */
export const currentSubscriptionId = (value: unknown): string | undefined => {
  if (typeof value === 'string' && value) return value
  const id = (value as { id?: unknown } | null | undefined)?.id
  return typeof id === 'string' && id ? id : undefined
}

export type MemberGender = 'MALE' | 'FEMALE' | 'OTHER' | null | undefined

/**
 * The plans a member may be offered, by the gym's record of their gender (the server's audience rule): Everyone
 * plans always, a Women or Men plan only for a matching record. A member with no gender recorded keeps the plan they
 * are on (a same-plan renewal is allowed). When the record cannot be seen, or the member's app account decides their
 * gender, every plan is listed and the server refuses a mismatch with a plain message.
 */
export function plansForMember<P extends Pick<MembershipPlan, 'id' | 'audience'>>(
  plans: P[],
  { gender, accountManaged = false, currentPlanId }: { gender: MemberGender; accountManaged?: boolean; currentPlanId?: string | null },
): P[] {
  if (gender === undefined || accountManaged) return plans
  const wanted = gender === 'FEMALE' ? 'WOMEN' : gender === 'MALE' ? 'MEN' : null
  return plans.filter((p) => {
    const audience = planAudience(p)
    if (audience === 'EVERYONE') return true
    if (wanted === null) return p.id === currentPlanId
    return audience === wanted
  })
}
