/**
 * NEW-432 (gymsera_be docs/changes/NEW-432.md): pricing options on a plan. Every field here is
 * additive; an API without the contract sends none of them and the CMS keeps its old screens.
 * Amounts are the server's two-decimal major units (number or string): the CMS never adds,
 * discounts or rounds them (rule 6).
 */
export type DurationUnit = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR'
export type MembershipType = 'INDIVIDUAL' | 'FAMILY'
export type OptionStatus = 'DRAFT' | 'ACTIVE' | 'INACTIVE' | 'ARCHIVED'

export interface DiscountRule {
  id?: string
  kind: 'PERCENT' | 'FIXED'
  value: number | string
  eligibility?: Record<string, unknown>
  priority?: number
}

/** `{allowed, reasonCode}` as every `allowedActions` entry of the contract. */
export interface PricingAction { allowed: boolean; reasonCode?: string | null }

export interface PricingOptionActions {
  add?: PricingAction
  edit?: PricingAction
  deactivate?: PricingAction
  duplicate?: PricingAction
  archive?: PricingAction
}

export interface PricingOption {
  id: string
  label: string
  durationUnit: DurationUnit
  durationValue: number
  membershipType: MembershipType
  price: number | string
  currency?: string | null
  status: OptionStatus
  /** Server text: "3 months", "1 week". */
  durationLabel?: string | null
  /** Month-based options only; null for the rest. */
  effectiveMonthly?: number | string | null
  effectiveFrom?: string | null
  effectiveTo?: string | null
  discountRules?: DiscountRule[]
  maxDiscountAmount?: number | string | null
  allowedActions?: PricingOptionActions
}

export interface PlanSavings {
  amount: number | string
  percent: number | string
  comparisonLabel?: string | null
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
  metadata?: Record<string, unknown> | null
}

export interface PricingPreview {
  quoteId?: string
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
