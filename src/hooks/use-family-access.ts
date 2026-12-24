import { holdsAtBranch, holdsPermission } from '@/lib/access/menu'
import { FAMILY_MANAGE, FAMILY_REPORTS, FAMILY_VIEW, MEMBERS_CREATE, MEMBERS_PII } from '@/lib/api/family'
import { useGymAccess } from '@/hooks/use-gym-access'

/**
 * NEW-434: what the person may do with families, from their permissions. Every key is branch scoped and the server
 * decides again; the `allowedActions` it sends on each family and member decide the buttons.
 */
export function useFamilyAccess() {
  const { organization, gymPagesOpen, contextLoading, myOrganizationLoading } = useGymAccess()
  const at = (key: string) => (branchId?: string | null) => gymPagesOpen && !!branchId && holdsAtBranch(organization, branchId, key)
  const view = gymPagesOpen && holdsPermission(organization, FAMILY_VIEW, 'branch')
  const branchesWith = (key: string) => (organization?.branches ?? []).filter((b) => holdsAtBranch(organization, b.id, key))
  return {
    view,
    anyManage: gymPagesOpen && holdsPermission(organization, FAMILY_MANAGE, 'branch'),
    anyReports: gymPagesOpen && holdsPermission(organization, FAMILY_REPORTS, 'branch'),
    manageAt: at(FAMILY_MANAGE),
    createAt: at(MEMBERS_CREATE),
    /** members.create.direct: the server needs it, with family.manage, to prepare a member with no contact details. */
    createDirectAt: at(`${MEMBERS_CREATE}.direct`),
    /** subscriptions.create decides a renewal (direct or request). */
    renewAt: at('subscriptions.create'),
    discountAt: at('subscriptions.discount.apply'),
    waiveAt: at('payments.waive_joining_fee'),
    /** Contact and name fields: without this the server redacts them and the CMS shows none. */
    piiAt: at(MEMBERS_PII),
    viewBranches: branchesWith(FAMILY_VIEW),
    manageBranches: branchesWith(FAMILY_MANAGE),
    createBranches: branchesWith(MEMBERS_CREATE),
    reportBranches: branchesWith(FAMILY_REPORTS),
    organization,
    organizationId: organization?.organizationId ?? null,
    checking: !view && (contextLoading || myOrganizationLoading),
  }
}
