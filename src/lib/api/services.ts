import { isAxiosError } from 'axios'
import apiClient from './client'
import type { ApiResponse } from '@/types'
import { paymentsApi } from './payments'
import type { PriceLine } from '@/lib/pricing/types'

/**
 * NEW-433 (gymsera_be docs/changes/NEW-433.md): additional services. Paths are relative to /api/v1.
 * The server decides every price, tax line, discount, session balance and who may do what. Nothing here
 * adds, discounts, rounds or taxes: `lines[]` and `total` are shown as sent, and no tax row is shown when
 * `taxLine` is null. Services do not use plan audience.
 *
 * Routes the contract marks "Next" or that Agent A is still adding (the staff purchase list and detail)
 * live in `servicePurchasesApi` below: a 404 there means "not available yet", never an error screen.
 */

export const SERVICES_VIEW = 'services.view'
export const SERVICES_MANAGE = 'services.manage'
export const SERVICES_SELL = 'services.sell'
export const SERVICES_SESSIONS = 'services.sessions.manage'
export const SERVICES_CANCEL = 'services.cancel'
export const SERVICES_REPORTS = 'services.reports.view'

export type ServiceType = 'ONE_TIME' | 'PACKAGE' | 'RECURRING'
export type ServiceStatus = 'DRAFT' | 'ACTIVE' | 'INACTIVE'
export type ServiceVisibility = 'PUBLIC' | 'PRIVATE'
export type ServiceDurationType = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR'
export type SaleMethod = 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'ONLINE' | 'POS'
export type PurchaseStatus = 'PENDING' | 'ACTIVE' | 'FAILED' | 'CANCELLED' | 'EXPIRED'

/** `{allowed, reasonCode}` as every allowedActions entry of the contract (§4). */
export interface ServiceAction { allowed: boolean; reasonCode?: string | null }

export interface ServiceOption {
  id: string
  label: string
  durationType: ServiceDurationType | null
  durationValue: number | null
  /** Server text: "One-time", "3 months". */
  durationLabel?: string | null
  /** null unless a month-based option: the client never works out a per-month price. */
  effectiveMonthly?: number | string | null
  price: number | string
  currency: string
  sessionCount: number | null
  trainerId: string | null
  /** First name and last initial, from the server. */
  trainerName?: string | null
  status: ServiceStatus
  effectiveFrom?: string | null
  effectiveTo?: string | null
}

export interface ServiceActions {
  edit?: ServiceAction
  deactivate?: ServiceAction
  duplicate?: ServiceAction
  preview?: ServiceAction
}

export interface AdditionalService {
  id: string
  name: string
  description: string | null
  serviceType: ServiceType
  branchId: string
  status: ServiceStatus
  visibility: ServiceVisibility
  pricingOptions: ServiceOption[]
  allowedActions?: ServiceActions
}

export interface OptionBody {
  label: string
  durationType?: ServiceDurationType | null
  durationValue?: number | null
  price: number
  currency?: string
  sessionCount?: number | null
  trainerId?: string | null
  effectiveFrom?: string | null
  effectiveTo?: string | null
  status?: ServiceStatus
}

export interface ServiceCreateBody {
  branchId: string
  name: string
  description?: string
  serviceType: ServiceType
  visibility?: ServiceVisibility
  status?: 'DRAFT' | 'ACTIVE'
  options: Omit<OptionBody, 'status'>[]
}

export interface ServiceListParams { branchId: string; status?: ServiceStatus; page?: number; limit?: number }
export interface Pagination { page: number; limit: number; total: number }

/** The non-consuming quote (§2): lines as sent; `taxLine: null` means no tax row. */
export interface ServiceQuote {
  quoteId?: string
  expiresAt?: string
  service?: { id: string; name: string; serviceType: ServiceType }
  option?: { id: string; label: string; durationLabel?: string | null; effectiveMonthly?: number | string | null }
  quantity?: number
  currency?: string
  lines: PriceLine[]
  subtotal?: number | string
  discountTotal?: number | string
  taxLine?: PriceLine | null
  total: number | string
}

