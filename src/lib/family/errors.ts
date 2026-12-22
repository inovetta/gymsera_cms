import { httpStatus, plainRequestError, serverCode } from '@/lib/api/request-errors'
import { ELIGIBILITY_ERROR_COPY, REQUOTE_CODES } from '@/lib/pricing/errors'
import { scopeErrorMessage } from '@/lib/members/no-contact'

/** NEW-434 §7: the stable family codes in plain words, matched on `code` (never on the server's sentence). */
export const FAMILY_ERROR_COPY: Record<string, string> = {
  ...ELIGIBILITY_ERROR_COPY,
  family_not_found: 'This family was not found. It may have been removed, or it is outside the branches and members you manage.',
  family_member_not_found: 'This family member was not found. They may have been removed, or are outside what you manage.',
  family_plan_not_found: 'This family plan was not found. It may have been removed, or it is outside the branches you manage.',
  verified_email_not_found: 'No account matches that verified email address. Check the address, or add this person without contact details at the desk.',
  family_capacity_reached: 'This family is full. Remove someone first, or choose a plan with more places.',
  family_minimum_not_met: 'There are not enough members to start this family. Add more people, or use a plan that allows a smaller start.',
  family_payment_unverified: 'The payment for this family has not been verified yet.',
  family_members_not_ready: 'Some people have not accepted yet. The family can be priced once everyone has accepted or been added at the desk.',
  family_slot_occupied: 'This slot already has a member. Refresh the family.',
  member_subscription_exists: 'This person already has a membership that overlaps. They cannot be added to a family until it ends.',
  family_member_identity_incomplete: "This person's details or consent are not complete yet.",
  family_already_active: 'This family is already active.',
  stale_quote: 'The price changed or expired. It has been worked out again; check it and confirm.',
  quote_amount_mismatch: "The amount doesn't match the price quoted. It has been worked out again; check it and confirm.",
  invitation_expired: 'This invitation has expired or was withdrawn.',
  invitation_already_used: 'This invitation was already used.',
  family_invitation_not_found: 'This invitation was not found. It may have expired or been withdrawn.',
  qr_member_inactive: "This person's membership is not active, so there is no QR card to print.",
  consent_required: 'Desk consent is required: tick the box and add a note.',
  desk_consent_note_required: 'The consent note needs at least 10 characters.',
  contactless_identity_incomplete: "This person's details are incomplete. Add their full name.",
  family_price_size_missing: 'The plan has no price for this number of members and duration. Ask a manager to add the rule.',
  invitation_request_invalid: 'That email address cannot be invited. Check it and try again.',
  duplicate_fixed_tuple: 'Two rules have the same number of members and duration.',
  validation_failed: 'Some details are not valid. Check the highlighted fields.',
}

export const FAMILY_FORBIDDEN = "You don't have permission to do that at this branch. Ask the owner for the family permission you need."
export const FAMILY_NOT_FOUND = 'Not found. It may have been removed, or it is outside what you manage.'

export const isFamilyRequote = (error: unknown): boolean => {
  const code = serverCode(error) ?? ''
  return code === 'stale_quote' || code === 'quote_amount_mismatch' || REQUOTE_CODES.has(code)
}

export const knownFamilyError = (error: unknown): string | null => FAMILY_ERROR_COPY[serverCode(error) ?? ''] ?? null

export function familyErrorMessage(error: unknown, fallback: string): string {
  const known = knownFamilyError(error)
  if (known) return known
  const scope = scopeErrorMessage(error)
  if (scope) return scope
  if (httpStatus(error) === 404) return FAMILY_NOT_FOUND
  if (httpStatus(error) === 403) return FAMILY_FORBIDDEN
  return plainRequestError(error, fallback)
}

/**
 * Per-field validation errors of a 400/422 `validation_failed` (or `validation_error`): `{ 'pricingRules[0].percent': 'msg' }`.
 * Reads `error.details` as a list, as `{errors: []}`, or the same under `error`. Messages come from the server.
 */
export function fieldErrors(error: unknown): Record<string, string> {
  const body = (error as { response?: { data?: any } })?.response?.data
  const code = body?.error?.code ?? body?.code
  if (code !== 'validation_failed' && code !== 'validation_error') return {}
  const details = body?.error?.details ?? body?.details
  const list: { field?: string; message?: string }[] = Array.isArray(details) ? details : Array.isArray(details?.errors) ? details.errors : []
  const out: Record<string, string> = {}
  for (const e of list) if (e?.field && e.message && !out[e.field]) out[e.field] = e.message
  return out
}
