import apiClient from './client'
import { ApiResponse, MemberSubscription, Payment, Invoice } from '@/types'
import type { FreezeRequest } from '@/lib/subscriptions/freeze'
import type { AllowedActions, CollectionPreview, CollectionPreviewPayload } from '@/lib/subscriptions/allowed-actions'

export interface GetSubscriptionsParams {
  page?: number
  limit?: number
  status?: string
  branchId?: string
  userId?: string
  /** NEW-420 (contract A12): leave out for every row. */
  view?: 'new_member_requests' | 'regular'
  /** NEW-432: filters by what was bought; matching rows carry optionId, durationLabel, membershipType, audience. */
  pricingOptionId?: string
  durationUnit?: 'DAY' | 'WEEK' | 'MONTH' | 'YEAR'
  durationValue?: number
  membershipType?: 'INDIVIDUAL' | 'FAMILY'
  audience?: 'EVERYONE' | 'WOMEN' | 'MEN'
}

export interface PreviewSubscriptionPayload {
  planId: string
  branchId?: string
  /** NEW-407: who it is for (the one-time joining fee); an older API ignores both. */
  userId?: string
  waiveJoiningFee?: boolean
  startDate?: string
  autoRenew?: boolean
}

export interface RecordPaymentForSubPayload {
  userId: string
  method: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET'
  amount: number
  referenceEntityId: string
  notes?: string
}

export const subscriptionsApi = {
  getStaffSubscriptions: async (
    params?: GetSubscriptionsParams
  ): Promise<ApiResponse<{ subscriptions: MemberSubscription[] }> & { meta?: { pendingNewMemberRequests?: number } }> => {
    const { data } = await apiClient.get('/subscriptions/staff', { params })
    return data
  },

  /** NEW-425: a newer server adds `allowedActions` for the person asking; an older one leaves it out. */
  getStaffSubscription: async (id: string): Promise<ApiResponse<{ subscription: MemberSubscription; payments: Payment[]; invoice: Invoice | null; allowedActions?: AllowedActions }>> => {
    const { data } = await apiClient.get(`/subscriptions/staff/${id}`)
    return data
  },

  previewSubscription: async (payload: PreviewSubscriptionPayload): Promise<ApiResponse<any>> => {
    const { data } = await apiClient.post('/subscriptions/preview', payload)
    return data
  },

  /** NEW-425: `startDate` (with `reason` when it is in the past) only when `setStartDate` is allowed. */
  activateSubscription: async (
    id: string,
    choices?: { startDate?: string; reason?: string; gymGender?: 'MALE' | 'FEMALE' }
  ): Promise<ApiResponse<{ subscription: MemberSubscription }>> => {
    const body = choices && (choices.startDate || choices.reason || choices.gymGender) ? choices : undefined
    const { data } = await apiClient.post(`/subscriptions/staff/${id}/activate`, body)
    return data
  },

  /** NEW-425 (contract A13): the server's price and period for collecting this membership. */
  collectionPreview: async (id: string, payload: CollectionPreviewPayload): Promise<ApiResponse<CollectionPreview>> => {
    const { data } = await apiClient.post(`/subscriptions/staff/${id}/collection-preview`, payload)
    return data
  },

  // NEW-250: staff routes. /subscriptions/:id/freeze|cancel are the member's own routes and answer
  // 404 for staff (NEW-08). 200 = done; 202 = sent for approval (the caller's tier is REQUEST).
  // NEW-429: the body is `{startDate, days, reason?}`; the old `{freezeFrom, freezeTo}` is still taken. The reason is optional for staff.
  freezeSubscription: async (
    id: string,
    payload: { freezeFrom: string; freezeTo: string; reason?: string } | { startDate: string; days: number; reason?: string }
  ): Promise<ApiResponse<StaffSubscriptionActionResult>> => {
    const { data } = await apiClient.post(`/subscriptions/staff/${id}/freeze`, payload)
    return data
  },

  /** NEW-429: the review queue. A 403 means the person may not review; the CMS then shows no tab. */
  getFreezeRequests: async (params?: { branchId?: string; status?: string }): Promise<ApiResponse<{ requests: FreezeRequest[] }>> => {
    const { data } = await apiClient.get('/subscriptions/staff/freeze-requests', { params })
    return data
  },

  /** NEW-429: `approvedDays` only when the reviewer changed the days; `reason` is required to reject. */
  decideFreezeRequest: async (
    requestId: string,
    body: { decision: 'APPROVE' | 'REJECT'; approvedDays?: number; reason?: string }
  ): Promise<ApiResponse<{ request?: FreezeRequest; subscription?: MemberSubscription }>> => {
    const { data } = await apiClient.post(`/subscriptions/staff/freeze-requests/${requestId}/decide`, body)
    return data
  },

  /** NEW-429: the end date is recomputed by the server from the days actually used. */
  endFreezeEarly: async (id: string, freezeId: string, reason?: string): Promise<ApiResponse<{ subscription?: MemberSubscription }>> => {
    const { data } = await apiClient.post(`/subscriptions/staff/${id}/freezes/${freezeId}/end-early`, reason ? { reason } : {})
    return data
  },

  // NEW-253: with `refund`, the payment is returned too (the server checks policy, amount and who may refund).
  cancelSubscription: async (
    id: string,
    refund?: { amount?: number; reason?: string }
  ): Promise<ApiResponse<StaffSubscriptionActionResult>> => {
    const body = refund
      ? { refund: true, ...(refund.amount !== undefined ? { refundAmount: refund.amount } : {}), ...(refund.reason ? { refundReason: refund.reason } : {}) }
      : {}
    const { data } = await apiClient.post(`/subscriptions/staff/${id}/cancel`, body)
    return data
  },
}

export interface StaffSubscriptionActionResult {
  status: 'EXECUTED' | 'PENDING'
  subscription?: MemberSubscription
  requestId?: string
  summary?: string
  /** NEW-253: present on a cancel with refund. EXECUTED = refunded now; PENDING = waiting for approval. */
  refund?: { status: 'EXECUTED' | 'PENDING'; refundedAmount?: string; requestId?: string }
}

/** The toast after a staff Freeze / Cancel: say "sent for approval" when nothing changed yet. */
export const staffActionToast = (result: StaffSubscriptionActionResult | undefined, doneTitle: string) =>
  result?.status === 'PENDING'
    ? { title: 'Sent for approval', description: 'It applies once a manager approves it.' }
    : { title: doneTitle }
