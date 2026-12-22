import type { FamilyAction, FamilyActions, FamilyActionKey, FamilyPricingMethod, QuoteAction, Relationship } from '@/lib/api/family'

export const METHOD_LABEL: Record<FamilyPricingMethod, string> = {
  PERCENT_BY_SIZE: 'Percentage by family size',
  FIXED_PACKAGE_BY_SIZE_AND_DURATION: 'Fixed package by size and duration',
  PRIMARY_PLUS_PER_ADDITIONAL: 'Primary plus a price per additional member',
}
export const METHOD_HELP: Record<FamilyPricingMethod, string> = {
  PERCENT_BY_SIZE: 'Discount percent off the regular price (members x option price), for each range of family sizes. For example 10 means the family pays 90%. 100 means free.',
  FIXED_PACKAGE_BY_SIZE_AND_DURATION: 'One fixed amount for each family size and duration.',
  PRIMARY_PLUS_PER_ADDITIONAL: 'A price for the payer and a price for each additional member, for each duration.',
}
export const PLAN_STATUS_LABEL = { DRAFT: 'Draft', ACTIVE: 'Active', INACTIVE: 'Inactive' } as const
export const FAMILY_STATUS_LABEL: Record<string, string> = { PENDING: 'Pending', ACTIVE: 'Active', FROZEN: 'Frozen', EXPIRED: 'Expired', CANCELLED: 'Cancelled' }
export const SLOT_STATE_LABEL: Record<string, string> = {
  INVITED: 'Invited, waiting', ACCEPTED: 'Accepted', DECLINED: 'Declined', EXPIRED: 'Invitation expired',
  DESK_CONSENTED: 'Added at the desk', NEEDS_DESK_COMPLETION: 'Needs desk details', ACTIVE: 'Active', REMOVED: 'Removed', REPLACED: 'Replaced',
}
export const DURATION_UNITS = [
  { value: 'DAY', label: 'Days' }, { value: 'WEEK', label: 'Weeks' }, { value: 'MONTH', label: 'Months' }, { value: 'YEAR', label: 'Years' },
] as const

export const RELATIONSHIPS: { value: Relationship; label: string }[] = [
  { value: 'SPOUSE', label: 'Spouse' }, { value: 'CHILD', label: 'Child' }, { value: 'PARENT', label: 'Parent' },
  { value: 'SIBLING', label: 'Sibling' }, { value: 'OTHER', label: 'Other' },
]
export const RELATIONSHIP_LABEL: Record<string, string> = Object.fromEntries(RELATIONSHIPS.map((r) => [r.value, r.label]))

/** A reason for a roster change, a freeze or a cancellation: the contract needs at least this many characters. */
export const REASON_MIN = 10

export const REASON_COPY: Record<string, string> = {
  permission_denied: 'You do not have the permission for this at this branch.',
  family_not_active: 'The family is not active.',
  family_capacity_reached: 'The family is full.',
  family_payment_unverified: 'The family payment has not been verified.',
}

/** The server's `{allowed:false, reasonCode}` for one action: the words to show, or null when it is not refused. */
export function refusal(actions: FamilyActions | undefined, key: FamilyActionKey): string | null {
  const a = actions?.[key]
  if (!a || a.allowed !== false) return null
  return (a.reasonCode && REASON_COPY[a.reasonCode]) || 'Not available right now.'
}

/** An action is offered unless the server said `allowed:false`. No answer means the permission decided; the server still enforces. */
export const offered = (actions: FamilyActions | undefined, key: FamilyActionKey): boolean => actions?.[key]?.allowed !== false

/** `allowedActions.apply|request` of a staff quote: `{allowed, reasonCode}`. `undefined` = not sent. */
export function quoteAllows(action: QuoteAction | undefined): boolean | undefined {
  return action ? (action as FamilyAction).allowed : undefined
}
