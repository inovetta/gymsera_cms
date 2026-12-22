import { describe, it, expect, vi, afterEach } from 'vitest'
import apiClient from '@/lib/api/client'
import { organizationsApi } from '@/lib/api/organizations'
import { withClearPermissionCopy } from '@/lib/api/team'
import {
  GENDER_MANAGE_PERMISSION,
  GENDER_VIEW_PERMISSION,
  genderErrorMessage,
  genderForCreate,
  genderForEdit,
  genderLabel,
  branchGenderRecord,
  genderAccessFrom,
  liveBranches,
  readGenderAccess,
  readGenderSummary,
  serverGenderFlags,
  toChoice,
} from '@/lib/members/gym-gender'

/** NEW-426: the gym's own record of a member's gender (rules shared by every screen). */
afterEach(() => vi.restoreAllMocks())

const apiError = (status: number, code?: string, message = 'server text') => ({ response: { status, data: { success: false, message, code } } })

describe('NEW-426 values and request bodies', () => {
  it('labels Male, Female and Not set', () => {
    expect(genderLabel('MALE')).toBe('Male')
    expect(genderLabel('FEMALE')).toBe('Female')
    expect(genderLabel(null)).toBe('Not set')
    expect(genderLabel(undefined)).toBe('Not set')
    expect(genderLabel('OTHER')).toBe('Prefer not to say')
    expect(genderLabel('other')).toBe('Not set')
    expect(genderLabel('')).toBe('Not set')
    expect(toChoice('FEMALE')).toBe('FEMALE')
    expect(toChoice(null)).toBe('')
  })

  it('create / approval: sends gymGender only when chosen and allowed', () => {
    expect(genderForCreate('MALE', true)).toEqual({ gymGender: 'MALE' })
    expect(genderForCreate('', true)).toEqual({})
    expect(genderForCreate(undefined, true)).toEqual({})
    expect(genderForCreate('FEMALE', false)).toEqual({})
  })

  it('edit: an empty choice clears the record (null)', () => {
    expect(genderForEdit('FEMALE')).toEqual({ gymGender: 'FEMALE' })
    expect(genderForEdit('')).toEqual({ gymGender: null })
  })
})

describe('NEW-426 server counts', () => {
  it('reads the four counts, or nothing when any is missing', () => {
    expect(readGenderSummary({ male: 3, female: 2, notSet: 1, total: 6 })).toEqual({ male: 3, female: 2, notSet: 1, total: 6 })
    expect(readGenderSummary({ male: '3', female: '2', notSet: '0', total: '5' })).toEqual({ male: 3, female: 2, notSet: 0, total: 5 })
    expect(readGenderSummary({})).toBeNull()
    expect(readGenderSummary({ male: 3, female: 2, notSet: 1 })).toBeNull()
    expect(readGenderSummary({ male: -1, female: 2, notSet: 1, total: 2 })).toBeNull()
    expect(readGenderSummary(undefined)).toBeNull()
  })
})

describe('NEW-426 who sees and edits (only the server flags)', () => {
  it('reads canViewGender / canEditGender; view and manage are independent', () => {
    expect(readGenderAccess({ canViewGender: true, canEditGender: true })).toEqual({ view: true, manage: true })
    expect(readGenderAccess({ canViewGender: true, canEditGender: false })).toEqual({ view: true, manage: false })
    // A custom role with manage only: may set it on create / approval, sees nothing.
    expect(readGenderAccess({ canViewGender: false, canEditGender: true })).toEqual({ view: false, manage: true })
    expect(readGenderAccess({ canViewGender: false, canEditGender: false })).toEqual({ view: false, manage: false })
    expect(readGenderAccess({ viewGymGender: { allowed: true }, manageGymGender: { allowed: false } })).toEqual({ view: true, manage: false })
    expect(readGenderAccess({})).toBeNull()
    expect(readGenderAccess(null)).toBeNull()
  })

  it('finds them on a list (callerCapabilities), a request review (allowedActions) and a row', () => {
    expect(genderAccessFrom({ members: [], callerCapabilities: { canViewGender: true, canEditGender: false } })).toEqual({ view: true, manage: false })
    expect(genderAccessFrom({ success: true, data: { callerCapabilities: { canViewGender: false, canEditGender: true } } })).toEqual({ view: false, manage: true })
    expect(genderAccessFrom({ subscription: {}, allowedActions: { verify: { allowed: true }, canViewGender: true, canEditGender: true } })).toEqual({ view: true, manage: true })
    expect(genderAccessFrom({ id: 'u1', gymGender: 'MALE', canViewGender: true, canEditGender: false })).toEqual({ view: true, manage: false })
  })

  it('an older server (no flags) gets nothing new, whatever the permission list says', () => {
    expect(serverGenderFlags({ subscription: {}, allowedActions: { verify: { allowed: true } } })).toBeUndefined()
    expect(serverGenderFlags({ members: [{ id: 'u1' }] })).toBeUndefined()
    expect(genderAccessFrom({ members: [] })).toEqual({ view: false, manage: false })
    expect(genderAccessFrom(undefined)).toEqual({ view: false, manage: false })
  })
})

