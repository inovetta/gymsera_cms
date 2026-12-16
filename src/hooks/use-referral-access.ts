import { holdsAtBranch, holdsPermission } from '@/lib/access/menu'
import { REFERRALS_ATTACH, REFERRALS_MANAGE, REFERRALS_VIEW } from '@/lib/api/referrals'
import { useGymAccess } from '@/hooks/use-gym-access'

/**
 * NEW-435: what the person may do with referrals, from their effective permissions. `view` and
 * `manage` are held at one branch at least; the server still checks the actual branch of every
 * call. The pages make no referral call without `view`.
 */
export function useReferralAccess() {
  const { organization, gymPagesOpen, contextLoading, myOrganizationLoading } = useGymAccess()
  const view = gymPagesOpen && holdsPermission(organization, REFERRALS_VIEW, 'branch')
  const manage = gymPagesOpen && holdsPermission(organization, REFERRALS_MANAGE, 'branch')
  return {
    view,
    manage,
    /** Desk attach is decided at the branch the membership is for. */
    /** The branches this person holds the key at: what a branch filter or picker may offer. */
    viewBranches: (organization?.branches ?? []).filter((b) => holdsAtBranch(organization, b.id, REFERRALS_VIEW)),
    manageBranches: (organization?.branches ?? []).filter((b) => holdsAtBranch(organization, b.id, REFERRALS_MANAGE)),
    attachAt: (branchId: string) => gymPagesOpen && holdsAtBranch(organization, branchId, REFERRALS_ATTACH),
    organization,
    organizationId: organization?.organizationId ?? null,
    checking: !view && (contextLoading || myOrganizationLoading),
  }
}
