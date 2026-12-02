import { ERROR_COPY_FALLBACK, errorCopy, resolveApiError } from '@/lib/api/error-copy'
import { fieldLabel, validationDetails } from '@/lib/api/validation-fields'

interface ApiErrorShape {
  response?: {
    status?: number
    data?: { message?: string; code?: string; errors?: Array<{ field?: string; message?: string }> }
  }
  code?: string
}

/** NEW-401: "Visit Limit: Invalid value", unless the server's message already says the field. */
function namedMessage({ field, message }: { field?: string; message?: string }): string {
  if (!field) return message ?? ''
  const label = fieldLabel(field)
  if (!message) return label
  const says = [field, label].some((name) => message.toLowerCase().includes(name.toLowerCase()))
  return says || !label ? message : `${label}: ${message}`
}

/** The server's own sentence for a failed call, or null when it sent none. */
export function serverMessage(error: unknown): string | null {
  const data = (error as ApiErrorShape)?.response?.data
  const details = validationDetails(data)
  const fields = details.length
    ? details.map(namedMessage).filter(Boolean).join(', ')
    : data?.errors?.map((e) => e.message || e.field).filter(Boolean).join(', ')
  return fields || data?.message || null
}

/** The `code` the server put on the reply (`reauth_required`, `cooling_period_active`, …). */
export function serverCode(error: unknown): string | null {
  const data = (error as ApiErrorShape)?.response?.data
  return data?.code ?? resolveApiError(error).code ?? null
}

export const httpStatus = (error: unknown): number | null => (error as ApiErrorShape)?.response?.status ?? null

/** The call needs the person's password / a fresh sign-in (SEC-13, NEW-35, NEW-38). */
export const isReauthChallenge = (error: unknown): boolean => {
  const code = serverCode(error)
  return code === 'reauth_required' || code === 'invalid_credentials'
}

const GENERIC_CODES = new Set(['forbidden', 'conflict', 'not_found', 'validation_error'])

/**
 * What to show when a call failed: the server's message when it sent one, the shared copy for
 * a known code that has no message, then the page's own specific fallback. Never a bare
 * "Failed to …"; a call that never reached the server says so.
 */
export function describeRequestError(
  error: unknown,
  fallback: string,
  /** Specific copy for a status the page knows how to explain (e.g. 403), used when the server sent no message. */
  byStatus: Partial<Record<number, string>> = {}
): string {
  const server = serverMessage(error)
  if (server) return server
  const err = error as ApiErrorShape
  if (!err?.response) {
    return 'Could not reach the server. Check your connection and try again.'
  }
  const status = err.response.status
  if (status !== undefined && byStatus[status]) return byStatus[status] as string
  const resolved = resolveApiError(error)
  if (resolved.code && !GENERIC_CODES.has(resolved.code) && resolved.message) return resolved.message
  return fallback
}

/**
 * The shared plain copy for a code the catalog knows (the same sentence the app shows), else
 * `describeRequestError`. For refusals whose server text is a developer sentence (P9b).
 */
export function plainRequestError(error: unknown, fallback: string): string {
  const code = serverCode(error)
  if (code && ERROR_COPY_FALLBACK[code]) return errorCopy(code, error)
  return describeRequestError(error, fallback)
}