export interface PreviewParams { optionId: string; memberId?: string; quantity?: number }

export interface SaleBody {
  memberId: string
  serviceId: string
  optionId: string
  quantity?: number
  method: SaleMethod
  idempotencyKey: string
}

export interface InvoiceLine { id?: string; type: string; description: string; quantity?: number; unitAmount?: number | string; amount: number | string; currency?: string | null }

export interface ServiceInvoice {
  id: string
  invoiceNo: string
  invoiceType?: string
  status: string
  currency?: string | null
  subtotal?: number | string
  discountAmount?: number | string
  taxAmount?: number | string
  totalAmount: number | string
  lines?: InvoiceLine[]
}

export interface ServicePurchase {
  id: string
  userId: string
  branchId: string
  serviceId: string
  optionId: string
  trainerId?: string | null
  trainerName?: string | null
  status: PurchaseStatus
  amount: number | string
  currency: string
  periodStart?: string | null
  periodEnd?: string | null
  remainingSessions: number | null
  createdAt?: string
  /** Set by the staff list and detail routes (Planned in the contract). */
  serviceName?: string | null
  optionName?: string | null
  memberName?: string | null
  /** The quote the purchase came from: needed to record its payment. Not in the contract's purchase shape yet. */
  quoteId?: string | null
  paymentId?: string | null
  /** Staff detail: {view, recordPayment, useSession, restoreSession, cancel}. Services have no request tier. */
  allowedActions?: Partial<Record<'view' | 'recordPayment' | 'useSession' | 'restoreSession' | 'cancel', ServiceAction>>
}

export interface SaleResult {
  purchase: ServicePurchase
  quote?: ServiceQuote
  payment: { id: string; paymentFor: 'SERVICE'; amount: number | string; currency: string; method: string; status: string; businessDate?: string; collectedAt?: string } | null
  invoice: ServiceInvoice | null
  paymentRequired: boolean
}

export interface SessionResult { purchaseId: string; status: PurchaseStatus; remainingSessions: number | null; allowedActions?: { use: boolean; restore: boolean } }

export interface ReportParams { branchId: string; from: string; to: string; groupBy: 'service' | 'option' }
export interface ServiceReportRow { serviceId: string; serviceName: string; optionId?: string | null; optionName?: string | null; revenue: number | string; paymentCount: number; purchaseCount: number }
export interface ServiceReport {
  from: string
  to: string
  branchId: string
  currency: string
  groupBy: 'service' | 'option'
  totals: { revenue: number | string; paymentCount: number; purchaseCount: number }
  rows: ServiceReportRow[]
  unclassified: { revenue: number | string; paymentCount: number }
  unverified: { paymentCount: number; amount: number | string }
}