describe('NEW-426 refusals in plain words', () => {
  it('422 validation_error with invalid_gender in error.details (the real server shape)', () => {
    const err = { response: { status: 422, data: { code: 'validation_error', error: { code: 'validation_error', details: [{ field: 'gymGender', code: 'invalid_gender' }] } } } }
    expect(genderErrorMessage(err)).toMatch(/Male, Female or Not set/)
    const other = { response: { status: 422, data: { code: 'validation_error', error: { details: [{ field: 'email', code: 'invalid_email' }] } } } }
    expect(genderErrorMessage(other)).toBeNull()
  })

  it('422 invalid_gender', () => {
    expect(genderErrorMessage(apiError(422, 'invalid_gender'))).toMatch(/Male, Female or Not set/)
  })

  it('403 on the edit is always about gender', () => {
    expect(genderErrorMessage(apiError(403, 'permission_denied'), { genderOnly: true })).toMatch(/permission to set a member's gender/)
    expect(genderErrorMessage(apiError(403), { genderOnly: true })).toMatch(/permission to set a member's gender/)
  })

  it('403 on an approval is about gender only when the server says so', () => {
    expect(genderErrorMessage(apiError(403, 'permission_denied', 'You do not have permission to verify payments'))).toBeNull()
    expect(genderErrorMessage(apiError(403, 'permission_denied', 'You may not set member gender'))).toMatch(/gender/)
    expect(genderErrorMessage(apiError(403, 'reauth_required'), { genderOnly: true })).toBeNull()
    expect(genderErrorMessage(apiError(409, 'conflict'))).toBeNull()
  })
})

describe('NEW-426 per-branch record on the member page', () => {
  it('lists each branch with a live membership once', () => {
    expect(liveBranches([
      { branchId: 'b1', status: 'EXPIRED', branch: { branchName: 'Uptown' } },
      { branchId: 'b1', status: 'ACTIVE', branch: { branchName: 'Uptown' } },
      { branchId: 'b2', status: 'CANCELLED', branch: { branchName: 'Downtown' } },
      { branchId: 'b3', status: 'PENDING', branch: { branchName: 'Mall' } },
    ])).toEqual([{ branchId: 'b1', branchName: 'Uptown' }, { branchId: 'b3', branchName: 'Mall' }])
  })

  it("reads the branch row's value and its own flags; nothing from an older server's row", () => {
    const b = { branchId: 'b1', branchName: 'Uptown' }
    expect(branchGenderRecord(b, { id: 'u1', gymGender: 'FEMALE', canViewGender: true, canEditGender: true }))
      .toEqual({ ...b, gymGender: 'FEMALE', access: { view: true, manage: true } })
    expect(branchGenderRecord(b, { id: 'u1', gymGender: null, canViewGender: true, canEditGender: false }))
      .toEqual({ ...b, gymGender: null, access: { view: true, manage: false } })
    expect(branchGenderRecord(b, { id: 'u1', canViewGender: false, canEditGender: true }))
      .toEqual({ ...b, gymGender: null, access: { view: false, manage: true } })
    expect(branchGenderRecord(b, { id: 'u1' })).toBeNull()
    expect(branchGenderRecord(b, undefined)).toBeNull()
  })
})

describe('NEW-426 API calls', () => {
  it('list filter: male | female | unset; All sends nothing', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: { members: [] } } } as never)
    await organizationsApi.getMembers({ gymGender: 'NOT_SET', page: 1 })
    expect(get).toHaveBeenLastCalledWith('/organizations/me/members', { params: { gymGender: 'unset', page: 1 } })
    await organizationsApi.getMembers({ gymGender: 'FEMALE' })
    expect(get).toHaveBeenLastCalledWith('/organizations/me/members', { params: { gymGender: 'female' } })
    await organizationsApi.getMembers({ gymGender: 'MALE' })
    expect(get).toHaveBeenLastCalledWith('/organizations/me/members', { params: { gymGender: 'male' } })
    await organizationsApi.getMembers({ gymGender: 'all', page: 2 })
    expect(get).toHaveBeenLastCalledWith('/organizations/me/members', { params: { page: 2 } })
  })

  it('summary: the server counts; nothing for an older server or without view', async () => {
    const get = vi.spyOn(apiClient, 'get')
    get.mockResolvedValueOnce({ data: { data: { byGender: { male: 4, female: 5, notSet: 1, total: 10 } } } } as never)
    expect(await organizationsApi.getMemberGenderSummary('b1')).toEqual({ male: 4, female: 5, notSet: 1, total: 10 })
    expect(get).toHaveBeenLastCalledWith('/organizations/me/members/summary', { params: { branchId: 'b1' } })
    get.mockResolvedValueOnce({ data: { data: {} } } as never)
    expect(await organizationsApi.getMemberGenderSummary()).toBeNull()
    get.mockRejectedValueOnce(apiError(404))
    expect(await organizationsApi.getMemberGenderSummary()).toBeNull()
    get.mockRejectedValueOnce(apiError(400, 'validation_error'))
    expect(await organizationsApi.getMemberGenderSummary()).toBeNull()
    get.mockRejectedValueOnce(apiError(500))
    await expect(organizationsApi.getMemberGenderSummary()).rejects.toBeTruthy()
  })

  it('edit: PATCH /host/branches/:branchId/members/:memberUserId/gender; null clears', async () => {
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue({ data: { data: { gymGender: null } } } as never)
    await organizationsApi.updateMemberGender('u1', 'b1', 'FEMALE')
    expect(patch).toHaveBeenLastCalledWith('/host/branches/b1/members/u1/gender', { gymGender: 'FEMALE' })
    await organizationsApi.updateMemberGender('u1', 'b1', null)
    expect(patch).toHaveBeenLastCalledWith('/host/branches/b1/members/u1/gender', { gymGender: null })
  })
})

describe('NEW-426 Team permissions screen', () => {
  it('both permissions read clearly and say it is the gym record', () => {
    const res = withClearPermissionCopy({
      data: {
        modules: [{
          module: 'members', label: 'Members',
          permissions: [
            { key: 'members.update', label: 'Edit member', approvable: true, dangerous: false, orgOnly: false, scopes: [] },
            { key: GENDER_VIEW_PERMISSION, label: 'View gym-managed member gender', approvable: false, dangerous: false, orgOnly: false, scopes: [] },
            { key: GENDER_MANAGE_PERMISSION, label: 'Manage gym-managed member gender', approvable: false, dangerous: false, orgOnly: false, scopes: [] },
          ],
        }],
      },
    })
    const [edit, view, manage] = res.data!.modules![0].permissions
    expect(edit.label).toBe('Edit member')
    expect(view.label).toBe('See member gender (gym record)')
    expect(manage.label).toBe('Set or change member gender (gym record)')
    expect(view.note).toMatch(/This is the gym's own record\. A member with an app account also has a gender on that account, used for plan eligibility in the app and website\./)
    expect(manage.note).toMatch(/Changes only the gym's record, not the gender on the member's app account\./)
  })
})
