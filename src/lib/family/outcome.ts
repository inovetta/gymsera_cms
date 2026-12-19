import { readApprovalOutcome } from '@/lib/api/approvals'

export type BankInstructions = Record<string, string | null | undefined>

/** What a family action answered: sent for approval (202 with the request id), or done, with the bank details when a transfer is due. */
export interface ActionOutcome { pending: boolean; summary?: string | null; requestId?: string | null; bankInstructions?: BankInstructions | null }

export function outcomeOf(response: { status: number; data?: unknown }): ActionOutcome {
  const o = readApprovalOutcome(response)
  const raw = response.data as ({ data?: Record<string, unknown> } & Record<string, unknown>) | undefined
  const body = (raw?.data && typeof raw.data === 'object' ? raw.data : raw) ?? {}
  const result = (body.result && typeof body.result === 'object' ? body.result : body) as Record<string, unknown>
  const bank = result.bankInstructions
  return { pending: o.pending, summary: o.summary, requestId: o.requestId, bankInstructions: bank && typeof bank === 'object' ? (bank as BankInstructions) : null }
}
