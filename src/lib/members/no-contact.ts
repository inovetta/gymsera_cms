/**
 * NEW-424: members with no mobile and no email.
 *
 * The server (contract: gymsera_be docs/changes/NEW-424.md) sends `noContact: true` and `email: null`
 * for them and never its internal address. Everything here is driven by that flag alone: the CMS
 * never recognises the internal address, never sends one, and shows nothing new to an older server.
 */

export const NO_CONTACT_LABEL = 'No contact'

export const NO_CONTACT_TICK_LABEL = 'No mobile / no email'
export const NO_CONTACT_TICK_HELP =
  'The member cannot sign in and gets no messages. They use the gym device (finger, face, palm or card), pay at the desk and get a printed receipt. You can add a contact later from the member page.'

export const NO_CONTACT_PROFILE_NOTE =
  'No email or mobile account. This member checks in at the gym device and pays at the desk.'

/** True only when the server says so, on a record or on the person inside it. */
export function isNoContact(record: unknown): boolean {
  if (!record || typeof record !== 'object') return false
  const r = record as { noContact?: unknown; user?: { noContact?: unknown } | null; member?: { noContact?: unknown } | null }
  return r.noContact === true || r.user?.noContact === true || r.member?.noContact === true
}

/** The email to show: nothing for a no-contact member, whatever else the record carries. */
export function visibleEmail(record: { email?: string | null; noContact?: boolean } | null | undefined): string | null {
  if (!record || record.noContact === true) return null
  return record.email || null
}

/** Name plus email for a picker line; a no-contact member gets the label instead of an address. */
export function memberLine(m: { fullName?: string | null; email?: string | null; noContact?: boolean }): string {
  const name = m.fullName ?? ''
  if (m.noContact === true) return `${name} · ${NO_CONTACT_LABEL}`
  return m.email ? `${name} · ${m.email}` : name
}

/** Body fields for Add Member: a ticked box sends the flag and no email; unticked sends exactly what it sent before. */
export function noContactBody(noContact: boolean, email: string): { noContact: true } | { email: string } {
  return noContact ? { noContact: true } : { email }
}

export type ClaimDelivery = 'EMAIL' | 'PRINTED'

export interface ClaimIssued {
  claimId?: string
  delivery?: ClaimDelivery
  expiresAt?: string | null
  /** Only for a printed claim, only in the response to issuing it. Never stored, never logged. */
  claimCode?: string
}

/** What staff may read about a claim: the state the server reports on the member detail, in plain words. */
export function claimStateLabel(record: unknown): string | null {
  const state = (record as { contactClaim?: { state?: unknown } } | null)?.contactClaim?.state
  if (typeof state !== 'string' || !state) return null
  const map: Record<string, string> = {
    NONE: 'No contact added yet',
    PENDING: 'Waiting for the member to confirm',
    ISSUED: 'Waiting for the member to confirm',
    EXPIRED: 'The last code expired',
    USED: 'Contact confirmed',
    CONFIRMED: 'Contact confirmed',
    LOCKED: 'The last code was locked after too many wrong tries',
  }
  return map[state.toUpperCase()] ?? 'Contact claim in progress'
}

const status = (e: unknown): number | undefined => (e as { response?: { status?: number } })?.response?.status
const codeOf = (e: unknown): string | undefined => {
  const d = (e as { response?: { data?: { code?: unknown; error?: { code?: unknown; details?: unknown } } } })?.response?.data
  const top = typeof d?.code === 'string' ? d.code : typeof d?.error?.code === 'string' ? d.error.code : undefined
  if (top && top !== 'validation_error') return top
  const details = Array.isArray(d?.error?.details) ? (d?.error?.details as { code?: unknown }[]) : []
  const first = details.map((x) => x?.code).find((c): c is string => typeof c === 'string')
  return first ?? top
}

/**
 * Plain words for what the server can refuse when staff issue a claim (contract codes only).
 * Nothing here says whether the email already has an account.
 */
export function claimIssueErrorMessage(error: unknown): string {
  const code = codeOf(error)
  const http = status(error)
  if (code === 'email_required') return 'Enter the real email address to continue.'
  if (code === 'claim_rate_limited' || http === 429) return 'Too many codes were requested. Wait a while and try again.'
  if (code === 'contact_claim_same_gym') return "This email can't be used for this member. Try a different email address."
  if (code === 'member_not_found' || http === 404) return 'This member was not found, or you do not have access to them.'
  if (code === 'permission_denied' || http === 403) return "You don't have permission to add a contact for this member."
  return 'The code could not be created. Check the email address and try again.'
}

/** Write errors for a member the caller's gender scope does not cover (NEW-427): the contract's code, else a generic line. */
export function scopeErrorMessage(error: unknown): string | null {
  const code = codeOf(error)
  if (code === 'gender_out_of_scope') return "This member is outside the members you manage, so you can't change them."
  if (status(error) === 404 && (code === 'not_found' || code === undefined)) return 'This member was not found, or you do not have access to them.'
  return null
}

export interface DuplicateHit { id?: string; fullName?: string | null; dateOfBirth?: string | null; memberCode?: string | null }

/**
 * The server's likely-duplicate answer, whatever shape it takes: a list under `duplicates`, `matches`
 * or `members`. No list, or an empty one, means nothing to warn about.
 */
export function duplicatesFrom(response: unknown): DuplicateHit[] {
  const d = (response as { data?: Record<string, unknown> } | null)?.data ?? (response as Record<string, unknown> | null)
  if (!d || typeof d !== 'object') return []
  for (const key of ['duplicates', 'matches', 'members']) {
    const list = (d as Record<string, unknown>)[key]
    if (Array.isArray(list)) return list as DuplicateHit[]
  }
  return []
}
