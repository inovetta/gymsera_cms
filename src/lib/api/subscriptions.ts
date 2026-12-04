import apiClient from './client'
import { ApiResponse, MemberSubscription, Payment, Invoice } from '@/types'

export interface GetSubscriptionsParams {
  page?: number
  limit?: number
  status?: string
  branchId?: string
  userId?: string
  /** NEW-420 (contract A12): leave out for every row. */
  view?: 'new_member_requests' | 'regular'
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

  getStaffSubscription: async (id: string): Promise<ApiResponse<{ subscription: MemberSubscription; payments: Payment[]; invoice: Invoice | null }>> => {
    const { data } = await apiClient.get(`/subscriptions/staff/${id}`)
    return data
  },

  previewSubscription: async (payload: PreviewSubscriptionPayload): Promise<ApiResponse<any>> => {
    const { data } = await apiClient.post('/subscriptions/preview', payload)
    return data
  },

  activateSubscription: async (id: string): Promise<ApiResponse<{ subscription: MemberSubscription }>> => {
    const { data } = await apiClient.post(`/subscriptions/staff/${id}/activate`)
    return data
  },

  // NEW-250: staff routes. /subscriptions/:id/freeze|cancel are the member's own routes and answer
  // 404 for staff (NEW-08). 200 = done; 202 = sent for approval (the caller's tier is REQUEST).
  freezeSubscription: async (id: string, payload: { freezeFrom: string; freezeTo: string }): Promise<ApiResponse<StaffSubscriptionActionResult>> => {
    const { data } = await apiClient.post(`/subscriptions/staff/${id}/freeze`, payload)
    return data
  },

  // NEW-253: with `refund`, the payment is returned too (the server checks policy, amount and who may refund).
  cancelSubscription: async (
    id: string,
    refund?: { amount?: number; reason?: string },
    /** NEW-423: required by the server once money was collected for it. */
    voidReason?: string
  ): Promise<ApiResponse<StaffSubscriptionActionResult>> => {
    const body = {
      ...(refund
        ? { refund: true, ...(refund.amount !== undefined ? { refundAmount: refund.amount } : {}), ...(refund.reason ? { refundReason: refund.reason } : {}) }
        : {}),
      ...(voidReason ? { voidReason } : {}),
    }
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
