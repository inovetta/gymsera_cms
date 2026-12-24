/**
 * Who a new member is, in ONE shape for both the price quote and the enrol call.
 *
 * The server binds a quote to a hash of the email, phone and name (trimmed, lower-cased) it was asked
 * about, and refuses the enrol with `stale_quote` when they differ. So both requests are built from this
 * one helper and cannot drift apart (gymsera_be gym.service.js enrollMember / subscription.service.js quoteFirstPayment).
 */
export interface EnrollIdentityInput {
  fullName?: string | null
  phone?: string | null
  email?: string | null
  /** A member with no email: none is sent, on either request. */
  noContact?: boolean
}

export interface EnrollIdentity {
  fullName?: string
  phone?: string
  email?: string
}

const clean = (value?: string | null) => (value ?? '').trim()

/** Trimmed values; a field that is empty is left out. */
export function enrollIdentity({ fullName, phone, email, noContact }: EnrollIdentityInput): EnrollIdentity {
  const name = clean(fullName)
  const tel = clean(phone)
  const mail = noContact ? '' : clean(email)
  return {
    ...(name ? { fullName: name } : {}),
    ...(tel ? { phone: tel } : {}),
    ...(mail ? { email: mail } : {}),
  }
}

/** Equal when the server would hash them equally. */
export const identityKey = (identity: EnrollIdentity) =>
  [identity.email ?? '', identity.phone ?? '', identity.fullName ?? ''].map((v) => v.trim().toLowerCase()).join('|')
