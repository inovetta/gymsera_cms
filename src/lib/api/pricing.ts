import apiClient from './client'
import type { ApiResponse } from '@/types'
import type {
  Concession, DiscountType, DurationUnit, MembershipRevenueRow, MembershipType, PlanAudience, PricingOption,
  PricingPreview, RevenueGroupBy, StaffQuote,
} from '@/lib/pricing/types'

/** POST body of NEW-432 §2 (`plans.pricing.manage`): `label` is required to create. Discounts are the option's own. */
export interface PricingOptionPayload {
  durationUnit: DurationUnit
  durationValue: number
  membershipType: MembershipType
  label: string
  price: number
  currency?: string
  effectiveFrom?: string
  effectiveTo?: string
  discountType?: DiscountType
  discountValue?: number
  maxDiscountAmount?: number
}

/** PATCH takes the same fields, each optional; `reason` when the price of an option in use changes. */
export type PricingOptionUpdate = Partial<PricingOptionPayload> & { reason?: string }

const base = (planId: string) => `/membership-plans/host/${planId}/pricing-options`

export const pricingApi = {
  createOption: async (planId: string, payload: PricingOptionPayload): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.post(base(planId), payload)
    return data
  },

  updateOption: async (planId: string, optionId: string, payload: PricingOptionUpdate): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.patch(`${base(planId)}/${optionId}`, payload)
    return data
  },

  deactivateOption: async (planId: string, optionId: string, reason: string): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.post(`${base(planId)}/${optionId}/deactivate`, { reason })
    return data
  },

  /** Creates an inactive draft; the server never activates a duplicate identity. */
  duplicateOption: async (
    planId: string,
    optionId: string,
    changes: { label?: string; price?: number; durationValue?: number; membershipType?: MembershipType }
  ): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.post(`${base(planId)}/${optionId}/duplicate`, changes)
    return data
  },

  archiveOption: async (planId: string, optionId: string, reason: string): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.post(`${base(planId)}/${optionId}/archive`, { reason })
    return data
  },

  /** Read-only: the same lines as a purchase. Without `pricingOptionId` the server previews the default option. */
  preview: async (
    planId: string,
    params: { pricingOptionId?: string; branchId?: string; membershipType?: MembershipType }
  ): Promise<ApiResponse<PricingPreview>> => {
    const { data } = await apiClient.get(`/membership-plans/host/${planId}/pricing-preview`, { params })
    return data
  },
}

/** Exactly one of `memberId` (an existing member) or `newMember` (their gym-managed gender is captured here). */
export interface StaffFirstQuoteBody {
  memberId?: string
  newMember?: { fullName: string; gymGender?: 'MALE' | 'FEMALE' | null }
  planId: string
  branchId: string
  pricingOptionId: string
  membershipType: MembershipType
  concession?: Concession
}

/** Lifecycle quotes (§10): every field optional; no client price is authoritative. */
export interface StaffLifecycleQuoteBody {
  planId?: string
  pricingOptionId?: string
  membershipType?: MembershipType
}

export const staffQuoteApi = {
  /** POST /host/subscriptions/quote: the price of a first membership, with an optional manual concession. */
  firstPayment: async (body: StaffFirstQuoteBody): Promise<ApiResponse<StaffQuote>> => {
    const { data } = await apiClient.post('/host/subscriptions/quote', body)
    return data
  },

  renew: async (subscriptionId: string, body: StaffLifecycleQuoteBody): Promise<ApiResponse<StaffQuote>> => {
    const { data } = await apiClient.post(`/host/subscriptions/${subscriptionId}/renew-quote`, body)
    return data
  },

  changePlan: async (subscriptionId: string, body: StaffLifecycleQuoteBody): Promise<ApiResponse<StaffQuote>> => {
    const { data } = await apiClient.post(`/host/subscriptions/${subscriptionId}/change-plan-quote`, body)
    return data
  },

  upgrade: async (subscriptionId: string, body: StaffLifecycleQuoteBody): Promise<ApiResponse<StaffQuote>> => {
    const { data } = await apiClient.post(`/host/subscriptions/${subscriptionId}/upgrade-quote`, body)
    return data
  },
}

export interface MembershipRevenueParams {
  branchId?: string
  from?: string
  to?: string
  pricingOptionId?: string
  durationUnit?: DurationUnit
  durationValue?: number
  membershipType?: MembershipType
  audience?: PlanAudience
  groupBy: RevenueGroupBy
}

export const revenueApi = {
  /** GET /reports/membership-revenue: from the immutable snapshots of new payments; legacy rows group as LEGACY. */
  membershipRevenue: async (params: MembershipRevenueParams): Promise<ApiResponse<{ rows: MembershipRevenueRow[] }>> => {
    const { data } = await apiClient.get('/reports/membership-revenue', { params })
    return data
  },
}
