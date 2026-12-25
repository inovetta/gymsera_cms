'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { approvalsApi, APPROVALS_WAITING_KEY } from '@/lib/api/approvals'
import { useGymAccess } from '@/hooks/use-gym-access'
import { usePayoutsEnabled } from '@/hooks/use-payouts-enabled'
import { OrganizationSwitcher } from '@/components/layout/organization-switcher'
import { holdsPermission, PermissionScope } from '@/lib/access/menu'
import {
  LayoutDashboard,
  Building2,
  GitBranch,
  CreditCard,
  Users,
  UsersRound,
  CalendarCheck,
  Receipt,
  Dumbbell,
  BarChart3,
  ShieldCheck,
  Star,
  MapPin,
  Package,
  TrendingUp,
  LogOut,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
  Zap,
  Settings,
  Layers,
  UserCog,
  ClipboardCheck,
  Wallet,
  Landmark,
  Webhook,
  ScanFace,
  Flag,
  PiggyBank,
  Gift,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import { getInitials } from '@/lib/utils'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { authApi } from '@/lib/api/auth'

interface NavItem {
  title: string
  href: string
  icon: React.ComponentType<{ className?: string }>
  /**
   * The permission that opens this gym page, and where it must be held: across
   * the organization ('org') or at one branch at least ('branch'). The keys are
   * the backend's (constants/permissions.js); the menu never reads the account role.
   */
  permission?: string
  scope?: PermissionScope
  /**
   * R-99 (P11d): shown only while the API offers payouts ('on') or only while it does not ('off'),
   * from GET /meta/app-config `features.payouts`. Unknown counts as off.
   */
  payouts?: 'on' | 'off'
  /** Only the organization's owner (the page calls owner-only /host routes). */
  ownerOnly?: boolean
}

interface NavSection {
  title: string
  items: NavItem[]
  adminOnly?: boolean
  /** Account pages of the organization's owner (business profile, GymsEra plan). */
  ownerOnly?: boolean
}

const navSections: NavSection[] = [
  {
    title: 'Overview',
    items: [
      { title: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    ],
  },
  {
    title: 'Gym Management',
    items: [
      // Enterprise D9: the organization, its businesses and their branches (owner: the /host routes).
      { title: 'Businesses', href: '/gym/businesses', icon: Building2, permission: 'listing.manage', scope: 'org', ownerOnly: true },
      { title: 'Business Profile', href: '/gym/profile', icon: Building2, permission: 'listing.manage', scope: 'org' },
      // branch.settings is a branch-level grant: a Branch Manager holding it at their branch sees their branch here (the list is scoped to it).
      { title: 'Branches', href: '/gym/branches', icon: GitBranch, permission: 'branch.settings', scope: 'branch' },
      { title: 'Plans', href: '/gym/plans', icon: CreditCard, permission: 'plans.view', scope: 'branch' },
      { title: 'Members', href: '/gym/members', icon: Users, permission: 'members.view', scope: 'branch' },
      { title: 'Services', href: '/gym/services', icon: Package, permission: 'services.view', scope: 'branch' },
      { title: 'Family', href: '/gym/family', icon: UsersRound, permission: 'family.view', scope: 'branch' },
      { title: 'Referrals', href: '/gym/referrals', icon: Gift, permission: 'referrals.view', scope: 'branch' },
      // The /team and /approvals endpoints resolve org-wide grants only.
      { title: 'Team & access', href: '/gym/team', icon: UserCog, permission: 'team.view', scope: 'org' },
      { title: 'Approvals', href: '/gym/approvals', icon: ClipboardCheck, permission: 'approvals.view', scope: 'org' },
      { title: 'Subscriptions', href: '/gym/subscriptions', icon: Layers, permission: 'subscriptions.view', scope: 'branch' },
      { title: 'Attendance', href: '/gym/attendance', icon: CalendarCheck, permission: 'checkins.view', scope: 'branch' },
      // ZKTeco face / fingerprint / card terminals (gymsera_be docs/ZKTECO_PUSH_DEVICE_SYNC.md §10).
      { title: 'Access devices', href: '/gym/devices', icon: ScanFace, permission: 'devices.view', scope: 'branch' },
      { title: 'Payments', href: '/gym/payments', icon: Receipt, permission: 'payments.view', scope: 'branch' },
      { title: 'Invoices', href: '/gym/invoices', icon: Receipt, permission: 'invoices.view', scope: 'branch' },
      { title: 'Ledger', href: '/gym/ledger', icon: Wallet, permission: 'ledger.today.view', scope: 'branch' },
      // payouts.view is organization-wide (the owner by default); the endpoints resolve org grants only.
      { title: 'Payouts', href: '/gym/payouts', icon: Landmark, permission: 'payouts.view', scope: 'org', payouts: 'on' },
      // While payouts are hidden the owner still manages the bank details travellers pay into.
      { title: 'Bank details', href: '/gym/bank-details', icon: Landmark, permission: 'payouts.bank.manage', scope: 'org', payouts: 'off' },
      { title: 'Trainers', href: '/gym/trainers', icon: Dumbbell, permission: 'schedule.trainer.assign', scope: 'branch' },
      { title: 'Reports', href: '/gym/reports', icon: BarChart3, permission: 'dashboard.revenue.view', scope: 'branch' },
      // The person's own savings committee, never gym money. The owner by default (committee.manage).
      { title: 'My Committee', href: '/gym/committee', icon: PiggyBank, permission: 'committee.manage', scope: 'org' },
    ],
  },
  {
    title: 'Settings',
    ownerOnly: true,
    items: [
      { title: 'Organization Profile', href: '/settings/profile', icon: Settings },
      { title: 'Subscription & Billing', href: '/settings/billing', icon: Layers },
    ],
  },
  {
    title: 'Platform Admin',
    adminOnly: true,
    items: [
      { title: 'Review queue', href: '/admin/review-queue', icon: ClipboardCheck },
      { title: 'Organizations', href: '/admin/organizations', icon: ShieldCheck },
      { title: 'Reviews', href: '/admin/reviews', icon: Star },
      // NEW-256: reported reviews and chat messages, and the word filter.
      { title: 'Moderation', href: '/admin/moderation', icon: Flag },
      { title: 'Cities', href: '/admin/cities', icon: MapPin },
      { title: 'Packages', href: '/admin/packages', icon: Package },
      { title: 'Billing Plans', href: '/admin/billing-plans', icon: CreditCard },
      { title: 'Plan Payments', href: '/admin/plan-payments', icon: Landmark },
      { title: 'Billing Events', href: '/admin/billing-events', icon: Webhook },
      { title: 'Analytics', href: '/admin/reports', icon: TrendingUp },
    ],
  },
]

function NavLink({ item, collapsed, badge = 0 }: { item: NavItem; collapsed: boolean; badge?: number }) {
  const pathname = usePathname()
  const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href))
  const Icon = item.icon

  return (
    <Link
      href={item.href}
      className={cn(
        'group flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-all duration-200',
        isActive
          ? 'bg-primary/20 text-primary'
          : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground'
      )}
    >
      <Icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-primary' : '')} />
      {!collapsed && <span className="truncate">{item.title}</span>}
      {badge > 0 && (
        <span
          className="ml-auto rounded-full bg-primary px-1.5 text-[11px] font-bold leading-5 text-primary-foreground"
          aria-label={`${badge} waiting`}
        >
          {badge}
        </span>
      )}
    </Link>
  )
}

