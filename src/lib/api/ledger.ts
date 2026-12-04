import type { AxiosResponse } from 'axios'
import apiClient from './client'
import { idempotencyHeaders } from './idempotency'
import { ApiResponse } from '@/types'

/**
 * Collection ledger (PAY-04/06/11/12). The same endpoints the mobile team workspace calls
 * (gyms_era/lib/features/me/data/repositories/workspace_repository.dart:285-400).
 *
 * Amounts are major units as numbers with at most two decimals, already totalled by the server:
 * the CMS formats them and never adds them up.
 */

export interface LedgerBucket {
  count: number
  amount: number
}

/**
 * NEW-420 (contract A12). The server also sends `variance` for old clients; it is not read here.
 * The merged every-branch view sends only the plain amounts, so the buckets are optional.
 */
export interface LedgerTotals {
  expected?: number
  collected?: number
  verified?: number
  pending?: number
  awaitingVerification?: LedgerBucket
  verifiedBucket?: LedgerBucket
  /** NEW-423 sends a bucket; NEW-420 sent the amount alone. Read it with `ledgerBuckets`. */
  total?: LedgerBucket | number
}

/** The three figures every ledger view shows, as the server totalled them. */
export function ledgerBuckets(totals?: LedgerTotals) {
  const total = totals?.total
  return {
    awaiting: { amount: totals?.awaitingVerification?.amount ?? totals?.pending ?? 0, count: totals?.awaitingVerification?.count },
    verified: { amount: totals?.verifiedBucket?.amount ?? totals?.verified ?? 0, count: totals?.verifiedBucket?.count },
    total: typeof total === 'object'
      ? { amount: total.amount, count: total.count as number | undefined }
      : { amount: total ?? totals?.expected ?? 0, count: undefined },
  }
}

export interface LedgerShift {
  shift: string
  total: number
  cashCollected: number
  cashExpected: number
  count: number
}

export interface LedgerCollector {
  collectorId: string
  collectorName?: string
  total: number
  cashCollected: number
  cashExpected: number
  count: number
  shifts: Record<string, LedgerShift>
}

export interface LedgerPayment {
  id: string
  userId: string
  amount: number
  method: string
  status: string
  businessDate?: string
  paidAt?: string | null
  shift?: string | null
  branchId?: string
  branchName?: string
  referenceEntityId?: string | null
  /** NEW-420; all may be null on old records. */
  collectedAt?: string | null
  verifiedAt?: string | null
  collectedBy?: string | null
  verifiedBy?: string | null
  collectedByName?: string | null
  verifiedByName?: string | null
  source?: 'STAFF' | 'PROVIDER' | null
  provider?: string | null
  /** NEW-423. `email` / `phone` come only when the caller may see them. */
  memberName?: string | null
  email?: string | null
  phone?: string | null
  canVerify?: boolean
  /** `GET /ledger/entries` rows name people through these instead of the fields above. */
  user?: { fullName?: string | null } | null
  collector?: { fullName?: string | null } | null
}

export interface LedgerEntriesPage {
  entries: LedgerPayment[]
  pagination: { total: number; page: number; limit: number; totalPages: number }
  fromDate: string
  toDate: string
  branchId: string
}

export interface LedgerAdjustment {
  id: string
  type: string
  amount: number | null
  reason: string
  createdAt: string
  createdBy?: string | null
}

export interface LedgerDayRecord {
  id: string
  branchId: string
  businessDate: string
  status: 'OPEN' | 'CLOSED'
  closedAt?: string | null
  closedExpectedTotal?: number | null
  closedCollectedTotal?: number | null
}

/** One branch, one business date (GET /ledger/today, GET /ledger/day/:date). */
export interface LedgerDayView {
  ledgerDay: LedgerDayRecord
  businessDate: string
  isMissed: boolean
  payments: LedgerPayment[]
  totals: LedgerTotals
  byMethod: Record<string, number>
  byCollector: LedgerCollector[]
  adjustments: LedgerAdjustment[]
}

export interface LedgerBranchSummary {
  branchId: string
  branchName: string
  businessDate: string
  isMissed: boolean
  totals: LedgerTotals
}

/** A week or month, one branch (GET /ledger/weekly|monthly?branchId). */
export interface LedgerRangeView {
  fromDate: string
  toDate: string
  totals: LedgerTotals
  byMethod: Record<string, number>
  byCollector: LedgerCollector[]
  perDay?: { businessDate: string; status: 'OPEN' | 'CLOSED'; expected: number; collected: number; verified: number }[]
  /** Only on the gym-wide (owner) view. */
  branches?: LedgerBranchSummary[]
  payments?: LedgerPayment[]
}

