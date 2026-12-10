'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useQueries } from '@tanstack/react-query'
import { Users, Activity, DollarSign, CalendarCheck, TrendingUp, Building2, Clock, ShieldOff, AlertCircle } from 'lucide-react'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import { Header } from '@/components/layout/header'
import { StatsCard } from '@/components/features/stats-card'
import { BillingNotices } from '@/components/features/billing-notices'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { StatusBadge } from '@/components/features/status-badge'
import { reportsApi } from '@/lib/api/reports'
import { organizationsApi } from '@/lib/api/organizations'
import { useAuth } from '@/hooks/use-auth'
import { useGymAccess } from '@/hooks/use-gym-access'
import { holdsPermission } from '@/lib/access/menu'
import { formatDate, getInitials } from '@/lib/utils'
import { formatMoney } from '@/lib/money'
import { describeRequestError } from '@/lib/api/request-errors'

export default function DashboardPage() {
  const router = useRouter()
  const { isPlatformAdmin } = useAuth()

  // NEW-43: owners wait for an active organization; team members do not (they are
  // not the owner, whatever their account role).
  const { organization, isOrganizationOwner, myOrganization, myOrganizationLoading, isOrganizationActive: ownerOrganizationActive, gymPagesOpen, contextLoading } = useGymAccess()
  const isOrganizationActive = isPlatformAdmin || gymPagesOpen
  const organizationRecord = myOrganization

  useEffect(() => {
    if (!myOrganizationLoading && isOrganizationOwner && organizationRecord && !ownerOrganizationActive) {
      router.replace('/settings/billing')
    }
  }, [myOrganizationLoading, isOrganizationOwner, organizationRecord, ownerOrganizationActive, router])

  // NEW-45f: what the dashboard shows follows the user's permissions. Takings need
  // dashboard.revenue.view; the server adds up only the branches it is held at.
  const gymDashboard = !isPlatformAdmin && isOrganizationActive
  const canSeeRevenue = gymDashboard && holdsPermission(organization, 'dashboard.revenue.view', 'branch')
  const canSeeCounts = gymDashboard && holdsPermission(organization, 'dashboard.view', 'branch')
  const canSeeMembers = gymDashboard && holdsPermission(organization, 'members.view', 'branch')
  const recentMemberBranches = (organization?.branches ?? []).filter(
    (b) => b.permissions.includes('*') || b.permissions.includes('members.view')
  )
  const recentMembersBranchId = !organization?.isOwner && recentMemberBranches.length === 1 ? recentMemberBranches[0].id : undefined

  // Gym host dashboard (only runs when the organization is active and revenue is held)
  const { data: statsData, isLoading: statsLoading, error: statsError, refetch: refetchStats } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => reportsApi.getDashboardStats(),
    enabled: canSeeRevenue,
  })

  const { data: revenueData, isLoading: revenueLoading, error: revenueError } = useQuery({
    queryKey: ['yearly-revenue'],
    queryFn: () => reportsApi.getYearlyRevenue(),
    enabled: canSeeRevenue,
  })

  // Without revenue, the member and check-in counts come from the per-branch dashboard
  // (GET /host/branches/:id/dashboard, the route the mobile team workspace uses), asked
  // only for the branches where dashboard.view is held. Revenue fields are never read.
  const countBranches = (organization?.branches ?? []).filter(
    (b) => b.permissions.includes('*') || b.permissions.includes('dashboard.view')
  )
  const branchCountQueries = useQueries({
    queries: countBranches.map((b) => ({
      queryKey: ['branch-dashboard-counts', b.id],
      queryFn: () => reportsApi.getBranchDashboard(b.id),
      enabled: canSeeCounts && !canSeeRevenue,
    })),
  })

  const { data: membersData, isLoading: membersLoading } = useQuery({
    queryKey: ['recent-members', recentMembersBranchId ?? 'all'],
    queryFn: () => organizationsApi.getMembers({ ...(recentMembersBranchId ? { branchId: recentMembersBranchId } : {}), limit: 5, page: 1 }),
    enabled: canSeeMembers,
  })

  const { data: branchesData, isLoading: branchesLoading } = useQuery({
    queryKey: ['branches'],
    queryFn: () => organizationsApi.getBranches(),
    enabled: !isPlatformAdmin && isOrganizationActive,
  })

  // Platform admin dashboard
  const { data: platformData, isLoading: platformLoading } = useQuery({
    queryKey: ['platform-stats'],
    queryFn: () => reportsApi.getPlatformStats(),
    enabled: isPlatformAdmin,
  })

  // API returns nested shape: { members, attendance, revenue, plans, branches }
  const rawStats = statsData?.data as any
  const branchCountData = branchCountQueries.map((q) => q.data?.data)
  const countsFromBranches = branchCountQueries.length > 0 && branchCountQueries.every((q) => q.isSuccess)
  // `null` means "not known": the cards then show a dash and, after a failure, the reason,
  // never a zero that would read as "nobody checked in".
  const stats = canSeeRevenue
    ? rawStats ? {
        totalMembers:        rawStats.members?.active as number | undefined,
        activeSubscriptions: rawStats.members?.active as number | undefined,
        monthlyRevenue:      rawStats.revenue?.thisMonth as number | undefined,
        todayAttendance:     rawStats.attendance?.checkInsToday as number | undefined,
      } : null
    : countsFromBranches ? {
        totalMembers:        branchCountData.reduce((n, d) => n + (d?.activeMembers ?? 0), 0),
        activeSubscriptions: branchCountData.reduce((n, d) => n + (d?.activeMembers ?? 0), 0),
        monthlyRevenue:      undefined,
        todayAttendance:     branchCountData.reduce((n, d) => n + (d?.todaysCheckins ?? 0), 0),
      } : null
  const countsLoading = canSeeRevenue ? statsLoading : branchCountQueries.some((q) => q.isLoading)
  const countsError = canSeeRevenue ? statsError : branchCountQueries.find((q) => q.error)?.error
  const refetchCounts = () => (canSeeRevenue ? refetchStats() : branchCountQueries.forEach((q) => q.refetch()))
  const showCounts = canSeeRevenue || canSeeCounts
  // Until the context (and, for an owner, the organization's status) has arrived the page does
  // not know what the person may see: skeletons, not a flash of the wrong cards.
  const accessPending = !isPlatformAdmin && ((!organization && contextLoading) || myOrganizationLoading)
  const count = (n: number | undefined) => (n === undefined ? '—' : n.toLocaleString())
  const revenueChartData = revenueData?.data?.data ?? []
  const platform = platformData?.data

  if (isPlatformAdmin) {
    return (
      <>
        <Header title="Dashboard" description="Platform overview" />
        <div className="p-6 space-y-6 animate-fade-in">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatsCard
              title="Active Gyms"
              value={platform?.gyms?.active?.toLocaleString() ?? '—'}
              icon={Building2}
              iconColor="text-indigo-500"
              iconBg="bg-indigo-500/10"
              loading={platformLoading}
            />
            <StatsCard
              title="Pending Review"
              value={platform?.gyms?.pendingReview?.toLocaleString() ?? '—'}
              icon={Clock}
              iconColor="text-amber-500"
              iconBg="bg-amber-500/10"
              loading={platformLoading}
            />
            <StatsCard
              title="Suspended Gyms"
              value={platform?.gyms?.suspended?.toLocaleString() ?? '—'}
              icon={ShieldOff}
              iconColor="text-red-500"
              iconBg="bg-red-500/10"
              loading={platformLoading}
            />
            <StatsCard
              title="Active Members"
              value={platform?.members?.totalActive?.toLocaleString() ?? '—'}
              icon={Users}
              iconColor="text-green-500"
              iconBg="bg-green-500/10"
              loading={platformLoading}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Gyms This Month</CardTitle>
                <CardDescription>New gyms that went active</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-bold text-primary">
                  {platformLoading ? '—' : platform?.gyms?.addedThisMonth ?? 0}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Members This Month</CardTitle>
                <CardDescription>New active memberships</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-3xl font-bold text-primary">
                  {platformLoading ? '—' : platform?.members?.addedThisMonth ?? 0}
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      </>
    )
  }

  if (accessPending) {
    return (
      <>
        <Header title="Dashboard" description="Welcome to your GymsEra management portal" />
        <div className="p-6 space-y-6" aria-busy="true" data-testid="dashboard-loading">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <StatsCard key={i} title="" value="" icon={Users} loading />
            ))}
          </div>
          <Skeleton className="h-[280px] w-full" />
        </div>
      </>
    )
  }

  return (
    <>
      <Header title="Dashboard" description="Welcome to your GymsEra management portal" />
      <div className="p-6 space-y-6 animate-fade-in">
        {isOrganizationOwner && <BillingNotices />}
        {countsError && (
          <Alert variant="destructive" role="alert">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>The dashboard figures did not load</AlertTitle>
            <AlertDescription className="flex items-center justify-between gap-4">
              <span>{describeRequestError(countsError, 'Could not load the dashboard figures. Try again.')}</span>
              <Button size="sm" variant="outline" onClick={() => refetchCounts()}>Try again</Button>
            </AlertDescription>
          </Alert>
        )}

        {!showCounts && (
          <Alert role="status" data-testid="dashboard-no-figures">
            <ShieldOff className="h-4 w-4" />
            <AlertTitle>No dashboard figures for your role</AlertTitle>
            <AlertDescription>
              Your role does not include &quot;View dashboard&quot; here. Ask the owner of this organization if you need it.
            </AlertDescription>
          </Alert>
        )}

        {/* Stats cards: only the ones this person may see; revenue is hidden, never shown as zero. */}
        {showCounts && (
        <div className={canSeeRevenue ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4' : 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3'}>
          <StatsCard
            title="Active Members"
            value={count(stats?.totalMembers)}
            icon={Users}
            iconColor="text-blue-500"
            iconBg="bg-blue-500/10"
            loading={countsLoading}
          />
          <StatsCard
            title="Active Subscriptions"
            value={count(stats?.activeSubscriptions)}
            icon={Activity}
            iconColor="text-green-500"
            iconBg="bg-green-500/10"
            loading={countsLoading}
          />
          {canSeeRevenue && (
            <StatsCard
              title="Monthly Revenue"
              value={formatMoney(stats?.monthlyRevenue)}
              icon={DollarSign}
              iconColor="text-purple-500"
              iconBg="bg-purple-500/10"
              loading={countsLoading}
            />
          )}
          <StatsCard
            title="Today's Attendance"
            value={count(stats?.todayAttendance)}
            icon={CalendarCheck}
            iconColor="text-orange-500"
            iconBg="bg-orange-500/10"
            loading={countsLoading}
          />
        </div>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          {/* Revenue Chart — only for someone who holds dashboard.revenue.view */}
          {canSeeRevenue && (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-primary" />
                Revenue Overview
              </CardTitle>
              <CardDescription>Monthly revenue for the current year</CardDescription>
            </CardHeader>
            <CardContent>
              {revenueLoading ? (
                <Skeleton className="h-[280px] w-full" />
              ) : revenueError ? (
                <p className="text-sm text-destructive text-center py-12" role="alert">
                  {describeRequestError(revenueError, 'Could not load the revenue chart. Try again.')}
                </p>
              ) : revenueChartData.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-12">No revenue recorded this year yet.</p>
              ) : (
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={revenueChartData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }} />
                  <YAxis
                    tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                    tickFormatter={(v) => `${v / 1000}k`}
                  />
                  <Tooltip
                    formatter={(value: number) => [formatMoney(value), 'Revenue']}
                    contentStyle={{
                      backgroundColor: 'hsl(var(--card))',
                      border: '1px solid hsl(var(--border))',
                      borderRadius: '8px',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="revenue"
                    stroke="hsl(var(--primary))"
                    strokeWidth={2.5}
                    dot={{ fill: 'hsl(var(--primary))', r: 4 }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
          )}

          {/* Branch Overview */}
          <Card className={canSeeRevenue ? undefined : 'lg:col-span-3'}>
            <CardHeader>
              <CardTitle>Branches</CardTitle>
              <CardDescription>Active gym locations</CardDescription>
            </CardHeader>
            <CardContent>
              {branchesLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="flex items-center gap-3">
                      <Skeleton className="h-10 w-10 rounded-full" />
                      <div className="space-y-1.5 flex-1">
                        <Skeleton className="h-4 w-32" />
                        <Skeleton className="h-3 w-20" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : !branchesData?.data?.branches?.length ? (
                <p className="text-sm text-muted-foreground text-center py-8">No branches found</p>
              ) : (
                <div className="space-y-4">
                  {branchesData?.data?.branches?.slice(0, 5).map((branch) => (
                    <div key={branch.id} className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10">
                        <span className="text-xs font-bold text-primary">
                          {branch.branchName.charAt(0)}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{branch.branchName}</p>
                        <p className="text-xs text-muted-foreground truncate">{branch.address}</p>
                      </div>
                      <StatusBadge status={branch.status} />
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Recent Members — members.view */}
        {canSeeMembers && (
        <Card>
          <CardHeader>
            <CardTitle>Recent Members</CardTitle>
            <CardDescription>Latest member registrations</CardDescription>
          </CardHeader>
          <CardContent>
            {membersLoading ? (
              <div className="space-y-4">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="flex items-center gap-4">
                    <Skeleton className="h-10 w-10 rounded-full" />
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-56" />
                    </div>
                    <Skeleton className="h-6 w-16 rounded-full" />
                    <Skeleton className="h-4 w-24" />
                  </div>
                ))}
              </div>
            ) : !membersData?.data?.members?.length ? (
              <p className="text-sm text-muted-foreground text-center py-8">No members found</p>
            ) : (
              <div className="space-y-4">
                {membersData?.data?.members?.map((member) => (
                  <div key={member.id} className="flex items-center gap-4">
                    <Avatar className="h-10 w-10">
                      <AvatarImage src={member.profileImageUrl} />
                      <AvatarFallback className="bg-primary/10 text-primary text-sm font-medium">
                        {getInitials(member.fullName)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{member.fullName}</p>
                      <p className="text-xs text-muted-foreground truncate">{member.email}</p>
                    </div>
                    <StatusBadge status={member.status} />
                    <span className="text-xs text-muted-foreground whitespace-nowrap">
                      {formatDate(member.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        )}
      </div>
    </>
  )
}
