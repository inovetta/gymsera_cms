import apiClient from './client'
import type { ApiResponse } from '@/types'

/**
 * "My Committee": the person's own money in a savings committee (BC / kisht) run by someone else.
 * It is never part of the gym's accounts. Every route and field name of the feature is in this
 * file (gymsera_be docs/API_CONTRACT_V2.md, amendment A11). Amounts are decimal strings in major
 * units ("5000.00"). The server generates the schedule and computes the summary.
 */

export type CommitteeFrequency = 'weekly' | 'monthly'
export type CommitteeStatus = 'active' | 'completed' | 'archived'
export type CommitteeRoundStatus = 'pending' | 'partial' | 'paid'

export interface CommitteeSummary {
  currency: string
  totalScheduled: string
  totalPaid: string
  totalRemaining: string
  expectedPayout: string
  /** Null until a payout is recorded. */
  payoutReceived: string | null
  payoutReceivedDate: string | null
  /** Received minus paid; negative until the payout covers what was paid in. */
  netPosition: string
  nextDueDate: string | null
  nextDueAmount: string | null
  nextDueRoundNumber: number | null
  overdueRoundsCount: number
  overdueAmount: string
  paidRounds: number
  totalRounds: number
}

export interface CommitteePayment {
  id: string
  roundId: string
  amount: string
  paidDate: string
  note: string | null
}

export interface CommitteeRound {
  id: string
  roundNumber: number
  /** YYYY-MM-DD, in the committee's timezone. */
  dueDate: string
  amountDue: string
  amountPaid: string
  amountRemaining: string
  paidDate: string | null
  note: string | null
  status: CommitteeRoundStatus
  isOverdue: boolean
  /** Oldest first. */
  payments: CommitteePayment[]
}

export interface Committee {
  id: string
  name: string
  roundAmount: string
  /** Also the number of rounds. */
  participants: number
  frequency: CommitteeFrequency
  startDate: string
  /** Monthly: day of the month, 1-31 (the last day in a shorter month). Weekly: 1 = Monday to 7 = Sunday. */
  dueDay: number
  payoutTurn: number
  expectedPayoutAmount: string
  payoutReceivedDate: string | null
  payoutReceivedAmount: string | null
  payoutNote: string | null
  notes: string | null
  status: CommitteeStatus
  currency: string
  /** IANA zone the server generated the schedule in. */
  timezone: string
  summary: CommitteeSummary
}

export interface CommitteeDetail extends Committee {
  rounds: CommitteeRound[]
}

/** The body is strict: the server refuses any other key. */
export interface CommitteeInput {
  name: string
  roundAmount: string
  participants: number
  frequency: CommitteeFrequency
  startDate: string
  /** Left out, the server takes it from the start date. */
  dueDay?: number
  payoutTurn: number
  expectedPayoutAmount: string
  notes: string
}

export type CommitteeUpdate = Partial<CommitteeInput> & { status?: 'active' | 'completed' }

/** These cannot change once any payment is recorded (409 committee_schedule_locked). */
export const SCHEDULE_FIELDS = ['startDate', 'frequency', 'participants', 'dueDay', 'roundAmount'] as const

export interface CommitteePaymentInput {
  amount: string
  paidDate: string
  note?: string | null
}

export interface CommitteePayoutInput {
  amount: string
  receivedDate: string
  note?: string | null
}

type CommitteeResponse = ApiResponse<{ committee: CommitteeDetail }>

export const COMMITTEE_PERMISSION = 'committee.manage'

const BASE = '/host/committees'
const one = (id: string) => `${BASE}/${encodeURIComponent(id)}`
const payment = (id: string, paymentId: string) => `${one(id)}/payments/${encodeURIComponent(paymentId)}`

export const committeesApi = {
  /** Without a status the server leaves archived committees out. */
  list: async (includeArchived = false): Promise<ApiResponse<{ committees: Committee[] }>> => {
    const { data } = await apiClient.get(BASE, includeArchived ? { params: { status: 'all' } } : undefined)
    return data
  },

  get: async (id: string): Promise<CommitteeResponse> => {
    const { data } = await apiClient.get(one(id))
    return data
  },

  create: async (body: CommitteeInput): Promise<CommitteeResponse> => {
    const { data } = await apiClient.post(BASE, body)
    return data
  },

  update: async (id: string, body: CommitteeUpdate): Promise<CommitteeResponse> => {
    const { data } = await apiClient.patch(one(id), body)
    return data
  },

  /** Soft delete: the server keeps the record and its history. */
  archive: async (id: string): Promise<CommitteeResponse> => {
    const { data } = await apiClient.delete(one(id))
    return data
  },

  /** Adds one payment (possibly partial) to a round. */
  recordPayment: async (id: string, roundId: string, body: CommitteePaymentInput): Promise<CommitteeResponse> => {
    const { data } = await apiClient.post(`${one(id)}/rounds/${encodeURIComponent(roundId)}/payments`, body)
    return data
  },

  updatePayment: async (id: string, paymentId: string, body: Partial<CommitteePaymentInput>): Promise<CommitteeResponse> => {
    const { data } = await apiClient.patch(payment(id, paymentId), body)
    return data
  },

  removePayment: async (id: string, paymentId: string): Promise<CommitteeResponse> => {
    const { data } = await apiClient.delete(payment(id, paymentId))
    return data
  },

  /** Records the payout, or replaces the one recorded. */
  recordPayout: async (id: string, body: CommitteePayoutInput): Promise<CommitteeResponse> => {
    const { data } = await apiClient.post(`${one(id)}/payout`, body)
    return data
  },
}
