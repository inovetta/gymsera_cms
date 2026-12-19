import { holdsAtBranch, holdsPermission } from '@/lib/access/menu'
import { SERVICES_CANCEL, SERVICES_MANAGE, SERVICES_REPORTS, SERVICES_SELL, SERVICES_SESSIONS, SERVICES_VIEW } from '@/lib/api/services'
import { useGymAccess } from '@/hooks/use-gym-access'

/**
 * NEW-433: what the person may do with services, from their permissions. All keys are branch scoped: `view` is
 * held at one branch at least; each action is decided at the branch it is for. The server still checks.
 */
export function useServiceAccess() {
  const { organization, gymPagesOpen, contextLoading, myOrganizationLoading } = useGymAccess()
  const at = (key: string) => (branchId?: string | null) => gymPagesOpen && !!branchId && holdsAtBranch(organization, branchId, key)
  const view = gymPagesOpen && holdsPermission(organization, SERVICES_VIEW, 'branch')
  const branchesWith = (key: string) => (organization?.branches ?? []).filter((b) => holdsAtBranch(organization, b.id, key))
  return {
    view,
    anyManage: gymPagesOpen && holdsPermission(organization, SERVICES_MANAGE, 'branch'),
    anySell: gymPagesOpen && holdsPermission(organization, SERVICES_SELL, 'branch'),
    anyReports: gymPagesOpen && holdsPermission(organization, SERVICES_REPORTS, 'branch'),
    manageAt: at(SERVICES_MANAGE),
    sellAt: at(SERVICES_SELL),
    sessionsAt: at(SERVICES_SESSIONS),
    cancelAt: at(SERVICES_CANCEL),
    reportsAt: at(SERVICES_REPORTS),
    viewBranches: branchesWith(SERVICES_VIEW),
    sellBranches: branchesWith(SERVICES_SELL),
    reportBranches: branchesWith(SERVICES_REPORTS),
    organization,
    organizationId: organization?.organizationId ?? null,
    checking: !view && (contextLoading || myOrganizationLoading),
  }
}
