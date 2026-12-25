import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import FamilyDetailPage from '@/app/(dashboard)/gym/family/[id]/page'
import { familyApi } from '@/lib/api/family'
import { meApi, MyContext } from '@/lib/api/me'
import { ok } from '../fixtures/team'
import { organizationsApi } from '@/lib/api/organizations'
import { frontDeskContext, ownerContext, withPermissions } from '../fixtures/context'

/**
 * "Prepare a desk member" makes a member with no contact details: the server needs members.create.direct
 * AND family.manage at the family's branch (gymsera_be fix/rbac-plans-expenses-family). Role presets, from
 * constants/permissions.js: members.create is D/D/D/D/R for Owner, Org Admin, Manager, Branch Admin, Front Desk;
 * family.manage is D/D/D/x/x.
 */
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'f1' }), usePathname: () => '/gym/family', useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'MEMBER' }, isPlatformAdmin: false, isGymHost: false }) }))

const orgOf = (over: Partial<MyContext['organizations'][number]>): MyContext => ({
  ...ownerContext, organizations: [{ ...ownerContext.organizations[0], isOwner: false, ...over }],
})
const at = (role: { key: string; name: string; level: number }, perms: string[], org = false) =>
  orgOf({ role, scopeType: org ? 'ORG' : 'BRANCH', orgPermissions: org ? perms : [], branches: [{ id: 'branch-1', name: 'Uptown', permissions: perms }] })
const MANAGE = ['family.view', 'family.manage', 'members.view', 'members.create', 'members.create.direct']
const ROLES: Record<string, { ctx: MyContext; shown: boolean }> = {
  owner: { ctx: ownerContext, shown: true },
  orgAdmin: { ctx: at({ key: 'ORG_ADMIN', name: 'Org Admin', level: 80 }, MANAGE, true), shown: true },
  manager: { ctx: at({ key: 'MANAGER', name: 'Branch Manager', level: 60 }, MANAGE), shown: true },
  // Adds members directly, but may not manage families.
  branchAdmin: { ctx: at({ key: 'BR_ADMIN', name: 'Branch Admin', level: 40 }, ['family.view', 'members.view', 'members.create', 'members.create.direct']), shown: false },
  // members.create is a request for them, and they do not manage families.
  frontDesk: { ctx: withPermissions(frontDeskContext, ['family.view']), shown: false },
  // Manages families but adds members by request only: not enough.
  requestOnly: { ctx: at({ key: 'X', name: 'Request only', level: 30 }, ['family.view', 'family.manage', 'members.view', 'members.create']), shown: false },
  // Direct member creation without family.manage: not enough.
  directOnly: { ctx: at({ key: 'Y', name: 'Direct only', level: 30 }, ['family.view', 'members.view', 'members.create', 'members.create.direct']), shown: false },
}

const FAMILY = { id: 'f1', primaryName: 'Ali Raza', state: 'ACTIVE', branchId: 'branch-1', familyPlanId: 'fp1', planName: 'Family of 4', pricingOptionId: 'po1', primaryUserId: 'u1', primarySubscriptionId: 'sub1', paymentId: 'pay1', invoiceId: 'inv1', memberCount: 1, createdAt: '2027-01-02T00:00:00Z' }
beforeEach(() => {
  vi.spyOn(organizationsApi, 'getMine').mockResolvedValue(ok({ organization: { status: 'ACTIVE' } }) as never)
  vi.spyOn(familyApi, 'getFamily').mockResolvedValue(ok({ family: FAMILY, members: [], allowedActions: { add: { allowed: true }, invite: { allowed: true }, cancel: { allowed: true }, refund: { allowed: true }, renew: { allowed: true } } }) as never)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('"Prepare a desk member" needs members.create.direct and family.manage at the family\'s branch', () => {
  for (const [name, { ctx, shown }] of Object.entries(ROLES)) {
    it(`${name}: ${shown ? 'shown' : 'hidden'}`, async () => {
      vi.spyOn(meApi, 'getContext').mockResolvedValue(ok(ctx) as never)
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FamilyDetailPage /></QueryClientProvider>)
      await screen.findByTestId('family-detail')
      if (shown) expect(await screen.findByRole('button', { name: 'Prepare a desk member' })).toBeInTheDocument()
      else {
        await waitFor(() => expect(screen.getByTestId('family-actions')).toBeInTheDocument())
        expect(screen.queryByRole('button', { name: 'Prepare a desk member' })).not.toBeInTheDocument()
      }
    })
  }
})
