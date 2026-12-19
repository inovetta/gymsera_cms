import type { InvitationStatus, PartnerCounts, PartnerStatus, ReferralDiscount, ReferralPartner } from '@/lib/api/referrals'

export const PARTNER_STATUS_LABEL: Record<PartnerStatus, string> = { ACTIVE: 'Active', SUSPENDED: 'Suspended', ENDED: 'Ended' }

export const INVITATION_STATUS_LABEL: Record<InvitationStatus, string> = {
  PENDING: 'Invited', RESERVED: 'Joining', CONFIRMED: 'Joined', EXPIRED: 'Expired', CANCELLED: 'Cancelled', RELEASED: 'Released',
}

/** "10% off (up to Rs 500)" / "Rs 500 off": the rule as stored; the server computes every amount. */
export function discountText(d: ReferralDiscount | null | undefined, money: (n: number | string) => string): string {
  if (!d) return 'Programme default'
  const base = d.type === 'PERCENT' ? `${Number(d.value)}% off` : `${money(d.value)} off`
  return d.maxDiscountAmount !== null && d.maxDiscountAmount !== undefined && Number(d.maxDiscountAmount) > 0 ? `${base} (up to ${money(d.maxDiscountAmount)})` : base
}

/** "3 of 10" or "3 (no limit)". Pending invitations count toward a limit, so the word is "used". */
export const usedText = (used: number, limit: number | null): string => (limit === null || limit === undefined ? `${used} (no limit)` : `${used} of ${limit}`)

export const partnerLabel = (p: Pick<ReferralPartner, 'displayName' | 'id'>): string => p.displayName?.trim() || `Partner ${p.id.slice(0, 8)}`

export const countsOf = (p: { counts?: PartnerCounts | null }): PartnerCounts =>
  p.counts ?? { totalLimit: null, yearlyLimit: null, totalUsed: 0, yearlyUsed: 0, totalRemaining: null, yearlyRemaining: null }
