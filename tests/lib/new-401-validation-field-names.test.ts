/**
 * NEW-401: a 422 `validation_error` showed "Some information you entered is invalid" (or "Validation
 * failed") and never said which field. The API names them in `error.details.errors[]`
 * (response.utils.js sendError). Without details the toast stays as it was.
 */
import { describe, it, expect } from 'vitest'
import { AxiosError, AxiosHeaders } from 'axios'
import apiClient from '@/lib/api/client'
import { resolveApiError, ERROR_COPY_FALLBACK } from '@/lib/api/error-copy'
import { describeRequestError, plainRequestError } from '@/lib/api/request-errors'

const GENERIC = ERROR_COPY_FALLBACK.validation_error.en

/** The server's envelope (gymsera_be src/utils/response.utils.js). */
const envelope = (errors?: Array<{ field?: string; message?: string }>) => ({
  success: false,
  message: 'Validation failed',
  code: 'validation_error',
  error: { code: 'validation_error', message: 'Validation failed', ...(errors && { details: { errors } }) },
  ...(errors && { errors, data: { errors } }),
})
const reply = (data: unknown) => ({ response: { status: 422, data } })
/** API contract A6 M3 (R-124): `error.details` is the list; `errors` and `data.errors` stay. */
const listEnvelope = (errors: Array<{ field?: string; message?: string }>) => ({
  ...envelope(errors),
  error: { code: 'validation_error', message: 'Validation failed', details: errors },
})
const TWO = [{ field: 'visitLimit', message: 'Invalid value' }, { field: 'branchId', message: 'Unknown field' }]

describe('NEW-401: validation toasts name the fields', () => {
  it('plainRequestError and resolveApiError add the field names to the shared sentence', () => {
    const wanted = `${GENERIC} Fields: Visit Limit, Branch.`
    expect(plainRequestError(reply(envelope(TWO)), 'x')).toBe(wanted)
    expect(resolveApiError(reply(envelope(TWO))).message).toBe(wanted)
  })

  it('reads error.details as the list itself too (A6 M3)', () => {
    expect(plainRequestError(reply(listEnvelope(TWO)), 'x')).toBe(`${GENERIC} Fields: Visit Limit, Branch.`)
    expect(describeRequestError(reply(listEnvelope(TWO)), 'x')).toBe('Visit Limit: Invalid value, Branch: Unknown field')
  })

  it('names each field once, and reads nested paths', () => {
    const errors = [{ field: 'packages[0].price' }, { field: 'packages[1].price' }, { field: 'freezeLimitDays' }, { field: 'freezeLimitDays' }]
    expect(plainRequestError(reply(envelope(errors)), 'x')).toBe(`${GENERIC} Fields: Packages Price, Freeze Limit Days.`)
  })

  it('describeRequestError puts the field name before a message that does not say it', () => {
    expect(describeRequestError(reply(envelope(TWO)), 'x')).toBe('Visit Limit: Invalid value, Branch: Unknown field')
    expect(describeRequestError(reply(envelope([{ field: 'amount', message: 'amount is required' }])), 'x')).toBe('amount is required')
  })

  it('keeps the old text without details, or without field names', () => {
    expect(plainRequestError(reply(envelope()), 'x')).toBe(GENERIC)
    expect(plainRequestError(reply(envelope([{ message: 'Something' }])), 'x')).toBe(GENERIC)
    expect(resolveApiError(reply(envelope())).message).toBe(GENERIC)
  })

  it('pages that print response.data.message get the names too (client interceptor)', async () => {
    const fail = (data: unknown) => apiClient.get('/x', {
      adapter: async (config) => {
        throw new AxiosError('422', 'ERR_BAD_REQUEST', config, null, { status: 422, statusText: '', headers: new AxiosHeaders(), config, data })
      },
    }).catch((e) => e.response.data.message)

    expect(await fail(envelope(TWO))).toBe('Validation failed: Visit Limit, Branch.')
    expect(await fail(envelope())).toBe('Validation failed')
    // A route's own sentence is not rewritten.
    expect(await fail({ ...envelope(TWO), message: 'Pick a later date' })).toBe('Pick a later date')
  })
})
