import { httpStatus, plainRequestError, serverCode } from '@/lib/api/request-errors'

/**
 * NEW-435 §5: the stable referral codes in plain words. Matched on `code`, never on the server's
 * sentence, so the copy is the same with or without a message. The invitation-unavailable copy
 * deliberately says nothing about whether an address has an account.
 */
export const REFERRAL_ERROR_COPY: Record<string, string> = {
  referral_programme_disabled: 'Referrals are switched off for this branch. Turn the programme on first.',
  referral_partner_inactive: 'This partner is suspended, has ended or is outside their valid dates, so they cannot refer anyone right now.',
  referral_limit_reached: "This partner has used all of their invitations, so no more can be added. Raise their limit or cancel an unused invitation.",
  referral_invitation_unavailable: 'This invitation cannot be used any more.',
  referral_member_ineligible: 'This person cannot be referred: they are the partner themselves, were already referred, or have been a member of this gym before.',
  referral_option_ineligible: 'This referral does not apply to the chosen plan option. Referral discounts are for new individual memberships only.',
  referral_reason_required: 'Give a reason of at least 10 characters for attaching this referral partner.',
  referral_limit_below_usage: 'That limit is lower than the invitations already used (pending, reserved and confirmed ones all count). Set it to the number used or higher.',
  stale_quote: 'The price changed since it was worked out. It has been calculated again; check it and confirm.',
}

export const REFERRAL_REASON_MIN = 10
export const REFERRAL_REASON_MAX = 500

/** True for a reason the server will accept: 10 to 500 characters once trimmed. */
export const validReason = (reason: string): boolean => {
  const n = reason.trim().length
  return n >= REFERRAL_REASON_MIN && n <= REFERRAL_REASON_MAX
}

/** The copy for a known referral code, or null when the refusal is about something else. */
export const knownReferralError = (error: unknown): string | null => {
  const code = serverCode(error) ?? ''
  return code.startsWith('referral_') ? REFERRAL_ERROR_COPY[code] ?? null : null
}

export const REFERRAL_NOT_FOUND = 'Not found. It may have been removed, or it is outside the branches you manage.'
export const REFERRAL_FORBIDDEN = "You don't have permission to do that. Ask the owner for the referral permission you need."

/** A 404 is "not found": out of scope looks the same as missing, by design (NEW-427). */
export function referralErrorMessage(error: unknown, fallback: string): string {
  const known = knownReferralError(error)
  if (known) return known
  if (httpStatus(error) === 404 || serverCode(error) === 'not_found') return REFERRAL_NOT_FOUND
  if (httpStatus(error) === 403) return REFERRAL_FORBIDDEN
  return plainRequestError(error, fallback)
}
