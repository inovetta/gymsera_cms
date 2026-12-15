import type { MembershipPlan } from '@/types'
import type { PlanSavings, PriceLine, PricingAction, PricingOption, PricingOptionActions } from './types'

/**
 * NEW-432: reading a plan's pricing options without ever failing on an API that does not send
 * them. No option, no "from" price: the card shows the plan's own price as it always did.
 */
export const optionsOf = (plan: Pick<MembershipPlan, 'pricingOptions'>): PricingOption[] =>
  Array.isArray(plan.pricingOptions) ? plan.pricingOptions : []

export const isArchived = (o: Pick<PricingOption, 'status'>) => o.status === 'ARCHIVED'

/** What the host can still sell or edit: everything but archived options. */
export const visibleOptions = (plan: Pick<MembershipPlan, 'pricingOptions'>): PricingOption[] => optionsOf(plan).filter((o) => !isArchived(o))

export const activeOptions = (plan: Pick<MembershipPlan, 'pricingOptions'>): PricingOption[] => optionsOf(plan).filter((o) => o.status === 'ACTIVE')

/** True when the server sent the contract's fields for this plan. */
export const hasPricingContract = (plan: Pick<MembershipPlan, 'pricingOptions' | 'allowedActions'>): boolean =>
  Array.isArray(plan.pricingOptions) || !!plan.allowedActions?.pricingOptions

/**
 * The card's price: the server's `startingPrice` (lowest active purchasable option) with "From"
 * only when the plan has more than one active option; otherwise the plan's own price.
 */
export function cardPrice(plan: Pick<MembershipPlan, 'price' | 'startingPrice' | 'pricingOptions'>): { amount: number | string; from: boolean } {
  const active = activeOptions(plan)
  if (plan.startingPrice !== undefined && plan.startingPrice !== null && active.length > 0) {
    return { amount: plan.startingPrice, from: active.length > 1 }
  }
  return { amount: plan.price, from: false }
}

/** A saving is shown only when the server sent one with an amount above zero. */
export function visibleSavings(plan: Pick<MembershipPlan, 'savings'>): PlanSavings | null {
  const s = plan.savings
  return s && Number(s.amount) > 0 ? s : null
}

const UNIT_WORD: Record<string, string> = { DAY: 'day', WEEK: 'week', MONTH: 'month', YEAR: 'year' }

/** The server's `durationLabel`; a plain fallback only so a row is never blank. */
export function optionDuration(o: Pick<PricingOption, 'durationLabel' | 'durationUnit' | 'durationValue'>): string {
  if (o.durationLabel) return o.durationLabel
  const word = UNIT_WORD[o.durationUnit] ?? String(o.durationUnit).toLowerCase()
  return `${o.durationValue} ${word}${o.durationValue === 1 ? '' : 's'}`
}

export const MEMBERSHIP_TYPE_LABEL: Record<string, string> = { INDIVIDUAL: 'Individual', FAMILY: 'Family' }
export const OPTION_STATUS_LABEL: Record<string, string> = { DRAFT: 'Draft', ACTIVE: 'Active', INACTIVE: 'Inactive', ARCHIVED: 'Archived' }

export type OptionActionKey = keyof PricingOptionActions

/**
 * Whether the server lets this person do `action`. The server's `allowedActions.pricingOptions`
 * decides; with none (older API, or no `plans.pricing.manage`) nothing is offered. An option's own
 * entry wins over the plan's.
 */
export function mayDo(plan: Pick<MembershipPlan, 'allowedActions'>, action: OptionActionKey, option?: Pick<PricingOption, 'allowedActions'>): boolean {
  const own: PricingAction | undefined = option?.allowedActions?.[action]
  if (own) return own.allowed
  return plan.allowedActions?.pricingOptions?.[action]?.allowed === true
}

/** Why not, when the server gave a reason code. */
export function whyNot(plan: Pick<MembershipPlan, 'allowedActions'>, action: OptionActionKey, option?: Pick<PricingOption, 'allowedActions'>): string | null {
  return option?.allowedActions?.[action]?.reasonCode ?? plan.allowedActions?.pricingOptions?.[action]?.reasonCode ?? null
}

/** Lines of a quote or invoice in the order the server sent them; a line is a tax line by `type` alone. */
export const isDiscountLine = (l: Pick<PriceLine, 'type'>) => l.type === 'DISCOUNT'
