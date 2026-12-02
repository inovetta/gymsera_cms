import apiClient from './client'
import { idempotencyHeaders } from './idempotency'
import type { ApiResponse } from '@/types'

/**
 * "My Committee": the person's own money in a savings committee (BC / kisht) run by someone else.
 * It is never part of the gym's accounts. Every route and field name of the feature is in this
 * file; amounts are JSON numbers in major units (see lib/money). The server generates the
 * schedule and computes the summary; the CMS only shows them.
 */

export type CommitteeFrequency = 'WEEKLY' | 'MONTHLY'
export type CommitteeStatus = 'ACTIVE' | 'COMPLETED' | 'ARCHIVED'

export interface CommitteeSummary {
  totalPaid: number | string
  totalToPay: number | string
  payoutReceived: number | string
  /** Received minus paid; negative until the payout covers what was paid in. */
  netPosition: number | string
  nextDueDate: string | null
  nextDueAmount: number | string | null
  overdueRounds: number
  paidRounds: number
  totalRounds: number
}

export interface CommitteeRound {
  roundNumber: number
  /** YYYY-MM-DD, in the owner's timezone. */
  dueDate: string
  amountDue: number | string
  amountPaid: number | string
  paidDate: string | null
  note: string | null
}

export interface Committee {
  id: string
  name: string
  amountPerRound: number | string
  /** Including the person themself; also the number of rounds. */
  participants: number
  frequency: CommitteeFrequency
  startDate: string
  /** Monthly: day of the month, 1-31. Weekly: 1 = Monday to 7 = Sunday. */
  dueDay: number
  payoutTurn: number
  expectedPayoutAmount: number | string
  payoutReceivedDate: string | null
  payoutReceivedAmount: number | string | null
  notes: string | null
  status: CommitteeStatus
  currency?: string
  /** IANA zone the server generated the schedule in. */
  timezone?: string | null
  summary: CommitteeSummary
}

export interface CommitteeDetail extends Committee {
  rounds: CommitteeRound[]
}

export interface CommitteeInput {
  name: string
  amountPerRound: number
  participants: number
  frequency: CommitteeFrequency
  startDate: string
  dueDay: number
  payoutTurn: number
  expectedPayoutAmount: number
  notes: string
}

export type CommitteeUpdate = Partial<CommitteeInput> & { status?: 'ACTIVE' | 'COMPLETED' }

export interface CommitteePaymentInput {
  amount: number
  paidDate: string
  note?: string
}

export interface CommitteePayoutInput {
  amount: number
  receivedDate: string
}

export const COMMITTEE_PERMISSION = 'committee.manage'

const BASE = '/committees'
const one = (id: string) => `${BASE}/${encodeURIComponent(id)}`

export const committeesApi = {
  list: async (includeArchived = false): Promise<ApiResponse<{ committees: Committee[] }>> => {
    const { data } = await apiClient.get(BASE, includeArchived ? { params: { includeArchived: true } } : undefined)
    return data
  },

  get: async (id: string): Promise<ApiResponse<{ committee: CommitteeDetail }>> => {
    const { data } = await apiClient.get(one(id))
    return data
  },

  create: async (body: CommitteeInput): Promise<ApiResponse<{ committee: CommitteeDetail }>> => {
    const { data } = await apiClient.post(BASE, body)
    return data
  },

  update: async (id: string, body: CommitteeUpdate): Promise<ApiResponse<{ committee: CommitteeDetail }>> => {
    const { data } = await apiClient.patch(one(id), body)
    return data
  },

  /** Soft delete: the server keeps the record and its history. */
  archive: async (id: string): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.delete(one(id))
    return data
  },

  /** Adds one payment (possibly partial) to a round. One key per intent, so a retry is not counted twice. */
  recordPayment: async (
    id: string,
    roundNumber: number,
    body: CommitteePaymentInput,
    idempotencyKey: string
  ): Promise<ApiResponse<{ committee: CommitteeDetail }>> => {
    const { data } = await apiClient.post(`${one(id)}/rounds/${roundNumber}/payments`, body, {
      headers: idempotencyHeaders(idempotencyKey),
    })
    return data
  },

  recordPayout: async (id: string, body: CommitteePayoutInput): Promise<ApiResponse<{ committee: CommitteeDetail }>> => {
    const { data } = await apiClient.put(`${one(id)}/payout`, body)
    return data
  },
}
