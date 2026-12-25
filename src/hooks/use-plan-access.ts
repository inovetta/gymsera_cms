import { useGymAccess } from '@/hooks/use-gym-access'
import { NO_CONTEXT_NOTE, planTier, type PlanKey, type PlanTier, type PlanWhere } from '@/lib/plans/plan-access'

/**
 * The plan tiers for the signed-in person. Without a team context (still loading, failed, or none) the controls
 * stay off, except for the gym's account owner: an owner with no organization record yet (or whose context
 * could not be read) is treated as the owner everywhere else (`isOrganizationOwner`), so is never locked out.
 * The server decides every request again.
 */
export function usePlanAccess() {
  const { organization, isOrganizationOwner, contextFailed, contextLoading } = useGymAccess()
  const whenNoContext: PlanTier = isOrganizationOwner ? 'DIRECT' : 'OFF'
  return {
    organization,
    tier: (key: PlanKey, where: PlanWhere) => planTier(organization, key, where, whenNoContext),
    /** Set when someone who is not the owner could not be given their permissions. */
    note: !organization && !isOrganizationOwner && contextFailed && !contextLoading ? NO_CONTEXT_NOTE : null,
    loading: !organization && !isOrganizationOwner && contextLoading,
  }
}
