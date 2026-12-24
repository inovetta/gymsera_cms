/**
 * NEW-432, final contract (gymsera_be `feat/new-432-pricing-options` @ 6da06b5, docs/changes/NEW-432.md
 * §2, §8 and §10). Every field is additive; an API without the contract sends none of them and the CMS
 * keeps its old screens. Amounts are the server's two-decimal major units (number or string): the CMS
 * never adds, discounts or rounds them (rule 6).
 */
export type DurationUnit = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR'
export type MembershipType = 'INDIVIDUAL' | 'FAMILY'
export type OptionStatus = 'DRAFT' | 'ACTIVE' | 'INACTIVE' | 'ARCHIVED'
/** Who may buy a plan. Set on the plan; every option repeats its plan's value. */
export type PlanAudience = 'EVERYONE' | 'WOMEN' | 'MEN'
/** The itemised, frozen price of an option-priced pending payment. */
export interface QuotedFields {
  quotedTotal?: number | string | null
  quotedLines?: PriceLine[] | null
}

export type DiscountType = 'PERCENT' | 'FIXED_AMOUNT'

/** `{allowed, reasonCode}` as every `allowedActions` entry of the contract. */
export interface PricingAction { allowed: boolean; reasonCode?: string | null }

export interface PricingOptionActions {
  add?: PricingAction
  edit?: PricingAction
  deactivate?: PricingAction
  duplicate?: PricingAction
  archive?: PricingAction
}

export interface PlanSavings {
  amount: number | string
  percent: number | string
  comparisonLabel?: string | null
}

/**
 * A pricing option as the server reads it (§8). There is no `label`, `currency`, `effectiveFrom` or
 * `effectiveTo` in a read: the name is `durationLabel`, the currency is the plan's (the branch's).
 */
export interface PricingOption {
  id: string
  status: OptionStatus
  durationUnit: DurationUnit
  durationValue: number
  /** Server text: "3 months", "1 week". */
  durationLabel?: string | null
  /** The option's name (its stored label). */
  displayName?: string | null
  membershipType: MembershipType
  audience?: PlanAudience
  price: number | string
  discountType?: DiscountType | null
  discountValue?: number | string | null
  maxDiscountAmount?: number | string | null
  /** Month-based options only; null for the rest. */
  effectiveMonthly?: number | string | null
  savings?: PlanSavings | null
  /** `edit`, `deactivate`, `duplicate`, `archive` for this option. */
  allowedActions?: PricingOptionActions
}

export type QuoteLineType = 'MEMBERSHIP' | 'JOINING_FEE' | 'SECURITY_DEPOSIT' | 'DISCOUNT' | 'TAX'

/** A line of a server quote, preview or invoice. A discount's `amount` is negative. */
export interface PriceLine {
  type: QuoteLineType | string
  description: string
  quantity?: number
  unitAmount?: number | string
  amount: number | string
  currency?: string | null
  /** A JOINING_FEE line whose fee was waived (amount 0). */
  waived?: boolean
  /** On a waived JOINING_FEE line: the fee before it was waived. */
  originalAmount?: number | string
  metadata?: Record<string, unknown> | null
}

/** GET /membership-plans/host/:planId/pricing-preview and every quote below. */
export interface PricingPreview {
  quoteId?: string
  expiresAt?: string
  currency?: string
  durationLabel?: string | null
  effectiveMonthly?: number | string | null
  joiningFeeIncluded?: boolean
  lines: PriceLine[]
  subtotal?: number | string
  discountTotal?: number | string
  /** null = no tax was charged: show no tax row. */
  taxLine?: PriceLine | null
  total: number | string
  period?: { startDate?: string; endDate?: string } | null
}

/** §10: POST /host/subscriptions/quote and the lifecycle quotes answer with this. */
export interface StaffQuote extends PricingPreview {
  quoteId: string
  expiresAt: string
  planId?: string
  branchId?: string
  pricingOptionId?: string
  membershipType?: MembershipType
  /** True when the joining fee was waived on this quote. */
  joiningFeeWaived?: boolean
  /** NEW-435: set when a desk-attached referral partner is on this quote. The DISCOUNT line itself comes in `lines`. */
  referral?: { partnerId: string; partnerDisplayName?: string | null; source?: 'DESK' | string } | null
  /** Lifecycle quotes name their total `amount`. */
  amount?: number | string
  subscriptionId?: string
  operation?: string
  plan?: { id: string; name?: string } | null
}

/** A manual concession: needs `subscriptions.discount.apply`, an Owner / Org Admin / Branch Manager role, and a reason. */
export interface Concession {
  type: DiscountType
  value: number
  reason: string
}

/** One row of GET /reports/membership-revenue. Legacy rows: optionId null, durationUnit "LEGACY", audience EVERYONE. */
export interface MembershipRevenueRow {
  groupKey: string
  optionId: string | null
  durationUnit: DurationUnit | 'LEGACY'
  durationValue: number | null
  durationLabel?: string | null
  membershipType: MembershipType | null
  audience: PlanAudience
  amount: number | string
  currency: string
  paymentCount: number
}

export type RevenueGroupBy = 'option' | 'duration' | 'audience'

/** Present on a subscription or payment row when the server matched a pricing option. */
export interface PricingRowFields extends QuotedFields {
  optionId?: string | null
  durationLabel?: string | null
  membershipType?: MembershipType | null
  audience?: PlanAudience | null
}
