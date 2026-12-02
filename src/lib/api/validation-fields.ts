/**
 * NEW-401: the fields a 422 `validation_error` names, from `error.details.errors[]`
 * (gymsera_be response.utils.js `sendError`). Empty when the server sent no details.
 */
export interface FieldError {
  field?: string
  message?: string
}

export function validationDetails(data: unknown): FieldError[] {
  const body = data as { code?: string; error?: { code?: string; details?: { errors?: FieldError[] } } } | undefined
  if ((body?.error?.code ?? body?.code) !== 'validation_error') return []
  const errors = body?.error?.details?.errors
  return Array.isArray(errors) ? errors : []
}

/** `visitLimit` → "Visit Limit", `branchId` → "Branch", `packages[0].price` → "Packages Price". */
export function fieldLabel(path: string): string {
  return path
    .split(/[.\[\]]+/)
    .filter((part) => part && !/^(\d+|\*)$/.test(part))
    .map((part) => part.replace(/Id$/, ''))
    .join(' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
}

/** The named fields, once each; '' when there are none. */
export function validationFieldNames(data: unknown): string {
  const labels = validationDetails(data).map((e) => (e.field ? fieldLabel(e.field) : '')).filter(Boolean)
  return Array.from(new Set(labels)).join(', ')
}
