import type { Committee, CommitteeDetail, CommitteeRound } from '@/lib/api/committees'

/** The shapes the CMS expects from the committee routes (src/lib/api/committees.ts). Amounts are major units. */

const round = (roundNumber: number, dueDate: string, amountPaid: number, extra: Partial<CommitteeRound> = {}): CommitteeRound => ({
  roundNumber,
  dueDate,
  amountDue: 10000,
  amountPaid,
  paidDate: amountPaid > 0 ? dueDate : null,
  note: null,
  ...extra,
})

/** Tests set the clock to 2026-12-02: rounds 1 paid, 2 overdue (partly), 3 due in 2 days, 4 later. */
export const committee: CommitteeDetail = {
  id: 'com-1',
  name: 'Market committee',
  amountPerRound: 10000,
  participants: 5,
  frequency: 'MONTHLY',
  startDate: '2026-10-04',
  dueDay: 4,
  payoutTurn: 3,
  expectedPayoutAmount: 50000,
  payoutReceivedDate: null,
  payoutReceivedAmount: null,
  notes: 'Run by a neighbour',
  status: 'ACTIVE',
  timezone: 'Asia/Karachi',
  summary: {
    totalPaid: 14000.5,
    totalToPay: 35999.5,
    payoutReceived: 0,
    netPosition: -14000.5,
    nextDueDate: '2026-11-04',
    nextDueAmount: 5999.5,
    overdueRounds: 1,
    paidRounds: 1,
    totalRounds: 5,
  },
  rounds: [
    round(1, '2026-10-04', 10000),
    round(2, '2026-11-04', 4000.5, { note: 'rest next week' }),
    round(3, '2026-12-04', 0),
    round(4, '2027-01-04', 0),
    round(5, '2027-02-04', 3000),
  ],
}

export const archivedCommittee: Committee = { ...committee, id: 'com-old', name: 'Old committee', status: 'ARCHIVED' }
