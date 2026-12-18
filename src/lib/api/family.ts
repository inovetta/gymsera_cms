import type { AxiosResponse } from 'axios'
import apiClient from './client'
import type { ApiResponse } from '@/types'
import type { Concession, DurationUnit, PriceLine } from '@/lib/pricing/types'

/**
 * NEW-434 (gymsera_be docs/changes/NEW-434.md): family membership. Paths are relative to /api/v1.
 * The server decides every price, proration, delta, capacity, audience check and who may do what. Nothing here
 * adds, divides, prorates or rounds money: `lines[]`, `amountDelta` and `total` are shown as sent.
 *
 * Every family route is Implemented (ec1c03c) and called directly: a 404 is a real answer for that id, never "not available yet".
 */

export const FAMILY_VIEW = 'family.view'
export const FAMILY_MANAGE = 'family.manage'
export const FAMILY_REPORTS = 'family.reports.view'
export const MEMBERS_CREATE = 'members.create'
export const MEMBERS_PII = 'members.pii.view'

export type FamilyPricingMethod = 'PERCENT_BY_SIZE' | 'FIXED_PACKAGE_BY_SIZE_AND_DURATION' | 'PRIMARY_PLUS_PER_ADDITIONAL'
export type FamilyPlanStatus = 'DRAFT' | 'ACTIVE' | 'INACTIVE'
export type FamilyStatus = 'PENDING' | 'ACTIVE' | 'FROZEN' | 'EXPIRED' | 'CANCELLED'
export type SlotState = 'INVITED' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'DESK_CONSENTED' | 'NEEDS_DESK_COMPLETION' | 'ACTIVE' | 'REMOVED' | 'REPLACED'

export interface PercentRule { minMembers: number; maxMembers: number; percent: number }
export interface FixedRule { memberCount: number; durationUnit: DurationUnit; durationValue: number; amount: number }
export interface PrimaryPlusRule { durationUnit: DurationUnit; durationValue: number; primaryAmount: number; perAdditionalAmount: number }
export type FamilyPricingRule = PercentRule | FixedRule | PrimaryPlusRule

/** `{allowed, reasonCode}` as every allowedActions entry of the contract (§7). */
export interface FamilyAction { allowed: boolean; reasonCode?: string | null }
export type FamilyActionKey = 'invite' | 'add' | 'remove' | 'replace' | 'freeze' | 'activate' | 'renew' | 'qr' | 'regenerateQr' | 'printCard' | 'cancel' | 'refund'
export type FamilyActions = Partial<Record<FamilyActionKey, FamilyAction>>

export interface FamilyPlan {
  id: string
  branchId: string
  name: string
  pricingOptionId: string
  pricingMethod: FamilyPricingMethod
  pricingRules: FamilyPricingRule[]
  capacity: number
  minMembers?: number | null
  maxMembers?: number | null
  allowUnderfilledActivation?: boolean
  status: FamilyPlanStatus
}

export interface FamilyPlanBody {
  branchId?: string
  name: string
  pricingOptionId: string
  pricingMethod: FamilyPricingMethod
  pricingRules: FamilyPricingRule[]
  capacity: number
  minMembers?: number
  maxMembers?: number
  allowUnderfilledActivation?: boolean
  status?: FamilyPlanStatus
}

export interface FamilyActivation { requiredMembers: number; minimumMembers: number; maximumMembers: number; filledMembers: number; canActivate?: boolean; status?: string; paymentVerified?: boolean }

export interface FamilyQuoteLine extends PriceLine { memberId?: string; memberName?: string; slotNumber?: number }

/** Decided with the owner: every allowedActions entry is a `{allowed, reasonCode}` object. */
export type QuoteAction = FamilyAction

