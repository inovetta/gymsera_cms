import apiClient from './client'
import { ApiResponse, MembershipPlan } from '@/types'
import type { PlanAudience } from '@/lib/pricing/types'

export interface CreatePlanPayload {
  name: string
  description?: string
  branchId?: string
  durationType: string
  durationValue: number
  price: number
  joiningFee: number
  securityFee: number
  /** Null or absent = unlimited; on update null removes a limit (NEW-400). */
  visitLimit?: number | null
  freezeLimitDays: number
  isTrial: boolean
  /** Show to Travellers (NEW-112). Absent = the API's default. */
  isPublic?: boolean
  /** NEW-432: who may buy it. Absent = EVERYONE. */
  audience?: PlanAudience
}

/** PATCH /membership-plans/:id: no `branchId`, the route refuses it (NEW-400). */
export interface UpdatePlanPayload extends Partial<Omit<CreatePlanPayload, 'branchId'>> {
  status?: string
}

export const plansApi = {
  /** With `branchId`: that branch's plans plus the gym-wide ones (what the mobile listing editor shows). */
  /**
   * Without `includeInactive` the server lists plans that can be SOLD (Active, not archived): that is what every picker sends.
   * Screens that manage or display plans send `includeInactive: true` so Inactive and draft plans show (archived never do).
   */
  getHostPlans: async (branchId?: string, audience?: PlanAudience, opts: { includeInactive?: boolean } = {}): Promise<ApiResponse<{ plans: MembershipPlan[] }> & { meta?: { genderScope?: 'WOMEN' | 'MEN' | null } }> => {
    const params = { ...(branchId ? { branchId } : {}), ...(audience ? { audience } : {}), ...(opts.includeInactive ? { includeInactive: true } : {}) }
    const { data } = await apiClient.get('/membership-plans/host', { params: Object.keys(params).length ? params : undefined })
    return data
  },

  createPlan: async (payload: CreatePlanPayload): Promise<ApiResponse<{ plan: MembershipPlan }>> => {
    const { data } = await apiClient.post('/membership-plans', payload)
    return data
  },

  /** The reply carries `activeSubscriptionCount` (ACTIVE or FROZEN members of the plan). */
  updatePlan: async (id: string, payload: UpdatePlanPayload): Promise<ApiResponse<{ plan: MembershipPlan }>> => {
    const { data } = await apiClient.patch(`/membership-plans/${id}`, payload)
    return data
  },

  deletePlan: async (id: string): Promise<ApiResponse<null>> => {
    const { data } = await apiClient.delete(`/membership-plans/${id}`)
    return data
  },

  togglePlanStatus: async (id: string): Promise<ApiResponse<{ plan: MembershipPlan }>> => {
    const { data } = await apiClient.post(`/membership-plans/${id}/status`)
    return data
  },

  /** POST /membership-plans/:id/public: show to / hide from travellers (422 `last_visible_plan` on the last one). */
  togglePlanPublic: async (id: string): Promise<ApiResponse<{ isPublic: boolean }>> => {
    const { data } = await apiClient.post(`/membership-plans/${id}/public`)
    return data
  },

  /** The API reads the file from the multipart field `image` (`upload.image('image')`, NEW-227). */
  uploadPlanPoster: async (id: string, file: File): Promise<ApiResponse<{ posterUrl: string }>> => {
    const formData = new FormData()
    formData.append('image', file)
    const { data } = await apiClient.post(`/membership-plans/${id}/poster`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return data
  },
}
