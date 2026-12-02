import { COMMITTEE_PERMISSION } from '@/lib/api/committees'
import { holdsPermission } from '@/lib/access/menu'
import { useGymAccess } from '@/hooks/use-gym-access'

/**
 * `committee.manage` across the organization (the owner by default). The pages make no committee
 * call without it. `organizationId` keys the cache, so one organization's records are never shown
 * for another.
 */
export function useCommitteeAccess() {
  const { organization, gymPagesOpen, contextLoading, myOrganizationLoading } = useGymAccess()
  const allowed = gymPagesOpen && holdsPermission(organization, COMMITTEE_PERMISSION, 'org')
  return {
    allowed,
    checking: !allowed && (contextLoading || myOrganizationLoading),
    organizationId: organization?.organizationId ?? null,
  }
}
