import { describeRequestError, serverCode } from '@/lib/api/request-errors'

/** The refusals of the committee routes (API contract A11), in the words of the form. */

export const FIELD_LABELS: Record<string, string> = {
  name: 'Name',
  roundAmount: 'Amount each round',
  participants: 'Participants',
  frequency: 'How often',
  startDate: 'Start date',
  dueDay: 'Due day',
  payoutTurn: 'My payout round',
  expectedPayoutAmount: 'Expected payout',
  notes: 'Notes',
  status: 'Status',
  amount: 'Amount',
  paidDate: 'Date paid',
  receivedDate: 'Date received',
  note: 'Note',
}

interface Detail {
  field?: string
  message?: string
}

/** `error.details`, a list of `{ field, message }` on every committee refusal that names fields. */
function details(error: unknown): Detail[] {
  const data = (error as { response?: { data?: { error?: { details?: unknown }; errors?: unknown } } })?.response?.data
  const list = data?.error?.details ?? data?.errors
  return Array.isArray(list) ? (list as Detail[]) : []
}

export interface CommitteeError {
  /** The sentence above the buttons. */
  message: string
  /** By server field name, to show under the input. */
  fields: Record<string, string>
}

export function committeeError(error: unknown, fallback: string, shown: string[] = []): CommitteeError | null {
  if (!error) return null
  const code = serverCode(error)
  const list = details(error)

  if (code === 'committee_schedule_locked') {
    const names = list.map((d) => d.field && (FIELD_LABELS[d.field] ?? d.field)).filter(Boolean)
    return {
      message: `A payment is already recorded, so these cannot be changed${names.length ? `: ${names.join(', ')}` : ''}.`,
      fields: {},
    }
  }

  const fields: Record<string, string> = {}
  const rest: string[] = []
  for (const { field, message } of list) {
    if (!message) continue
    if (field && shown.includes(field)) fields[field] = fields[field] ?? message
    else rest.push(field ? `${FIELD_LABELS[field] ?? field}: ${message}` : message)
  }
  const summary =
    code === 'overpayment_not_allowed' ? 'That is more than is left to pay on this round.' : 'Please correct the marked fields.'
  if (Object.keys(fields).length > 0) return { message: [summary, ...rest].join(' '), fields }
  if (rest.length > 0) return { message: rest.join(' '), fields }
  return { message: describeRequestError(error, fallback), fields }
}
