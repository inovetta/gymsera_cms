import { toMinor } from '@/lib/money'
import type { PriceLine } from '@/lib/pricing/types'

/**
 * NEW-407: what the API says a member pays for a plan (POST /subscriptions/preview). The server
 * decides the joining fee (one-time) and the waiver; the CMS only shows its answer.
 * `isNewMember` and `joiningFeeWaived` are absent on an API without the rule.
 */
export interface ChargePreview {
  price: number
  /** What is charged: 0 for a returning member or a waived fee. */
  joiningFee: number
  securityFee: number
  total: number
  isNewMember?: boolean
  joiningFeeWaived?: boolean
  /** NEW-432: the server's itemised lines, when it sends them. Shown as sent; never summed here. */
  lines?: PriceLine[]
  /** NEW-432: null or absent = no tax was charged. */
  taxLine?: PriceLine | null
  durationLabel?: string
}

export const WAIVE_JOINING_FEE_PERMISSION = 'payments.waive_joining_fee'

/** Reads the preview reply; the older API names the sum `totalPrice`. Null when it is not a charge. */
export function readCharge(data: any): ChargePreview | null {
  const total = data?.total ?? data?.totalPrice
  if (toMinor(total) === null || toMinor(data?.price) === null) return null
  return {
    price: Number(data.price),
    joiningFee: Number(data.joiningFee ?? 0),
    securityFee: Number(data.securityFee ?? 0),
    total: Number(total),
    isNewMember: typeof data.isNewMember === 'boolean' ? data.isNewMember : undefined,
    joiningFeeWaived: data.joiningFeeWaived === true,
    ...(Array.isArray(data.lines) && data.lines.length > 0 ? { lines: data.lines as PriceLine[] } : {}),
    ...(data.taxLine && typeof data.taxLine === 'object' ? { taxLine: data.taxLine as PriceLine } : {}),
    ...(typeof data.durationLabel === 'string' ? { durationLabel: data.durationLabel } : {}),
  }
}

/** The frozen quote of an option-priced pending payment (`quotedTotal` and `quotedLines`), or null for any other. */
export interface QuotedCharge { total: number | string; lines: PriceLine[] }
export function quotedFrom(...sources: unknown[]): QuotedCharge | null {
  for (const source of sources) {
    const s = source as { quotedTotal?: unknown; quotedLines?: unknown } | null | undefined
    if (s && toMinor(s.quotedTotal as number | string) !== null && Array.isArray(s.quotedLines) && s.quotedLines.length > 0) {
      return { total: s.quotedTotal as number | string, lines: s.quotedLines as PriceLine[] }
    }
  }
  return null
}
