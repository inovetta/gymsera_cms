import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import TenantDetailPage from '@/app/(dashboard)/admin/organizations/[id]/page'
import apiClient from '@/lib/api/client'
import { adminApi } from '@/lib/api/admin'
import { uniqueApprovalPhotos } from '@/lib/admin/approval-photos'
import { apiError, ok } from '../fixtures/team'

/**
 * NEW-335: the "Approve organization" dialog showed the same picture twice (cover, then the same first
 * photo). The server now lists it once with `kind: "cover"` and one DELETE clears it from every field
 * (contract v2 A4 K2). The dialog shows each picture once (also with an older server's list), sends ONE
 * call per Remove, and treats "already removed" (404 `photo_not_found` today, 200 `alreadyRemoved: true`
 * later) as done, with no error.
 */
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ id: 'tenant-1' }),
}))
vi.mock('@/components/layout/header', () => ({ Header: () => <div data-testid="header" /> }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'a', email: 'admin@example.test' }, isPlatformAdmin: true }) }))
vi.mock('@/components/features/business-tab', () => ({ BusinessTab: () => <div /> }))

const LOGO = 'https://cdn.gymsera.test/logo.png'
const COVER = 'https://cdn.gymsera.test/hall.jpg'
const WEIGHTS = 'https://cdn.gymsera.test/weights.jpg'
/** As the server lists it now (A4 K2): the cover once, in its place among the photos. */
const PHOTOS = [
  { url: LOGO, kind: 'logo' },
  { url: COVER, kind: 'cover' },
  { url: WEIGHTS, kind: 'gallery' },
]
/** As an older server listed it: the cover and the same first photo. */
const OLD_SERVER_PHOTOS = [
  { url: LOGO, kind: 'logo' },
  { url: COVER, kind: 'cover' },
  { url: COVER, kind: 'gallery' },
  { url: WEIGHTS, kind: 'gallery' },
]
const tenant = (photos: readonly { url: string; kind: string }[] = PHOTOS) => ({
  id: 'tenant-1', businessName: 'Iron Works', status: 'PENDING_REVIEW', email: 'o@example.test',
  createdAt: '2026-01-01T00:00:00Z', organizations: [], approvalPhotos: photos,
})

let getTenant: ReturnType<typeof vi.spyOn>
let del: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  getTenant = vi.spyOn(adminApi, 'getOrganization').mockResolvedValue(ok({ organization: tenant() }) as never)
  vi.spyOn(adminApi, 'getSubscriptions').mockResolvedValue(ok({ subscriptions: [] }) as never)
  vi.spyOn(adminApi, 'getOrganizationKycDocuments').mockResolvedValue(ok([]) as never)
  // The real adminApi.removeApprovalPhoto runs; only the HTTP call is faked.
  del = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: ok({ removedFrom: 'cover' }) } as never)
})
afterEach(() => vi.restoreAllMocks())

const openApprove = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TenantDetailPage />
    </QueryClientProvider>
  )
  fireEvent.click(await screen.findByRole('button', { name: /^approve$/i }))
  return screen.findByRole('dialog')
}

const srcs = (dialog: HTMLElement) => within(dialog).getAllByRole('img').map((i) => i.getAttribute('src'))

describe('NEW-335: each approval photo once, removed with one call', () => {
  it('shows the server list as sent: logo, cover, photo', async () => {
    const dialog = await openApprove()
    expect(srcs(dialog)).toEqual([LOGO, COVER, WEIGHTS])
    expect(within(dialog).getByText('Cover')).toBeInTheDocument()
  })

  it("an older server's list (cover + the same first photo) still shows the picture once", async () => {
    getTenant.mockResolvedValue(ok({ organization: tenant(OLD_SERVER_PHOTOS) }) as never)
    const dialog = await openApprove()
    expect(srcs(dialog)).toEqual([LOGO, COVER, WEIGHTS])
    expect(within(dialog).getByText('Cover · Photo')).toBeInTheDocument()
  })

  it('Remove on the cover makes ONE call, and the list reloads', async () => {
    const dialog = await openApprove()
    getTenant.mockResolvedValue(ok({ organization: tenant([PHOTOS[0], { url: WEIGHTS, kind: 'cover' }]) }) as never)
    fireEvent.click(within(dialog).getByRole('button', { name: /remove photo 2/i }))
    await waitFor(() => expect(srcs(dialog)).toEqual([LOGO, WEIGHTS]))
    expect(del).toHaveBeenCalledTimes(1)
    expect(del).toHaveBeenCalledWith('/admin/organizations/tenant-1/approval-photos', { data: { imageUrl: COVER } })
  })

  it('404 photo_not_found is "already removed": no error, the list reloads', async () => {
    del.mockRejectedValue(apiError(404, 'This photo is not on this application.', 'photo_not_found'))
    const dialog = await openApprove()
    getTenant.mockResolvedValue(ok({ organization: tenant([PHOTOS[0], PHOTOS[2]]) }) as never)
    fireEvent.click(within(dialog).getByRole('button', { name: /remove photo 2/i }))
    await waitFor(() => expect(srcs(dialog)).toEqual([LOGO, WEIGHTS]))
    expect(del).toHaveBeenCalledTimes(1)
    expect(within(dialog).queryByText(/could not be removed/i)).not.toBeInTheDocument()
  })

  it('200 alreadyRemoved: true is also "already removed"', async () => {
    del.mockResolvedValue({ data: ok({ alreadyRemoved: true }) } as never)
    await expect(adminApi.removeApprovalPhoto('tenant-1', COVER)).resolves.toEqual({ removedFrom: undefined, alreadyRemoved: true })
  })

  it('any other failure is still shown', async () => {
    del.mockRejectedValue(apiError(500, 'boom'))
    const dialog = await openApprove()
    fireEvent.click(within(dialog).getByRole('button', { name: /remove photo 2/i }))
    expect(await within(dialog).findByText(/boom|could not be removed/i)).toBeInTheDocument()
  })

  it('a 404 with another code is not swallowed', async () => {
    del.mockRejectedValue(apiError(404, 'Tenant not found', 'not_found'))
    await expect(adminApi.removeApprovalPhoto('tenant-1', COVER)).rejects.toBeTruthy()
  })
})

describe('uniqueApprovalPhotos', () => {
  it('keeps the server order and the first occurrence; a query string or fragment is the same file', () => {
    expect(uniqueApprovalPhotos([
      { url: 'https://x.test/a.jpg', kind: 'cover' },
      { url: 'https://x.test/b.jpg', kind: 'gallery' },
      { url: 'https://x.test/a.jpg?v=2', kind: 'gallery' },
      { url: 'https://x.test/b.jpg#top', kind: 'gallery', branchId: 'br-1' },
    ])).toEqual([
      { url: 'https://x.test/a.jpg', kinds: ['cover', 'gallery'] },
      { url: 'https://x.test/b.jpg', kinds: ['gallery'] },
    ])
  })

  it('different pictures stay separate; empty URLs are dropped', () => {
    const out = uniqueApprovalPhotos([
      { url: 'https://x.test/a.jpg', kind: 'logo' },
      { url: '', kind: 'gallery' },
      { url: 'https://x.test/c.jpg', kind: 'gallery' },
    ])
    expect(out.map((p) => p.url)).toEqual(['https://x.test/a.jpg', 'https://x.test/c.jpg'])
  })
})
