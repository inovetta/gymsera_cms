import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import MemberDetailPage from '@/app/(dashboard)/gym/members/[id]/page'
import { usersApi } from '@/lib/api/users'
import { hostApi } from '@/lib/api/host'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { attendanceApi } from '@/lib/api/attendance'
import { organizationsApi } from '@/lib/api/organizations'
import { meApi, MyContext } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/**
 * NEW-406: staff with members.update set or replace a member's photo from the member page
 * (API contract A9 N3: POST /host/branches/:branchId/members/:memberUserId/photo).
 */
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'u1' }), useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }),
}))

let upload: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.spyOn(usersApi, 'getUser').mockResolvedValue(ok({ user: { id: 'u1', fullName: 'Ali Raza', email: 'a@x.test', status: 'ACTIVE' } }) as never)
  vi.spyOn(subscriptionsApi, 'getStaffSubscriptions').mockResolvedValue(
    ok({ subscriptions: [{ id: 's1', userId: 'u1', branchId: 'branch-1', status: 'ACTIVE' }] }) as never
  )
  vi.spyOn(paymentsApi, 'getPayments').mockResolvedValue(ok({ payments: [] }) as never)
  vi.spyOn(attendanceApi, 'getAttendance').mockResolvedValue(ok({ logs: [] }) as never)
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  upload = vi.spyOn(hostApi, 'updateMemberPhoto').mockResolvedValue(ok({ profileImageUrl: 'https://x.test/p.jpg' }) as never)
})
afterEach(() => { vi.restoreAllMocks(); toast.mockClear() })

const mount = async (context: MyContext) => {
  vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(context) as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemberDetailPage />
    </QueryClientProvider>
  )
  await screen.findByText('AR') // initials while there is no photo
}
const choose = (file: File) => fireEvent.change(screen.getByTestId('member-photo-input'), { target: { files: [file] } })

describe('NEW-406: member photo', () => {
  it('the owner adds a photo', async () => {
    await mount(ownerContext)
    expect(await screen.findByRole('button', { name: /add photo/i })).toBeInTheDocument()
    const file = new File(['x'], 'me.jpg', { type: 'image/jpeg' })
    choose(file)
    await waitFor(() => expect(upload).toHaveBeenCalledWith('branch-1', 'u1', file))
  })

  it('a team member with members.update at that branch sees the control', async () => {
    await mount(withPermissions(frontDeskContext, ['members.update']))
    expect(await screen.findByRole('button', { name: /add photo/i })).toBeInTheDocument()
  })

  it('without the permission there is no control', async () => {
    await mount(frontDeskContext)
    expect(screen.queryByRole('button', { name: /photo/i })).not.toBeInTheDocument()
  })

  it('a file that is not an image is refused before any request', async () => {
    await mount(ownerContext)
    await screen.findByRole('button', { name: /add photo/i })
    choose(new File(['x'], 'a.pdf', { type: 'application/pdf' }))
    expect(upload).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Please choose a JPEG, PNG or WebP image.' }))
  })
})
