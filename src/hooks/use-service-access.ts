import { useQuery } from '@tanstack/react-query'
import { holdsAtBranch, holdsPermission } from '@/lib/access/menu'
import { actionsApi } from '@/lib/pricing/approval-tier'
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

export type ServiceTier = 'direct' | 'request' | 'off'

/**
 * The staff action tier for one service action key at a branch (GET /actions/available), the same lookup the
 * Phase 2 screens use. Only an explicit REQUEST or OFF changes anything: a key the server does not list is
 * left to the server's own check (a refused direct call says so). A REQUEST tier NEVER becomes a direct
 * call: the button is replaced by an explanation, because the contract defines no service request path.
 */
export function useServiceTier(branchId: string | undefined, actionKey: string): { tier: ServiceTier; loading: boolean } {
  const query = useQuery({
    queryKey: ['service-tier', branchId],
    queryFn: () => actionsApi.available(branchId as string),
    enabled: !!branchId,
    staleTime: 60_000,
    retry: false,
  })
  const found = query.data?.data?.actions?.find((a) => a.actionKey === actionKey)?.tier
  const tier: ServiceTier = found === 'REQUEST' ? 'request' : found === 'OFF' ? 'off' : 'direct'
  return { tier, loading: !!branchId && query.isLoading }
}

export const REQUEST_TIER_NOTE = 'Your role sends this for approval. Approval requests for services are not available in the CMS yet, so ask a manager to do it.'
