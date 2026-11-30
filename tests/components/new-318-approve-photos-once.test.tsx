import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import TenantDetailPage from '@/app/(dashboard)/admin/organizations/[id]/page'
import { adminApi } from '@/lib/api/admin'
import { uniqueApprovalPhotos } from '@/lib/admin/approval-photos'
import { ok } from '../fixtures/team'

/**
 * NEW-318: the "Approve organization" dialog showed the same picture twice, once as Cover and once as
 * the first Photo. The host's cover is its first photo, and the API lists cover and gallery
 * separately (approval-photos.service.js listApprovalPhotos). Each picture is shown once, and Remove
 * takes every occurrence off (the API removes one per call).
 */
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ id: 'tenant-1' }),
}))
vi.mock('@/components/layout/header', () => ({ Header: () => <div data-testid="header" /> }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'a', email: 'admin@example.test' }, isPlatformAdmin: true }) }))
vi.mock('@/components/features/business-tab', () => ({ BusinessTab: () => <div /> }))

const COVER = 'https://cdn.gymsera.test/hall.jpg'
const PHOTOS = [
  { url: 'https://cdn.gymsera.test/logo.png', kind: 'logo' },
  { url: COVER, kind: 'cover' },
  { url: COVER, kind: 'gallery' },
  { url: 'https://cdn.gymsera.test/weights.jpg', kind: 'gallery' },
] as const
const tenant = (photos: readonly { url: string; kind: string }[] = PHOTOS) => ({
  id: 'tenant-1', businessName: 'Iron Works', status: 'PENDING_REVIEW', email: 'o@example.test',
  createdAt: '2026-01-01T00:00:00Z', organizations: [], approvalPhotos: photos,
})

let remove: ReturnType<typeof vi.spyOn>
let getTenant: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  getTenant = vi.spyOn(adminApi, 'getOrganization').mockResolvedValue(ok({ organization: tenant() }) as never)
  vi.spyOn(adminApi, 'getSubscriptions').mockResolvedValue(ok({ subscriptions: [] }) as never)
  vi.spyOn(adminApi, 'getOrganizationKycDocuments').mockResolvedValue(ok([]) as never)
  remove = vi.spyOn(adminApi, 'removeApprovalPhoto').mockResolvedValue(ok({ removedFrom: 'cover' }) as never)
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

describe('NEW-318: each approval photo once', () => {
  it('the cover that is also the first photo is shown once, labelled with both roles', async () => {
    const dialog = await openApprove()
    const srcs = within(dialog).getAllByRole('img').map((i) => i.getAttribute('src'))
    expect(srcs).toEqual(['https://cdn.gymsera.test/logo.png', COVER, 'https://cdn.gymsera.test/weights.jpg'])
    expect(within(dialog).getByText('Cover · Photo')).toBeInTheDocument()
  })

  it('Remove on the shared picture takes off the cover and the gallery entry', async () => {
    const dialog = await openApprove()
    getTenant.mockResolvedValue(ok({ organization: tenant([PHOTOS[0], PHOTOS[3]]) }) as never)
    fireEvent.click(within(dialog).getByRole('button', { name: /remove photo 2/i }))
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(2))
    expect(remove.mock.calls).toEqual([['tenant-1', COVER], ['tenant-1', COVER]])
    await waitFor(() => expect(within(dialog).getAllByRole('img')).toHaveLength(2))
  })
})

describe('uniqueApprovalPhotos', () => {
  it('keeps the server order and the first occurrence; a query string or fragment is the same file', () => {
    const out = uniqueApprovalPhotos([
      { url: 'https://x.test/a.jpg', kind: 'cover' },
      { url: 'https://x.test/b.jpg', kind: 'gallery' },
      { url: 'https://x.test/a.jpg?v=2', kind: 'gallery' },
      { url: 'https://x.test/b.jpg#top', kind: 'gallery', branchId: 'br-1' },
    ])
    expect(out).toEqual([
      { url: 'https://x.test/a.jpg', kinds: ['cover', 'gallery'], occurrences: ['https://x.test/a.jpg', 'https://x.test/a.jpg?v=2'] },
      { url: 'https://x.test/b.jpg', kinds: ['gallery'], occurrences: ['https://x.test/b.jpg', 'https://x.test/b.jpg#top'] },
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
