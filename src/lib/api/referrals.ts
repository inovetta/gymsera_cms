import apiClient from './client'
import type { ApiResponse } from '@/types'

/**
 * NEW-435 (gymsera_be docs/changes/NEW-435.md §3): referral partners. Paths are relative to /api/v1.
 * The server decides eligibility, price, limits and who may see what: nothing here counts a slot,
 * computes a discount or guesses a status. Money is the server's two-decimal major units.
 * Invitations are email only: there is no phone, OTP or SMS call anywhere in this file.
 */

export const REFERRALS_VIEW = 'referrals.view'
export const REFERRALS_MANAGE = 'referrals.manage'
export const REFERRALS_ATTACH = 'referrals.attach'

export type ReferralDiscountType = 'PERCENT' | 'FIXED_AMOUNT'
export type PartnerStatus = 'ACTIVE' | 'SUSPENDED' | 'ENDED'
export type InvitationStatus = 'PENDING' | 'RESERVED' | 'CONFIRMED' | 'EXPIRED' | 'CANCELLED' | 'RELEASED'

export interface ReferralDiscount {
  type: ReferralDiscountType
  value: number | string
  maxDiscountAmount?: number | string | null
}

export interface ReferralProgramme {
  id: string
  businessId: string
  branchId: string | null
  enabled: boolean
  defaultDiscount: ReferralDiscount
  totalLimit: number | null
  yearlyLimit: number | null
  invitationValidityDays: number
  eligiblePricingOptionIds: string[]
}

export interface ProgrammeRead {
  programme: ReferralProgramme | null
  effectiveSource: 'BRANCH' | 'BUSINESS' | null
}

export interface ProgrammeBody {
  branchId: string | null
  enabled: boolean
  defaultDiscount: { type: ReferralDiscountType; value: number; maxDiscountAmount?: number | null }
  totalLimit: number | null
  yearlyLimit: number | null
  invitationValidityDays?: number
  eligiblePricingOptionIds?: string[]
}

export interface PartnerCounts {
  totalLimit: number | null
  yearlyLimit: number | null
  totalUsed: number
  yearlyUsed: number
  totalRemaining: number | null
  yearlyRemaining: number | null
}

export interface ReferralPartner {
  id: string
  memberId?: string | null
  userId?: string | null
  /** Not in the contract's partner read; shown when the server sends one (see the NEW-435 CMS gap list). */
  displayName?: string | null
  status: PartnerStatus
  discountOverride: ReferralDiscount | null
  totalLimit: number | null
  yearlyLimit: number | null
  validUntil: string | null
  notes: string | null
  createdAt: string
  counts: PartnerCounts
}

export interface PartnerInvitation {
  id: string
  status: InvitationStatus
  createdAt: string
  expiresAt: string
  reservedAt?: string | null
  confirmedAt?: string | null
  releasedAt?: string | null
}

export interface PartnerListParams { branchId?: string; status?: PartnerStatus; cursor?: string; limit?: number }

export interface PartnerCreateBody {
  branchId?: string | null
  memberId?: string
  userId?: string
  discountOverride?: { type: ReferralDiscountType; value: number; maxDiscountAmount?: number | null } | null
  totalLimit?: number | null
  yearlyLimit?: number | null
  validUntil?: string | null
  notes?: string | null
}

export type PartnerUpdateBody = Omit<PartnerCreateBody, 'branchId' | 'memberId' | 'userId'>

export interface PartnerTransition {
  partner: ReferralPartner
  counts: PartnerCounts
  cancelledPendingCount: number
  releasedReservedCount: number
}

export interface ReportParams { branchId?: string; partnerId?: string; from?: string; to?: string; status?: string }

export interface ReportRow {
  partnerId: string
  partnerName: string
  status: PartnerStatus | string
  invitedCount: number
  reservedCount: number
  confirmedCount: number
  expiredCount: number
  releasedCount: number
  discountTotal: number | string
  referredRevenue: number | string
  currency: string
}

export const referralsApi = {
  getProgramme: async (branchId?: string | null): Promise<ApiResponse<ProgrammeRead>> => {
    const { data } = await apiClient.get('/host/referrals/programme', { params: branchId ? { branchId } : undefined })
    return data
  },

  putProgramme: async (body: ProgrammeBody): Promise<ApiResponse<ProgrammeRead>> => {
    const { data } = await apiClient.put('/host/referrals/programme', body)
    return data
  },

  listPartners: async (params: PartnerListParams = {}): Promise<ApiResponse<{ partners: ReferralPartner[]; nextCursor: string | null }>> => {
    const { data } = await apiClient.get('/host/referrals/partners', { params })
    return data
  },

  createPartner: async (body: PartnerCreateBody): Promise<ApiResponse<{ partner: ReferralPartner; counts: PartnerCounts }>> => {
    const { data } = await apiClient.post('/host/referrals/partners', body)
    return data
  },

  getPartner: async (partnerId: string, cursor?: string): Promise<ApiResponse<{ partner: ReferralPartner; counts: PartnerCounts; invitations: PartnerInvitation[]; nextCursor: string | null }>> => {
    const { data } = await apiClient.get(`/host/referrals/partners/${partnerId}`, { params: cursor ? { cursor } : undefined })
    return data
  },

  updatePartner: async (partnerId: string, body: PartnerUpdateBody): Promise<ApiResponse<{ partner: ReferralPartner; counts: PartnerCounts }>> => {
    const { data } = await apiClient.patch(`/host/referrals/partners/${partnerId}`, body)
    return data
  },

  /** `reason` is trimmed 10 to 500 characters. Repeating the same terminal transition is safe. */
  transition: async (partnerId: string, action: 'suspend' | 'end', reason: string): Promise<ApiResponse<PartnerTransition>> => {
    const { data } = await apiClient.post(`/host/referrals/partners/${partnerId}/${action}`, { reason })
    return data
  },

  /** Email only. The reply never echoes the address, and neither does this client. */
  invite: async (partnerId: string, email: string, branchId?: string | null): Promise<ApiResponse<{ invitation: { id: string; status: 'PENDING'; createdAt: string; expiresAt: string }; counts: PartnerCounts }>> => {
    const { data } = await apiClient.post(`/host/referrals/partners/${partnerId}/invitations`, { contact: { email }, ...(branchId ? { branchId } : {}) })
    return data
  },

  /** PENDING only: a reserved or confirmed invitation is refused by the server. */
  cancelInvitation: async (invitationId: string, reason?: string): Promise<ApiResponse<{ id: string; status: InvitationStatus; counts: PartnerCounts }>> => {
    const { data } = await apiClient.post(`/host/referrals/invitations/${invitationId}/cancel`, reason ? { reason } : {})
    return data
  },

  report: async (params: ReportParams = {}): Promise<ApiResponse<{ rows: ReportRow[]; totals: Record<string, number | string> }>> => {
    const { data } = await apiClient.get('/host/referrals/report', { params })
    return data
  },
}
