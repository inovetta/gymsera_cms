import type { PurchaseStatus, ServiceStatus, ServiceType } from '@/lib/api/services'

export const SERVICE_TYPE_LABEL: Record<ServiceType, string> = { ONE_TIME: 'One-time', PACKAGE: 'Package', RECURRING: 'Recurring' }
export const SERVICE_STATUS_LABEL: Record<ServiceStatus, string> = { DRAFT: 'Draft', ACTIVE: 'Active', INACTIVE: 'Inactive' }
export const PURCHASE_STATUS_LABEL: Record<PurchaseStatus, string> = { PENDING: 'Pending payment', ACTIVE: 'Active', FAILED: 'Failed', CANCELLED: 'Cancelled', EXPIRED: 'Expired' }
export const PAYMENT_STATE_LABEL: Record<string, string> = {
  PENDING: 'Waiting for payment', STAFF_COLLECTED: 'Collected, awaiting verification', COMPLETED: 'Paid and verified',
  FAILED: 'Failed', CANCELLED: 'Cancelled', REFUNDED: 'Refunded',
}
export const SALE_METHODS = [
  { value: 'CASH', label: 'Cash' }, { value: 'CARD', label: 'Card' }, { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'ONLINE', label: 'Online' }, { value: 'POS', label: 'POS' },
] as const

/** The option's title: its label, with the server's duration text (never worked out here). */
export const optionLine = (o: { label: string; durationLabel?: string | null; sessionCount?: number | null; trainerName?: string | null }): string =>
  [o.label, o.durationLabel, o.sessionCount ? `${o.sessionCount} sessions` : null, o.trainerName].filter(Boolean).join(' · ')
export const NOT_AVAILABLE_TITLE = 'Purchase list not available yet'
