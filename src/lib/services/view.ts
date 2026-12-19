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

/** Words for the server's purchase history event types; an unknown type is shown as sent. */
export const SESSION_EVENT_LABEL: Record<string, string> = {
  SESSION_USED: 'Sessions used',
  SESSION_RESTORED: 'Sessions restored',
  PURCHASE_CREATED: 'Purchase created',
  PURCHASE_ACTIVATED: 'Purchase activated',
  PURCHASE_RENEWED: 'Purchase renewed',
  PURCHASE_CANCELLED: 'Purchase cancelled',
  PURCHASE_EXPIRED: 'Purchase expired',
  PAYMENT_REFUSED: 'Payment refused',
  EXPIRY_WARNING_SENT: 'Expiry reminder sent',
}
