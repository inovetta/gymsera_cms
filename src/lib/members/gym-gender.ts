import { httpStatus, serverCode } from '@/lib/api/request-errors'

/**
 * NEW-426: the gym's own record of a member's gender, kept on the gym's membership record
 * (`member_subscriptions.gym_gender`). It is not the member's profile gender and is never copied
 * from it. The server decides who may see or change it; the CMS only reads the server's flags.
 */

export type GymGender = 'MALE' | 'FEMALE'
/** What a picker holds: empty = not set. */
export type GymGenderChoice = GymGender | ''
export type GenderScope = 'BOTH' | 'MALE_ONLY' | 'FEMALE_ONLY'

export const GENDER_SCOPE_OPTIONS: { value: GenderScope; label: string }[] = [
  { value: 'BOTH', label: 'Both' },
  { value: 'MALE_ONLY', label: 'Male only' },
  { value: 'FEMALE_ONLY', label: 'Female only' },
]

export const GENDER_VIEW_PERMISSION = 'members.gender.view'
export const GENDER_MANAGE_PERMISSION = 'members.gender.manage'

export const GYM_GENDER_OPTIONS: { value: GymGender; label: string }[] = [
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
]

export const genderOptionsForScope = (scope: GenderScope = 'BOTH') =>
  GYM_GENDER_OPTIONS.filter((o) => scope === 'BOTH' || (scope === 'MALE_ONLY' ? o.value === 'MALE' : o.value === 'FEMALE'))

export const genderFilterOptionsForScope = (scope: GenderScope = 'BOTH') =>
  GENDER_FILTER_OPTIONS.filter((o) => o.value === 'all' || o.value === 'NOT_SET' || scope === 'BOTH' || o.value === scope.replace('_ONLY', ''))

export const genderInScope = (scope: GenderScope, gender: unknown): boolean =>
  !isGymGender(gender) || scope === 'BOTH' || (scope === 'MALE_ONLY' ? gender === 'MALE' : gender === 'FEMALE')

export const NOT_SET_LABEL = 'Not set'

/** Field label and the note that says whose record it is. */
export const GENDER_FIELD_LABEL = 'Gender'
export const GENDER_RECORD_NOTE = "Your gym's own record. A member with an app account also has a gender on that account, which is used for plan eligibility in the app and website."
export const GENDER_SUMMARY_NOTE = "Counted from your gym's own gender record, not from members' profiles."
/** Shown only when the API says `genderManagedByAccount` is exactly true (absent on an older server: nothing shows). */
export const LINKED_ACCOUNT_NOTE = 'This member has an app account. Their account gender decides which plans they can buy, in the app, the website and at the desk. The gym record only applies to members without an account.'

/**
 * Where the API puts the flag (gymsera_be feat/gender-managed-flag, 216733ce):
 * - GET /users/:id               -> data.user.profile.genderManagedByAccount   (`isAccountManagedProfile`)
 * - GET /host/branches/:b/members/lookup -> data.user.genderManagedByAccount   (`isAccountManaged`)
 * - GET /host/branches/:b/members rows   -> data.users[].genderManagedByAccount (`isAccountManaged`)
 * Only an exact `true` counts; absent, false, null or a string mean "no hint".
 */
export const isAccountManaged = (record: unknown): boolean =>
  !!record && typeof record === 'object' && (record as { genderManagedByAccount?: unknown }).genderManagedByAccount === true
export const isAccountManagedProfile = (user: unknown): boolean =>
  !!user && typeof user === 'object' && isAccountManaged((user as { profile?: unknown }).profile)

/** The Team screen's words for the two permissions (the server's label is the fallback). */
export const GENDER_PERMISSION_COPY: Record<string, { label: string; hint: string }> = {
  [GENDER_VIEW_PERMISSION]: {
    label: 'See member gender (gym record)',
    hint: "Shows the Gender column and the Male / Female / Not set counts. This is the gym's own record. A member with an app account also has a gender on that account, used for plan eligibility in the app and website.",
  },
  [GENDER_MANAGE_PERMISSION]: {
    label: 'Set or change member gender (gym record)',
    hint: "Set, change or clear Gender when adding a member, approving a request or editing a member. Changes only the gym's record, not the gender on the member's app account.",
  },
}

export const isGymGender = (value: unknown): value is GymGender => value === 'MALE' || value === 'FEMALE'

export const OTHER_GENDER_LABEL = 'Prefer not to say'

/**
 * "Male", "Female", "Prefer not to say" (the server can send OTHER in staff-visible fields) or "Not set".
 * OTHER is display-only: the gym record itself still accepts only MALE, FEMALE or null.
 */