export const servicesApi = {
  list: async (params: ServiceListParams): Promise<ApiResponse<{ services: AdditionalService[]; pagination: Pagination }>> => {
    const { data } = await apiClient.get('/host/services', { params })
    return data
  },
  get: async (serviceId: string): Promise<ApiResponse<{ service: AdditionalService }>> => {
    const { data } = await apiClient.get(`/host/services/${serviceId}`)
    return data
  },
  create: async (body: ServiceCreateBody): Promise<ApiResponse<{ service: AdditionalService }>> => {
    const { data } = await apiClient.post('/host/services', body)
    return data
  },
  update: async (serviceId: string, body: { name?: string; description?: string; status?: ServiceStatus }): Promise<ApiResponse<{ service: AdditionalService }>> => {
    const { data } = await apiClient.patch(`/host/services/${serviceId}`, body)
    return data
  },
  addOption: async (serviceId: string, body: OptionBody): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.post(`/host/services/${serviceId}/options`, body)
    return data
  },
  updateOption: async (serviceId: string, optionId: string, body: Partial<OptionBody>): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.patch(`/host/services/${serviceId}/options/${optionId}`, body)
    return data
  },
  deactivateOption: async (serviceId: string, optionId: string, reason: string): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.post(`/host/services/${serviceId}/options/${optionId}/deactivate`, { reason })
    return data
  },
  /** Creates a DRAFT copy; the server never activates a duplicate identity. */
  duplicateOption: async (serviceId: string, optionId: string, body: { label?: string; price?: number; durationType?: ServiceDurationType; durationValue?: number; sessionCount?: number }): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.post(`/host/services/${serviceId}/options/${optionId}/duplicate`, body)
    return data
  },
  /** Read-only: creates no purchase, payment or invoice. */
  preview: async (serviceId: string, params: PreviewParams): Promise<ApiResponse<ServiceQuote>> => {
    const { data } = await apiClient.get(`/host/services/${serviceId}/pricing-preview`, { params })
    return data
  },

  /** Reception sale. `idempotencyKey` is in the body (contract §2); the caller keeps one key per attempt. */
  sell: async (body: SaleBody): Promise<ApiResponse<SaleResult>> => {
    const { data } = await apiClient.post('/host/services/purchases', body)
    return data
  },

  useSessions: async (purchaseId: string, body: { quantity?: number; reason?: string }): Promise<ApiResponse<SessionResult>> => {
    const { data } = await apiClient.post(`/host/services/purchases/${purchaseId}/sessions/use`, body)
    return data
  },
  restoreSessions: async (purchaseId: string, body: { quantity?: number; reason?: string }): Promise<ApiResponse<SessionResult>> => {
    const { data } = await apiClient.post(`/host/services/purchases/${purchaseId}/sessions/restore`, body)
    return data
  },
  cancelPurchase: async (purchaseId: string, reason: string): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.post(`/host/services/purchases/${purchaseId}/cancel`, { reason })
    return data
  },

  report: async (params: ReportParams): Promise<ApiResponse<ServiceReport>> => {
    const { data } = await apiClient.get('/host/reports/services', { params })
    return data
  },

  /**
   * Record the payment of a PENDING purchase through POST /payments. The amount is the purchase's own
   * (the quote's) amount, never an edited one; the server compares it with the quote and answers
   * `quote_amount_mismatch` if it differs.
   */
  recordPayment: (purchase: Pick<ServicePurchase, 'id' | 'userId' | 'branchId' | 'amount' | 'currency'> & { quoteId: string }, method: SaleMethod, idempotencyKey: string) =>
    paymentsApi.recordPayment({
      userId: purchase.userId, paymentFor: 'SERVICE', referenceEntityId: purchase.id, quoteId: purchase.quoteId,
      branchId: purchase.branchId, amount: Number(purchase.amount), method,
    }, idempotencyKey),
}

export interface PurchaseListParams { branchId?: string; memberId?: string; status?: PurchaseStatus; page?: number; limit?: number }

/** `null` data = the server has no such route yet (404). Callers show a clean "not available yet" state. */
export type Maybe<T> = { available: true; data: T } | { available: false }

const unavailableOn404 = async <T>(call: () => Promise<T>): Promise<Maybe<T>> => {
  try {
    return { available: true, data: await call() }
  } catch (err) {
    if (isAxiosError(err) ? err.response?.status === 404 : (err as { response?: { status?: number } })?.response?.status === 404) {
      const code = (err as { response?: { data?: { code?: string } } })?.response?.data?.code
      // A "not found" that names the purchase is a real answer for that id; a bare 404 is a missing route.
      if (code !== 'service_purchase_not_found') return { available: false }
    }
    throw err
  }
}

/**
 * The staff purchase list and detail: GET /host/services/purchases and /:purchaseId. Agent A is adding
 * them; until they exist the screens show an empty state. This is the only place that knows the paths.
 */
export const servicePurchasesApi = {
  list: (params: PurchaseListParams) =>
    unavailableOn404(async () => {
      const { data } = await apiClient.get<ApiResponse<{ purchases: ServicePurchase[]; pagination?: Pagination }>>('/host/services/purchases', { params })
      return data
    }),
  get: (purchaseId: string) =>
    unavailableOn404(async () => {
      const { data } = await apiClient.get<ApiResponse<{ purchase: ServicePurchase; invoice?: ServiceInvoice | null; payment?: SaleResult['payment'] }>>(`/host/services/purchases/${purchaseId}`)
      return data
    }),
}
