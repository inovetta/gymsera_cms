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
  /** The joining fee that is waived (for a family, the sum of every person's fee). */
  joiningFeeAmount: number | string
  /** Only on the pending list. */
  requester?: { id: string; name: string | null }
}

/** `waiverRequest` on a collection preview and `joiningFeeWaiver` on a payment: who asked, who approved, why. */
export interface WaiverProvenance {
  id?: string
  status?: WaiverStatus
  reason: string
  joiningFeeAmount?: number | string
  requester?: { id?: string; name: string | null } | null
  requestedAt?: string | null
  approvedBy?: { id?: string; name: string | null } | null
  approvedAt?: string | null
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