export const genderLabel = (value: unknown): string =>
  value === 'OTHER' ? OTHER_GENDER_LABEL : GYM_GENDER_OPTIONS.find((o) => o.value === value)?.label ?? NOT_SET_LABEL

/** A picker's start value from the server's value. */
export const toChoice = (value: unknown): GymGenderChoice => (isGymGender(value) ? value : '')

/**
 * The body field for a create or an approval. Nothing is sent when the choice is empty, so the
 * request is exactly what it was before NEW-426 (and an older server gets nothing new).
 */
export const genderForCreate = (choice: GymGenderChoice | undefined, mayManage: boolean): { gymGender?: GymGender } =>
  mayManage && isGymGender(choice) ? { gymGender: choice } : {}

/** The body for an edit: an empty choice clears the record (null). */
export const genderForEdit = (choice: GymGenderChoice): { gymGender: GymGender | null } => ({
  gymGender: isGymGender(choice) ? choice : null,
})

/** The list filter: everyone, Male, Female, or Not set. */
export type GenderFilter = 'all' | GymGender | 'NOT_SET'

export const GENDER_FILTER_OPTIONS: { value: GenderFilter; label: string }[] = [
  { value: 'all', label: 'All genders' },
  { value: 'MALE', label: 'Male' },
  { value: 'FEMALE', label: 'Female' },
  { value: 'NOT_SET', label: NOT_SET_LABEL },
]

/** The list's `gymGender` query values (contract NEW-426). */
export const GENDER_FILTER_QUERY: Record<Exclude<GenderFilter, 'all'>, string> = {
  MALE: 'male',
  FEMALE: 'female',
  NOT_SET: 'unset',
}

export interface GenderSummary {
  male: number
  female: number
  notSet: number
  total: number
}

const count = (value: unknown): number | null => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
}

/**
 * The server's counts, or null when it sent none (an older server, or someone without
 * members.gender.view). Never computed from the rows on screen: the list is one page of many.
 */
export function readGenderSummary(source: unknown): GenderSummary | null {
  if (!source || typeof source !== 'object') return null
  const s = source as Record<string, unknown>
  const male = count(s.male)
  const female = count(s.female)
  const notSet = count(s.notSet)
  const total = count(s.total)
  if (male === null || female === null || notSet === null || total === null) return null
  return { male, female, notSet, total }
}

/** Who may do what with the field, from the server's flags. Null = the server does not offer it. */
export interface GenderAccess {
  view: boolean
  manage: boolean
}

const flag = (value: unknown): boolean | null => {
  if (typeof value === 'boolean') return value
  if (value && typeof value === 'object' && typeof (value as { allowed?: unknown }).allowed === 'boolean') {
    return (value as { allowed: boolean }).allowed
  }
  return null
}

/**
 * Reads the server's flags (contract NEW-426: `canViewGender` / `canEditGender`; also `{ view,
 * manage }` or allowedActions-style `{ allowed }` entries). Null when the server sent none: an
 * older server, and the screens stay as they were. View and manage are independent: someone with
 * manage only may set the field when adding or approving, but sees no value, column or count.
 */
export function readGenderAccess(source: unknown): GenderAccess | null {
  if (!source || typeof source !== 'object') return null
  const s = source as Record<string, unknown>
  const view = flag(s.canViewGender ?? s.view ?? s.canView ?? s.viewGymGender)
  const manage = flag(s.canEditGender ?? s.manage ?? s.canManage ?? s.manageGymGender ?? s.setGymGender)
  if (view === null && manage === null) return null
  return { view: view === true, manage: manage === true }
}

/** Scope is optional for old servers; null means the server did not send it. */
export function readGenderScope(source: unknown): GenderScope | null {
  if (!source || typeof source !== 'object') return null
  const s = source as Record<string, unknown>
  const raw = s.genderScope ?? s.gender_scope
  if (raw === undefined) return null
  return raw === 'MALE_ONLY' || raw === 'FEMALE_ONLY' || raw === 'BOTH' ? raw : 'BOTH'
}

export function genderScopeFrom(response: unknown): GenderScope {
  if (!response || typeof response !== 'object') return 'BOTH'
  const r = response as Record<string, unknown> & { data?: Record<string, unknown> }
  const holders = [r.callerCapabilities, r.data?.callerCapabilities, r.allowedActions, r.data?.allowedActions, r]
  for (const holder of holders) {
    const scope = readGenderScope(holder)
    if (scope) return scope
  }
  return 'BOTH'
}

export const NO_GENDER_ACCESS: GenderAccess = { view: false, manage: false }

/**
 * Plain words for the server's refusals of a gender change, or null when the refusal is about
 * something else. On a call that does more than gender (an approval, Add Member), a 403 is read as
 * a gender refusal only when the server says so; `genderOnly` is for the edit, where nothing else
 * is at stake.
 */
