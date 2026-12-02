import type { Committee, CommitteeDetail, CommitteePayment, CommitteeRound } from '@/lib/api/committees'

/** The shapes of API contract A11 (gymsera_be committee.service.js). Amounts are decimal strings. */

export const payment = (id: string, roundId: string, amount: string, paidDate: string, note: string | null = null): CommitteePayment => ({
  id,
  roundId,
  amount,
  paidDate,
  note,
})

const round = (
  roundNumber: number,
  dueDate: string,
  amountPaid: string,
  amountRemaining: string,
  extra: Partial<CommitteeRound> = {}
): CommitteeRound => {
  const paid = amountPaid !== '0.00'
  return {
    id: `r-${roundNumber}`,
    roundNumber,
    dueDate,
    amountDue: '10000.00',
    amountPaid,
    amountRemaining,
    paidDate: paid ? dueDate : null,
    note: null,
    status: amountRemaining === '0.00' ? 'paid' : paid ? 'partial' : 'pending',
    isOverdue: false,
    payments: paid ? [payment(`p-${roundNumber}`, `r-${roundNumber}`, amountPaid, dueDate)] : [],
    ...extra,
  }
}

/** Tests set the clock to 2026-12-02: round 1 paid, 2 overdue (partly), 3 due tomorrow, 4 later, 5 partly. */
export const committee: CommitteeDetail = {
  id: 'com-1',
  name: 'Market committee',
  roundAmount: '10000.00',
  participants: 5,
  frequency: 'monthly',
  startDate: '2026-10-03',
  dueDay: 3,
  payoutTurn: 3,
  expectedPayoutAmount: '50000.00',
  payoutReceivedDate: null,
  payoutReceivedAmount: null,
  payoutNote: null,
  notes: 'Run by a neighbour',
  status: 'active',
  currency: 'PKR',
  timezone: 'Asia/Karachi',
  summary: {
    currency: 'PKR',
    totalScheduled: '50000.00',
    totalPaid: '17000.50',
    totalRemaining: '32999.50',
    expectedPayout: '50000.00',
    payoutReceived: null,
    payoutReceivedDate: null,
    netPosition: '-17000.50',
    nextDueDate: '2026-11-03',
    nextDueAmount: '5999.50',
    nextDueRoundNumber: 2,
    overdueRoundsCount: 1,
    overdueAmount: '5999.50',
    paidRounds: 1,
    totalRounds: 5,
  },
  rounds: [
    round(1, '2026-10-03', '10000.00', '0.00'),
    round(2, '2026-11-03', '4000.50', '5999.50', {
      isOverdue: true,
      payments: [payment('p-2', 'r-2', '4000.50', '2026-11-03', 'rest next week')],
    }),
    round(3, '2026-12-03', '0.00', '10000.00'),
    round(4, '2027-01-03', '0.00', '10000.00'),
    round(5, '2027-02-03', '3000.00', '7000.00'),
  ],
}

/** The same committee before any payment: its schedule can still be changed. */
export const unpaidCommittee: CommitteeDetail = {
  ...committee,
  rounds: committee.rounds.map((r) => ({ ...r, amountPaid: '0.00', amountRemaining: r.amountDue, status: 'pending', payments: [] })),
}

export const archivedCommittee: Committee = { ...committee, id: 'com-old', name: 'Old committee', status: 'archived' }