/** Gym-wide today (GET /ledger/today with no branchId, owner only). */
export interface LedgerAllBranchesView extends LedgerRangeView {
  branches: LedgerBranchSummary[]
}

export interface OpenLedgerDay {
  id: string
  branchId: string
  businessDate: string
  status: 'OPEN'
  branchName?: string
}

export type AdjustmentType = 'DISCREPANCY_NOTE' | 'VARIANCE_ADJUSTMENT' | 'REVERSAL' | 'MISSED_DAY_RECONCILIATION'

export interface AdjustmentPayload {
  branchId: string
  type: AdjustmentType
  reason: string
  /** Signed, major units, two decimals at most. Optional for a note. */
  amount?: number
  relatedPaymentId?: string
}

const params = (branchId?: string | null, extra: Record<string, string | undefined> = {}) => {
  const out: Record<string, string> = {}
  if (branchId) out.branchId = branchId
  for (const [k, v] of Object.entries(extra)) if (v) out[k] = v
  return out
}

export const ledgerApi = {
  today: async (branchId?: string | null): Promise<ApiResponse<LedgerDayView | LedgerAllBranchesView>> => {
    const { data } = await apiClient.get('/ledger/today', { params: params(branchId) })
    return data
  },

  day: async (businessDate: string, branchId: string): Promise<ApiResponse<LedgerDayView>> => {
    const { data } = await apiClient.get(`/ledger/day/${businessDate}`, { params: params(branchId) })
    return data
  },

  openDays: async (branchId?: string | null): Promise<ApiResponse<{ days: OpenLedgerDay[] }>> => {
    const { data } = await apiClient.get('/ledger/open-days', { params: params(branchId) })
    return data
  },

  weekly: async (branchId?: string | null, businessDate?: string): Promise<ApiResponse<LedgerRangeView>> => {
    const { data } = await apiClient.get('/ledger/weekly', { params: params(branchId, { businessDate }) })
    return data
  },

  monthly: async (branchId?: string | null, businessDate?: string): Promise<ApiResponse<LedgerRangeView>> => {
    const { data } = await apiClient.get('/ledger/monthly', { params: params(branchId, { businessDate }) })
    return data
  },

  /** NEW-423: the collected and verified entries of a period, one branch, paged. */
  entries: async (
    query: { branchId: string; from: string; to: string; page: number; limit: number }
  ): Promise<ApiResponse<LedgerEntriesPage>> => {
    const { data } = await apiClient.get('/ledger/entries', { params: query })
    return data
  },

  /**
   * POST /ledger/:ledgerDayId/adjustments goes through the approval engine (PAY-12): **201** when
   * recorded, **202** when it was sent for approval. The whole response is returned so the page
   * reads the status with `readApprovalOutcome`.
   */
  addAdjustment: async (ledgerDayId: string, payload: AdjustmentPayload, idempotencyKey: string): Promise<AxiosResponse> =>
    apiClient.post(`/ledger/${ledgerDayId}/adjustments`, payload, { headers: idempotencyHeaders(idempotencyKey) }),

  /**
   * Closing a day is the registered command `ledger.close`, through POST /actions/ledger.close
   * (the mobile `performAction`): **200** `{status:'EXECUTED'}` or **202** `{status:'PENDING'}`.
   */
  closeDay: async (
    branchId: string,
    day: { ledgerDayId: string; businessDate: string },
    idempotencyKey: string
  ): Promise<AxiosResponse> =>
    apiClient.post('/actions/ledger.close', { branchId, payload: day, idempotencyKey }),
}

/** NEW-420: 409 on a close while collected payments are still unverified. */
export interface UnverifiedBlock {
  count: number
  totalAmount: number
  paymentIds: string[]
}

export function readUnverifiedBlock(error: unknown): UnverifiedBlock | null {
  const body = (error as { response?: { data?: any } })?.response?.data
  if (body?.code !== 'unverified_payments_block_close') return null
  const details = body.data ?? body.error?.details ?? {}
  return {
    count: details.count ?? details.paymentIds?.length ?? 0,
    totalAmount: details.totalAmount ?? 0,
    paymentIds: details.paymentIds ?? [],
  }
}

export const isAllBranchesView = (v: LedgerDayView | LedgerAllBranchesView): v is LedgerAllBranchesView =>
  Array.isArray((v as LedgerAllBranchesView).branches) && !(v as LedgerDayView).ledgerDay