export interface FamilyQuote {
  quoteId: string
  expiresAt: string
  branchId?: string
  familyPlanId?: string
  pricingOptionId?: string
  currency?: string
  durationLabel?: string | null
  effectiveMonthly?: number | string | null
  joiningFeeIncluded?: boolean
  lines: FamilyQuoteLine[]
  subtotal?: number | string
  discountTotal?: number | string
  taxLine?: PriceLine | null
  total: number | string
  period?: { startDate?: string; endDate?: string } | null
  memberCount?: number
  activation?: FamilyActivation
  /** Present when a staff quote reuses a draft: send it back on the next quote. */
  familyId?: string
  allowedActions?: { apply?: QuoteAction; request?: QuoteAction }
}

export type Identity = 'EXISTING_USER' | 'CONTACTLESS'
export type Relationship = 'SPOUSE' | 'CHILD' | 'PARENT' | 'SIBLING' | 'OTHER'
export interface ContactlessMember { fullName: string; dateOfBirth?: string; gender?: 'MALE' | 'FEMALE'; noContact: true }
export interface DeskConsent { confirmed: true; note: string }
export interface StaffQuoteMember {
  slotNumber: number
  identityType: Identity
  email?: string
  contactlessMember?: ContactlessMember
  relationship: Relationship
  deskConsent?: DeskConsent
}
export interface StaffQuoteBody {
  /** The draft a first quote created (from the 409 `error.details.familyId`): sent on every re-quote so no second invitation is made. */
  familyId?: string
  familyPlanId: string
  pricingOptionId: string
  branchId: string
  primaryMemberId: string
  members: StaffQuoteMember[]
  concession?: Concession
  /** Needs payments.waive_joining_fee, waiveJoiningFee:true and a 10-500 character waiverReason (contract 99a5c13). */
  waiveJoiningFee?: boolean
  waiverReason?: string
}

export interface FamilySlot { slotNumber: number; state: SlotState | string }

/** Roster member as decided with the owner (37ab843): no contact fields at all. */
export interface FamilyMemberRow {
  familyMemberId: string
  slotNumber?: number
  displayName?: string | null
  relationship?: Relationship | string | null
  /** The slot: INVITED, ACCEPTED, DESK_CONSENTED, ACTIVE, ... */
  state: SlotState | string
  /** The person's own membership status. */
  status?: string | null
  memberSubscriptionId?: string | null
  branchId?: string
  allowedActions?: FamilyActions
}

/** Roster family as decided with the owner (37ab843). `state` is the group state. */
export interface FamilySummary {
  id: string
  state: FamilyStatus | string
  familyPlanId?: string | null
  planName?: string | null
  pricingOptionId?: string | null
  primaryUserId?: string | null
  /** Payer name on list rows; the server omits or redacts it without members.pii.view. */
  primaryName?: string | null
  primarySubscriptionId?: string | null
  paymentId?: string | null
  invoiceId?: string | null
  memberCount?: number
  branchId: string
  createdAt?: string
  allowedActions?: FamilyActions
}

export interface CheckoutResult {
  family?: FamilySummary
  subscriptions?: { familyMemberId: string; memberSubscriptionId: string; userId?: string; status: string; qrReady?: boolean }[]
  payment?: { id: string; amount?: number | string; currency?: string; status?: string; method?: string } | null
  invoice?: { id: string; invoiceNo?: string; lines?: PriceLine[]; totalAmount?: number | string; currency?: string } | null
  activation?: FamilyActivation
  paymentRequired?: boolean
}

export interface ChangePreview {
  quoteId?: string
  expiresAt?: string
  member?: { displayName?: string | null } | null
  oldMember?: { displayName?: string | null } | null
  replacement?: { displayName?: string | null } | null
  period?: { startDate?: string; endDate?: string } | null
  lines: FamilyQuoteLine[]
  amountDelta: number | string
  total?: number | string
  currency?: string
  refundPolicy?: string | { summary?: string; automaticRefund?: boolean; path?: string; paymentId?: string } | null
  allowedActions?: Record<string, QuoteAction>
}

/** `POST .../members/contactless` (201): the prepared desk slot. */
export interface PreparedSlot { familyMemberId: string; memberId: string; slotNumber: number; state: SlotState | string }