/** Codes in the shared validation envelope: error.details[].code (field gymGender), data.errors[] and errors[]. */
function detailCodes(error: unknown): string[] {
  const d = (error as { response?: { data?: { error?: { details?: unknown }; details?: unknown; errors?: unknown; data?: { errors?: unknown } } } })?.response?.data
  const lists = [d?.error?.details, d?.details, d?.data?.errors, d?.errors]
  return lists.flatMap((l) => (Array.isArray(l) ? l : [])).map((x) => (x as { code?: unknown })?.code).filter((c): c is string => typeof c === 'string')
}

export function genderErrorMessage(error: unknown, { genderOnly = false }: { genderOnly?: boolean } = {}): string | null {
  const code = serverCode(error)
  const status = httpStatus(error)
  if (code === 'gender_out_of_scope') return 'That gender is outside this staff member’s allowed scope.'
  if (status === 404 || code === 'not_found') return 'Member not found'
  if (code === 'invalid_gender' || detailCodes(error).includes('invalid_gender')) return 'Gender must be Male, Female or Not set. Choose one and try again.'
  if (code === 'reauth_required') return null
  if (code === 'permission_denied' || status === 403) {
    const data = (error as { response?: { data?: { message?: unknown; details?: unknown; permission?: unknown } } })?.response?.data
    const aboutGender = genderOnly || /gender/i.test(JSON.stringify([data?.message, data?.details, data?.permission]))
    if (aboutGender) return "You don't have permission to set a member's gender. Ask the owner for \"Set or change member gender\"."
  }
  return null
}

/** True when the server sent the field on this record (it leaves it out without members.gender.view). */
export const hasGenderField = (record: unknown): boolean =>
  !!record && typeof record === 'object' && Object.prototype.hasOwnProperty.call(record, 'gymGender')

const FLAG_KEYS = ['canViewGender', 'canEditGender', 'viewGymGender', 'manageGymGender', 'setGymGender']

/**
 * The server's gender flags on a response or record, if it sent any (contract NEW-426):
 * `callerCapabilities` on lists and creation responses, `allowedActions` on a request review,
 * or `canViewGender` / `canEditGender` on the record itself (a list row).
 */
export function serverGenderFlags(response: unknown): unknown {
  if (!response || typeof response !== 'object') return undefined
  const r = response as Record<string, unknown> & { data?: Record<string, unknown> }
  const holders = [r.callerCapabilities, r.data?.callerCapabilities, r.allowedActions, r.data?.allowedActions, r.meta, r]
  for (const holder of holders) {
    if (!holder || typeof holder !== 'object') continue
    const h = holder as Record<string, unknown>
    if (h.gymGender && typeof h.gymGender === 'object') return h.gymGender
    if (FLAG_KEYS.some((k) => k in h)) return h
  }
  return undefined
}

/** The server's flags on a response, or no access when it sent none (an older server). */
export const genderAccessFrom = (response: unknown): GenderAccess =>
  readGenderAccess(serverGenderFlags(response)) ?? NO_GENDER_ACCESS

/** One branch's gym record for a member, for the member detail page. */
export interface BranchGenderRecord {
  branchId: string
  branchName: string | null
  gymGender: GymGender | 'OTHER' | null
  access: GenderAccess
  scope?: GenderScope
}

const CLOSED = new Set(['CANCELLED', 'REJECTED', 'FAILED'])

/** The branches where the member has a membership that is not cancelled, rejected or failed. */
export function liveBranches(rows: Array<{ branchId: string; status?: string; branch?: { branchName?: string | null } | null }>): { branchId: string; branchName: string | null }[] {
  const seen = new Map<string, string | null>()
  for (const row of rows) {
    if (!row.branchId || CLOSED.has(String(row.status)) || seen.has(row.branchId)) continue
    seen.set(row.branchId, row.branch?.branchName ?? null)
  }
  return Array.from(seen, ([branchId, branchName]) => ({ branchId, branchName }))
}

/**
 * The member's record at one branch from that branch's member list row (`?branchId=&q=`), with the
 * row's own flags. Null when the row is missing or carries no flags (an older server).
 */
export function branchGenderRecord(
  branch: { branchId: string; branchName: string | null },
  row: unknown
): BranchGenderRecord | null {
  const flags = readGenderAccess(serverGenderFlags(row))
  if (!flags) return null
  const value = (row as { gymGender?: unknown }).gymGender
  // OTHER ("Prefer not to say") is shown, never written: the record's own picker has no OTHER.
  return { ...branch, gymGender: flags.view && (isGymGender(value) || value === 'OTHER') ? (value as GymGender | 'OTHER') : null, access: flags }
}
