/**
 * NEW-431: formatCurrency hid paisa/cents. Intl treats PKR as a zero-decimal currency, so
 * 1500.55 read "Rs 1,501" and a payment of 1500.50 could not be told from 1501.
 */
import { describe, it, expect } from 'vitest'
import { formatCurrency } from '@/lib/utils'

const plain = (s: string) => s.replace(/ /g, ' ')

describe('formatCurrency', () => {
  it('shows a whole amount without decimals', () => {
    expect(plain(formatCurrency(5000))).toBe('Rs 5,000')
    expect(plain(formatCurrency('5000.00'))).toBe('Rs 5,000')
    expect(plain(formatCurrency(0))).toBe('Rs 0')
  })

  it('shows two decimals whenever there are paisa', () => {
    expect(plain(formatCurrency(1500.5))).toBe('Rs 1,500.50')
    expect(plain(formatCurrency(1500.55))).toBe('Rs 1,500.55')
    expect(plain(formatCurrency('1500.05'))).toBe('Rs 1,500.05')
    expect(plain(formatCurrency(0.99))).toBe('Rs 0.99')
  })

  it('does not let float noise add decimals', () => {
    expect(plain(formatCurrency(0.1 + 0.2))).toBe('Rs 0.30')
    expect(plain(formatCurrency(13599.999999999998))).toBe('Rs 13,600')
  })

  it('uses two decimals, not one, in other currencies', () => {
    expect(plain(formatCurrency(1500.5, 'USD'))).toBe('US$1,500.50')
    expect(plain(formatCurrency(6.99, 'USD'))).toBe('US$6.99')
    expect(plain(formatCurrency(1500, 'USD'))).toBe('US$1,500')
  })

  it('keeps negatives and missing values as before', () => {
    expect(plain(formatCurrency(-250.5))).toBe('-Rs 250.50')
    expect(plain(formatCurrency(null))).toBe('Rs 0')
    expect(plain(formatCurrency(undefined))).toBe('Rs 0')
    expect(plain(formatCurrency('abc'))).toBe('Rs 0')
    expect(plain(formatCurrency(NaN))).toBe('Rs 0')
  })

  it('falls back to a plain "CODE amount" for an unknown currency code', () => {
    expect(formatCurrency(1500.5, 'not-a-code')).toBe('not-a-code 1,500.50')
  })
})
