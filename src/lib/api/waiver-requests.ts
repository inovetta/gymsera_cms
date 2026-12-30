import apiClient from './client'
import type { ApiResponse } from '@/types'

/**
 * Joining-fee waiver requests (gymsera_be docs/changes/FRONT-DESK-WAIVER-REQUESTS.md). Paths are relative to /api/v1.
 * Collection staff ask, a holder of payments.waive_joining_fee decides. Asking records no money; the server
 * applies an approved request when the collection is recorded. The CMS prices and decides nothing.
 */
export type WaiverTargetType = 'PAYMENT' | 'FAMILY'
export type WaiverStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'CANCELLED'

export interface WaiverRequest {
  id: string
  targetType: WaiverTargetType
  /** The payment id, or the family id for a family collection. */
  targetId: string
  branchId: string
  status: WaiverStatus
  reason: string
  requestedBy: string
  requestedAt: string
  decidedBy?: string | null
  decidedAt?: string | null
  decisionNote?: string | null
  /** Why a request was cancelled: QUOTE_CHANGED, PAYMENT_METHOD_CHANGED, START_DATE_CHANGED, or a sentence. */
  cancelReason?: string | null
  /** The joining fee that is waived (for a family, the sum of every person's fee). */
  joiningFeeAmount: number | string
  /** Only on the pending list. */
  requester?: { id: string; name: string | null }
  /** Only on the pending list: what the approver needs to decide. `memberName` is masked or null without the right to see it. */
  memberName?: string | null
  planName?: string | null
  branchName?: string | null
  currency?: string | null
}

/**
 * `waiverRequest` on a collection preview (the latest request, any status; null when none) and
 * `joiningFeeWaiver` on a payment (an applied waiver: who asked, who approved, why).
 */
export interface WaiverProvenance {
  id?: string
  targetType?: WaiverTargetType
  targetId?: string
  status?: WaiverStatus
  reason: string
  joiningFeeAmount?: number | string
  requester?: { id?: string; name: string | null } | null
  requestedAt?: string | null
  /** On a preview, whoever decided it (any decision); `approvedBy` is the same person once approved. */
  approver?: { id?: string; name: string | null } | null
  approvedBy?: { id?: string; name: string | null } | null
  approvedAt?: string | null
  decidedAt?: string | null
  decisionNote?: string | null
  cancelReason?: string | null
}

export const WAIVER_REASON_MIN = 10
export const WAIVER_REASON_MAX = 500
export const WAIVER_NOTE_MAX = 500

export const waiverRequestsApi = {
  /** `payments.record` at the collection branch. Records no money. */
  create: async (body: { targetType: WaiverTargetType; targetId: string; reason: string }): Promise<ApiResponse<{ request: WaiverRequest }>> =>
    (await apiClient.post('/subscriptions/staff/joining-fee-waiver-requests', body)).data,

  /** Pending requests, `payments.waive_joining_fee` at the branch (or at any branch without `branchId`). */
  listPending: async (branchId?: string): Promise<ApiResponse<{ requests: WaiverRequest[] }>> =>
    (await apiClient.get('/subscriptions/staff/joining-fee-waiver-requests', { params: branchId ? { branchId } : undefined })).data,

  decide: async (requestId: string, body: { decision: 'APPROVE' | 'DECLINE'; decisionNote?: string }): Promise<ApiResponse<{ request: WaiverRequest }>> =>
    (await apiClient.post(`/subscriptions/staff/joining-fee-waiver-requests/${requestId}/decision`, body)).data,
}
