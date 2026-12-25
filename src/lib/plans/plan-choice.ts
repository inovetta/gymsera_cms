import type { MembershipPlan } from '@/types'
import { AUDIENCE_LABEL, planAudience } from '@/lib/pricing/options'

type PlanLike = Pick<MembershipPlan, 'id' | 'name' | 'status' | 'isDeactivated' | 'branchId' | 'audience'> & { branch?: { branchName?: string | null } | null }

/**
 * A plan that may be offered for a NEW sale or a renewal: Active and not deactivated.
 * The Plans page still lists Inactive plans (with their badge); no picker for selling may.
 * The API's host list has no status filter, so the CMS filters here.
 */
export const isSellablePlan = (p: Pick<MembershipPlan, 'status' | 'isDeactivated'>): boolean =>
  (p.status || '').toUpperCase() === 'ACTIVE' && !p.isDeactivated

const nameKey = (p: Pick<MembershipPlan, 'name'>) => (p.name ?? '').trim().toLowerCase()

/** Where the plan sells: the host list sends only `branchId`, so the name comes from the branch list; "All branches" for a gym-wide plan. */
const where = (p: PlanLike, names: Record<string, string>) => p.branch?.branchName?.trim() || (p.branchId ? names[p.branchId]?.trim() : '') || (p.branchId ? 'One branch' : 'All branches')

/**
 * What a picker shows for a plan. Two plans of one list that share a name (Premium for Men, Premium for
 * Women) get the audience and the branch added so staff can tell them apart. `markInactive` is for report
 * and history filters, which may list old plans: those say "(inactive)".
 */
export function planChoiceLabel(plan: PlanLike, among: PlanLike[], opts: { markInactive?: boolean; branchNames?: Record<string, string> } = {}): string {
  const name = (plan.name ?? '').trim()
  const twin = among.some((o) => o.id !== plan.id && nameKey(o) === nameKey(plan))
  const parts = [name, ...(twin ? [AUDIENCE_LABEL[planAudience(plan)], where(plan, opts.branchNames ?? {})] : [])]
  const label = parts.join(' · ')
  return opts.markInactive && !isSellablePlan(plan) ? `${label} (inactive)` : label
}