export function Sidebar() {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const { user, logout, isPlatformAdmin } = useAuth()

  // NEW-42: what the user may see comes from their effective permissions (the same
  // GET /me/context the mobile app reads), not from the account role.
  const { organization, isOrganizationOwner, gymPagesOpen, roleLabel, contextLoading, myOrganizationLoading } = useGymAccess()
  const isAccessLoading = contextLoading || myOrganizationLoading

  const { payoutsEnabled } = usePayoutsEnabled()
  const featureOn = (item: NavItem) => !item.payouts || item.payouts === (payoutsEnabled ? 'on' : 'off')
  const canSee = (item: NavItem) =>
    featureOn(item) &&
    (!item.ownerOnly || isOrganizationOwner) &&
    (!item.permission || (gymPagesOpen && holdsPermission(organization, item.permission, item.scope ?? 'branch')))
  const canSeeApprovals = gymPagesOpen && holdsPermission(organization, 'approvals.view', 'org')

  // Requests waiting on this user, from the same list the Approvals page shows.
  // Someone who may not see the inbox gets a 403 here, and simply no badge.
  const { data: waitingData } = useQuery({
    queryKey: APPROVALS_WAITING_KEY,
    queryFn: () => approvalsApi.list('PENDING'),
    enabled: canSeeApprovals,
    retry: false,
    refetchInterval: 60_000,
  })
  const waitingCount = waitingData?.data?.length ?? 0

  const handleLogout = async () => {
    try {
      await authApi.logout()
    } catch {
      // ignore
    } finally {
      logout()
      window.location.href = '/login'
    }
  }

  const SidebarContent = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Header */}
      <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-4">
        {!collapsed && (
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary">
              <Zap className="h-4 w-4 text-white" />
            </div>
            <div>
              <p className="text-sm font-bold text-sidebar-foreground">GymsEra</p>
              <p className="text-xs text-sidebar-foreground/50">Management Portal</p>
            </div>
          </div>
        )}
        {collapsed && (
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary mx-auto">
            <Zap className="h-4 w-4 text-white" />
          </div>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="hidden lg:flex h-8 w-8 items-center justify-center rounded-md text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4 rotate-90" />}
        </button>
      </div>

      <OrganizationSwitcher collapsed={collapsed} />

      {/* Navigation */}
      <ScrollArea className="flex-1 px-3 py-4">
        <nav className="space-y-6">
          {navSections.map((section) => {
            if (section.adminOnly && !isPlatformAdmin) return null
            if (section.ownerOnly && !isOrganizationOwner) return null

            // NEW-46c: after switching organization, do not treat in-flight queries
            // as "no permissions"; show skeleton menu items until tenant and context have loaded.
            const hasGatedItems = section.items.some((i) => !!i.permission)
            if (isAccessLoading && hasGatedItems) {
              return (
                <div key={section.title}>
                  {!collapsed && (
                    <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/40">
                      {section.title}
                    </p>
                  )}
                  <div className="space-y-1" data-testid="nav-skeletons">
                    {section.items.map((item) => (
                      <div
                        key={item.href}
                        data-testid="nav-skeleton-item"
                        className="flex items-center gap-3 rounded-md px-3 py-2.5"
                      >
                        <Skeleton className="h-4 w-4 shrink-0 rounded bg-sidebar-foreground/10" />
                        {!collapsed && <Skeleton className="h-4 w-28 bg-sidebar-foreground/10" />}
                      </div>
                    ))}
                  </div>
                </div>
              )
            }

            const items = section.items.filter(canSee)
            if (items.length === 0) return null
            return (
              <div key={section.title}>
                {!collapsed && (
                  <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/40">
                    {section.title}
                  </p>
                )}
                <div className="space-y-1">
                  {items.map((item) => (
                    <NavLink
                      key={item.href}
                      item={item}
                      collapsed={collapsed}
                      badge={item.href === '/gym/approvals' ? waitingCount : 0}
                    />
                  ))}
                </div>
              </div>
            )
          })}
        </nav>
      </ScrollArea>

      {/* User profile at bottom */}
      <div className="border-t border-sidebar-border p-4">
        <div className={cn('flex items-center gap-3', collapsed && 'justify-center')}>
          <Avatar className="h-8 w-8 shrink-0">
            <AvatarImage src={user?.profileImageUrl} alt={user?.fullName} />
            <AvatarFallback className="bg-primary text-primary-foreground text-xs">
              {user?.fullName ? getInitials(user.fullName) : 'GE'}
            </AvatarFallback>
          </Avatar>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-sidebar-foreground truncate">{user?.fullName}</p>
              <p className="text-xs text-sidebar-foreground/50 truncate">{roleLabel}</p>
            </div>
          )}
          {!collapsed && (
            <button
              onClick={handleLogout}
              className="h-8 w-8 flex items-center justify-center rounded-md text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors"
              title="Logout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
        {collapsed && (
          <button
            onClick={handleLogout}
            className="mt-2 flex h-8 w-8 items-center justify-center rounded-md text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors mx-auto"
            title="Logout"
          >
            <LogOut className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  )

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'hidden lg:flex flex-col h-full transition-all duration-300',
          collapsed ? 'w-16' : 'w-64'
        )}
      >
        {SidebarContent}
      </aside>

      {/* Mobile hamburger */}
      <button
        onClick={() => setMobileOpen(true)}
        className="lg:hidden fixed top-4 left-4 z-40 flex h-9 w-9 items-center justify-center rounded-md bg-sidebar text-sidebar-foreground shadow-lg"
      >
        <Menu className="h-5 w-5" />
      </button>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 h-full animate-slide-in">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute top-4 right-4 z-10 flex h-8 w-8 items-center justify-center rounded-md text-sidebar-foreground/50 hover:bg-sidebar-accent transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
            {SidebarContent}
          </aside>
        </div>
      )}
    </>
  )
}
