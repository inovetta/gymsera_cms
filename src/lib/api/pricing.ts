import apiClient from './client'
import type { ApiResponse } from '@/types'
import type { DiscountRule, DurationUnit, MembershipType, PricingOption, PricingPreview } from '@/lib/pricing/types'

/** POST body of NEW-432 §2 (`plans.pricing.manage`). */
export interface PricingOptionPayload {
  durationUnit: DurationUnit
  durationValue: number
  membershipType: MembershipType
  label: string
  price: number
  currency?: string
  effectiveFrom?: string
  effectiveTo?: string
  discountRules?: DiscountRule[]
  maxDiscountAmount?: number
}

/** PATCH takes the same fields; `reason` when the price of an option in use changes. */
export type PricingOptionUpdate = Partial<PricingOptionPayload> & { reason?: string }

const base = (planId: string) => `/membership-plans/host/${planId}/pricing-options`

export const pricingApi = {
  createOption: async (planId: string, payload: PricingOptionPayload): Promise<ApiResponse<{ pricingOption?: PricingOption } & Partial<PricingOption>>> => {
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
