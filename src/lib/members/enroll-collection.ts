import { holdsAtBranch } from '@/lib/access/menu'
import { OrgMembership } from '@/lib/api/me'

/**
 * NEW-423b: someone who adds a member directly but may not verify payments says the money is
 * collected, so it waits for verification; without this the server records it as Verified.
 * A request sent for approval is asked "Payment already collected?" instead, and sends nothing.
 */
export const addsWithoutVerify = (org: OrgMembership | null, branchId: string) =>
  !!branchId && holdsAtBranch(org, branchId, 'members.create.direct') && !holdsAtBranch(org, branchId, 'payments.verify')

export const enrollCollectionFields = (org: OrgMembership | null, branchId: string, method: string) =>
  addsWithoutVerify(org, branchId) ? { paymentMethod: method, paymentCollected: true } : {}
