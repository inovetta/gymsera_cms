/**
 * NEW-403: which queries a business notification makes stale. The socket payload carries `type` and
 * `event` (gymsera_be notifications.service.js); the pages always ask the server again.
 */
const BUSINESS_TYPES = new Set(['business_verified', 'business_unverified'])

/** Host pages (Businesses, Gym profile) and the admin business panels. */
const BUSINESS_QUERY_KEYS: readonly (readonly string[])[] = [
  ['host-businesses'],
  ['host-business'],
  ['business-profile'],
  ['host-next-step'],
  ['admin-business'],
  ['admin-business-documents'],
  ['admin-organization-kyc-docs'],
  ['organization'],
]

export function businessEventQueryKeys(payload: unknown): readonly (readonly string[])[] {
  const p = payload as { type?: unknown; event?: unknown } | null | undefined
  const types = [p?.type, p?.event].map(String)
  return types.some((t) => BUSINESS_TYPES.has(t) || t === 'business_updated') ? BUSINESS_QUERY_KEYS : []
}
