import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { format, formatDistanceToNow } from 'date-fns'
import { toMinor } from '@/lib/money'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * NEW-431: an amount as the server sent it. Whole amounts have no decimals ("Rs 5,000"); any amount
 * with paisa/cents shows exactly two ("Rs 1,500.50"). `Intl` treats PKR as a zero-decimal currency,
 * so the old `minimumFractionDigits: 0` rounded 1500.55 to "Rs 1,501" and showed USD 1500.5 as "1,500.5".
 * The whole-or-not decision is made on integer minor units (lib/money), never on a float.
 */
export function formatCurrency(amount: number | string | null | undefined, currency = 'PKR') {
  const parsed = typeof amount === 'number' ? amount : parseFloat(String(amount))
  const value = isNaN(parsed) || !isFinite(parsed) ? 0 : parsed
  const minor = toMinor(value) ?? 0
  const digits = minor % 100 === 0 ? 0 : 2
  try {
    return new Intl.NumberFormat('en-PK', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(minor / 100)
  } catch (e) {
    return `${currency} ${(minor / 100).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
  }
}

export function formatDate(date: string | Date, pattern = 'MMM dd, yyyy') {
  // NEW-423b: a date without a time is that calendar day; new Date() would read it as UTC midnight.
  const day = typeof date === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null
  const d = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(date)
  if (isNaN(d.getTime())) return '—'
  return format(d, pattern)
}

export function formatRelativeTime(date: string | Date) {
  const d = new Date(date)
  if (isNaN(d.getTime())) return '—'
  return formatDistanceToNow(d, { addSuffix: true })
}

export function getInitials(name?: string | null) {
  if (!name) return '?'
  return name
    .split(' ')
    .map((n) => n[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

export function getStatusColor(status?: string | null): string {
  if (!status) return 'secondary'
  const map: Record<string, string> = {
    ACTIVE: 'success',
    APPROVED: 'success',
    COMPLETED: 'success',
    PAID: 'success',
    PENDING: 'warning',
    PENDING_REVIEW: 'warning',
    UNDER_REVIEW: 'warning',
    ISSUED: 'warning',
    FROZEN: 'warning',
    PENDING_DELETION: 'warning',
    DELETED: 'secondary',
    INACTIVE: 'secondary',
    CANCELLED: 'secondary',
    EXPIRED: 'secondary',
    REJECTED: 'destructive',
    SUSPENDED: 'destructive',
    FAILED: 'destructive',
    RECEIVED: 'warning',
    PROCESSED: 'success',
    IGNORED: 'secondary',
    OVERDUE: 'destructive',
  }
  return map[status] || 'secondary'
}

export function capitalize(str: string) {
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase()
}

export function formatDuration(durationType: string, durationValue: number) {
  const map: Record<string, string> = {
    DAILY: durationValue === 1 ? '1 Day' : `${durationValue} Days`,
    WEEKLY: durationValue === 1 ? '1 Week' : `${durationValue} Weeks`,
    MONTHLY: durationValue === 1 ? '1 Month' : `${durationValue} Months`,
    QUARTERLY: durationValue === 1 ? '1 Quarter' : `${durationValue} Quarters`,
    YEARLY: durationValue === 1 ? '1 Year' : `${durationValue} Years`,
  }
  return map[durationType] || `${durationValue} ${durationType}`
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
