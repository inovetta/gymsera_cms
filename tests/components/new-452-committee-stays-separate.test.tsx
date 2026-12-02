import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemberAccessPanel } from '@/components/features/team/member-access-panel'
import { teamApi } from '@/lib/api/team'
import { organizationsApi } from '@/lib/api/organizations'
import { deskMember, ok, rolesForOwner } from '../fixtures/team'

vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'user-owner' } }) }))
vi.mock('@/components/features/devices/staff-door-access', () => ({ StaffDoorAccess: () => null }))

const SRC = path.resolve(__dirname, '../../src')

const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? files(full) : [path.relative(SRC, full)]
  })

describe('NEW-452: committee money never reaches the gym pages', () => {
  /**
   * The only files that may mention it. Anything else (dashboard, reports, ledger, payments,
   * invoices, payouts, admin, exports) that starts to is a leak and fails here.
   */
  const ALLOWED = [
    'app/(dashboard)/gym/committee/[id]/page.tsx',
    'app/(dashboard)/gym/committee/page.tsx',
    'components/features/committee/committee-form-dialog.tsx',
    'components/features/committee/money-dialog.tsx',
    'components/layout/sidebar.tsx',
    'hooks/use-committee-access.ts',
    'lib/api/committees.ts',
    'lib/committee/errors.ts',
    'lib/committee/view.ts',
    'lib/notifications/links.ts',
  ]

  it('no other source file mentions committees', () => {
    const mentioning = files(SRC).filter((f) => /committee/i.test(fs.readFileSync(path.join(SRC, f), 'utf8')))
    expect(mentioning.filter((f) => !ALLOWED.includes(f))).toEqual([])
  })

  it('the dashboard, reports, ledger and admin pages are among the files checked', () => {
    expect(files(SRC)).toEqual(
      expect.arrayContaining([
        'app/(dashboard)/dashboard/page.tsx',
        'app/(dashboard)/gym/reports/page.tsx',
        'app/(dashboard)/gym/ledger/page.tsx',
        'app/(dashboard)/admin/reports/page.tsx',
      ])
    )
  })
})

describe('NEW-452: committee.manage in Team & access comes from the server list', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows the permission the catalogue sends, off and switchable for a non-owner', async () => {
    vi.spyOn(teamApi, 'getMember').mockResolvedValue(
      ok({ ...deskMember, overrides: [], effectivePermissions: [], effectiveScopes: {} }) as never
    )
    vi.spyOn(teamApi, 'getRoles').mockResolvedValue(ok({ roles: rolesForOwner, myLevel: 100, isOwner: true }) as never)
    vi.spyOn(teamApi, 'getPermissionCatalogue').mockResolvedValue(
      ok({
        modules: [
          {
            module: 'committee',
            label: 'My Committee',
            permissions: [
              { key: 'committee.manage', label: 'Manage personal committees', approvable: false, dangerous: false, orgOnly: true, scopes: ['ALL'], note: null },
            ],
          },
        ],
      }) as never
    )
    vi.spyOn(organizationsApi, 'getBranches').mockResolvedValue(ok({ branches: [] }) as never)
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemberAccessPanel assignmentId={deskMember.id} onClose={() => {}} />
      </QueryClientProvider>
    )
    const toggle = await screen.findByRole('switch', { name: 'Manage personal committees' })
    expect(toggle).not.toBeChecked()
    expect(toggle).toBeEnabled()
  })
})