/** `POST .../members/add` (200): the new person's subscription and, when money is due, the payment and invoice. */
export interface AddMemberResult {
  familyId?: string
  familyMemberId?: string
  memberSubscription?: { id: string; status: string; startDate?: string; endDate?: string }
  payment?: { id?: string; amount?: number | string; currency?: string; status?: string; method?: string } | null
  invoice?: { id?: string; invoiceNo?: string; totalAmount?: number | string } | null
  state?: SlotState | string
  bankInstructions?: Record<string, string>
}

export interface CompleteDeskIdentityBody {
  identity: { memberCode: string }
  deskConsent: { method: 'IN_PERSON'; scope: 'FAMILY_MEMBERSHIP'; textVersion: string; evidenceReference?: string }
  fingerprintEnrollmentRequested: boolean
}
export interface CompleteDeskIdentityResult {
  familyId: string; familyMemberId: string; memberId: string; slotNumber: number; state: string; replayed?: boolean
  fingerprintEnrollment?: { requested: boolean; separateBiometricConsentRequired: boolean; templateWritten: boolean }
}

export interface PrintCard {
  memberId: string
  memberName?: string | null
  deskCode?: string | null
  branchName?: string
  planName?: string
  validUntil?: string
  generatedAt?: string
}

export interface FamilyRefundQuote {
  subscriptionId?: string
  refundsAllowed?: boolean
  eligible?: boolean
  reasonCode?: string | null
  reason?: string | null
  paymentId?: string | null
  method?: string | null
  currency?: string
  paymentAmount?: number | string
  remainingRefundable?: number | string
  windowEndsAt?: string | null
  unusedDays?: number
  suggestedAmount?: number | string
  refundTier?: string | null
}

export interface FamilyReportRow {
  key: string
  label: string
  familySubscriptions: number
  memberCount: number
  paymentCount: number
  collectedAmount: number | string
  pendingAmount: number | string
}

export interface FamilyReport {
  familySubscriptions: number
  memberCount: number
  paymentCount: number
  collectedAmount: number | string
  pendingAmount: number | string
  rows?: FamilyReportRow[]
}

export interface Pagination { page: number; limit: number; total: number }


type NotReadyBody = { slots?: unknown; familyId?: unknown; details?: { slots?: unknown; familyId?: unknown }; error?: { slots?: unknown; familyId?: unknown; details?: { slots?: unknown; familyId?: unknown } } }
const notReadyBody = (error: unknown) => (error as { response?: { data?: NotReadyBody } })?.response?.data
const notReadyField = (error: unknown, key: 'slots' | 'familyId'): unknown => {
  const d = notReadyBody(error)
  // Decided with the owner: `error.details:{familyId,slots}`. The older top-level and `details` spots are still read.
  return d?.error?.details?.[key] ?? d?.details?.[key] ?? d?.error?.[key] ?? d?.[key]
}

/** The slots a 409 `family_members_not_ready` lists. */
export function readNotReadySlots(error: unknown): FamilySlot[] {
  const slots = notReadyField(error, 'slots')
  return Array.isArray(slots) ? (slots as FamilySlot[]) : []
}

/** The draft the 409 names: send it back as `familyId` on the next staff quote. */
export function readNotReadyFamilyId(error: unknown): string | null {
  const id = notReadyField(error, 'familyId')
  return typeof id === 'string' && id ? id : null
}

const get = async <T>(url: string, params?: Record<string, unknown>) => (await apiClient.get<ApiResponse<T>>(url, { params })).data
const post = async <T>(url: string, body?: unknown) => (await apiClient.post<ApiResponse<T>>(url, body ?? {})).data

export const familyApi = {
  // --- plans (§2)
  /** `forSale` is the desk picker: allowed with members.create or family.view. */
  listPlans: (params: { branchId?: string; status?: FamilyPlanStatus; forSale?: boolean }) =>
    get<{ plans: FamilyPlan[] }>('/host/family-plans', params),
  getPlan: (planId: string) =>
    get<{ plan: FamilyPlan & { allowedActions?: FamilyActions }; pricingOptions?: { id: string; durationLabel?: string | null; displayName?: string | null }[]; branch?: { id: string; name: string } }>(`/host/family-plans/${planId}`),
  createPlan: (body: FamilyPlanBody) => post<{ plan: FamilyPlan; allowedActions?: FamilyActions }>('/host/family-plans', body),
  updatePlan: async (planId: string, body: Partial<Omit<FamilyPlanBody, 'branchId'>>) =>
    (await apiClient.patch<ApiResponse<{ plan: FamilyPlan; allowedActions?: FamilyActions }>>(`/host/family-plans/${planId}`, body)).data,

  // --- reception sale (§3)
  staffQuote: (body: StaffQuoteBody) => post<FamilyQuote>('/host/families/staff/quote', body),
  /** Direct tier: applies the quote. Optional collection fields only when staff took the money. */
  staffApply: (body: { quoteId: string; idempotencyKey: string; paymentCollected?: boolean; collectionMethod?: 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'ONLINE' | 'POS' }) =>
    post<CheckoutResult>('/host/families/staff', body),
  /** Request tier: the existing generic action envelope, 202 PENDING or 200 EXECUTED. */
  requestCreate: (branchId: string, familyQuoteId: string, idempotencyKey: string): Promise<AxiosResponse> =>
    apiClient.post('/actions/members.create', { branchId, payload: { familyQuoteId }, idempotencyKey }),

  // --- roster (§4)
  // Implemented at 99a5c13: real calls, no "not available yet" fallback.
  listFamilies: (params: { branchId?: string; status?: string; page?: number; limit?: number }) =>
    get<{ families: FamilySummary[]; pagination?: Pagination }>('/host/families', params),
  getFamily: (familyId: string) =>
    get<{ family: FamilySummary; members: FamilyMemberRow[]; allowedActions?: FamilyActions }>(`/host/families/${familyId}`),

  // --- add / remove / replace (§5)
  /** Implemented at c51fa82. Never a user id: an existing person is found by verified `email` and must have accepted the slot's invitation. */
  contactless: (familyId: string, body: { slotNumber: number; relationship: Relationship; contactlessMember: ContactlessMember; deskConsent: DeskConsent }) =>
    post<PreparedSlot>(`/host/families/${familyId}/members/contactless`, body),
  /** Request tier of a desk member: `POST /actions/members.create` (202 `{status:"PENDING",requestId}`; 200 `{status:"EXECUTED",requestId:null,result}` when direct). `familyDraftId` is the family id. */
  requestContactless: (branchId: string, familyId: string, body: { slotNumber: number; relationship: Relationship; contactlessMember: ContactlessMember; deskConsent: DeskConsent }, idempotencyKey: string): Promise<AxiosResponse> =>
    apiClient.post('/actions/members.create', {
      branchId,
      payload: { familyDraftId: familyId, slotNumber: body.slotNumber, relationship: body.relationship, ...body.contactlessMember, deskConsent: body.deskConsent },
      idempotencyKey,
    }),
  addQuote: (familyId: string, body: { identityType: Identity; slotNumber: number; email?: string; contactlessMember?: ContactlessMember; relationship: Relationship; deskConsent?: DeskConsent }) =>
    post<ChangePreview>(`/host/families/${familyId}/members/add-quote`, body),
  /** Request tier of an add: `POST /actions/members.create` with `familyMemberAddQuoteId`; 202 PENDING, or 200 EXECUTED when the tier is direct. */
  requestAdd: (branchId: string, familyMemberAddQuoteId: string, idempotencyKey: string): Promise<AxiosResponse> =>
    apiClient.post('/actions/members.create', { branchId, payload: { familyMemberAddQuoteId }, idempotencyKey }),
  /** Direct add answers 200 `AddMemberResult`. remove and replace answer 200, or 202 `{status:"PENDING",requestId}` on a request tier: the whole response is returned. */
  add: (familyId: string, body: { quoteId: string; idempotencyKey: string }): Promise<AxiosResponse> => apiClient.post(`/host/families/${familyId}/members/add`, body),
  removePreview: (familyId: string, memberId: string) => post<ChangePreview>(`/host/families/${familyId}/members/${memberId}/remove-preview`),
  remove: (familyId: string, memberId: string, body: { reason: string; idempotencyKey: string }): Promise<AxiosResponse> => apiClient.post(`/host/families/${familyId}/members/${memberId}/remove`, body),
  replacePreview: (familyId: string, memberId: string, body: { replacement: { identityType: Identity; email?: string; contactlessMember?: { memberCode: string } }; relationship: Relationship }) =>
    post<ChangePreview>(`/host/families/${familyId}/members/${memberId}/replace-preview`, body),
  replace: (familyId: string, memberId: string, body: { quoteId: string; reason: string; idempotencyKey: string }): Promise<AxiosResponse> => apiClient.post(`/host/families/${familyId}/members/${memberId}/replace`, body),

  // --- card, renewal, freeze, cancel, refund (§5)
  printCard: (familyId: string, memberId: string) => get<PrintCard>(`/host/families/${familyId}/members/${memberId}/print-card`),
  renewQuote: (familyId: string, pricingOptionId: string) => post<FamilyQuote>(`/host/families/${familyId}/renew-quote`, { pricingOptionId }),
  renew: (familyId: string, body: { quoteId: string; idempotencyKey: string }): Promise<AxiosResponse> => apiClient.post(`/host/families/${familyId}/renew`, body),
  /** Request tier of a renewal: POST /actions/subscriptions.create (§5). */
  requestRenew: (branchId: string, payload: { subscriptionId: string; familySubscriptionId: string; quoteId: string }, idempotencyKey: string): Promise<AxiosResponse> =>
    apiClient.post('/actions/subscriptions.create', { branchId, payload, idempotencyKey }),
  /** Request tier of a replace: `POST /actions/members.create`; 202 PENDING, or 200 EXECUTED when direct. */
  requestReplace: (branchId: string, familyMemberReplaceQuoteId: string, reason: string, idempotencyKey: string): Promise<AxiosResponse> =>
    apiClient.post('/actions/members.create', { branchId, payload: { familyMemberReplaceQuoteId, reason }, idempotencyKey }),
  /** Request tier of a freeze: the ordinary `subscriptions.pause` action with the family context. */
  requestFreeze: (branchId: string, p: { subscriptionId: string; familySubscriptionId: string; familyMemberId: string; freezeFrom: string; freezeTo: string; reason: string }, idempotencyKey: string): Promise<AxiosResponse> =>
    apiClient.post('/actions/subscriptions.pause', { branchId, payload: p, idempotencyKey }),
  completeDeskIdentity: (familyId: string, memberId: string, body: CompleteDeskIdentityBody) =>
    post<CompleteDeskIdentityResult>(`/host/families/${familyId}/members/${memberId}/complete-desk-identity`, body),
  /** Freeze and cancel follow the person's existing request/approval tier: the whole response is returned, a 202 is "sent for approval". */
  freeze: (familyId: string, memberId: string, body: { freezeFrom: string; freezeTo: string; reason: string }): Promise<AxiosResponse> => apiClient.post(`/host/families/${familyId}/members/${memberId}/freeze`, body),
  cancel: (familyId: string, body: { reason: string }): Promise<AxiosResponse> => apiClient.post(`/host/families/${familyId}/cancel`, body),
  refundQuote: (familyId: string) => get<FamilyRefundQuote>(`/host/families/${familyId}/refund-quote`),

  // --- report (§6)
  report: (params: { branchId: string; from: string; to: string; groupBy: 'plan' | 'status' }) =>
    get<FamilyReport>('/host/reports/families', params),
}
