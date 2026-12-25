'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, MoreHorizontal, CreditCard, Clock, DollarSign, GitBranch, Eye, EyeOff } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { PageHeader } from '@/components/features/page-header'
import { StatusBadge } from '@/components/features/status-badge'
import { ConfirmDialog } from '@/components/features/confirm-dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { EmptyState } from '@/components/features/empty-state'
import { ErrorState } from '@/components/features/error-state'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { plansApi } from '@/lib/api/plans'
import { organizationsApi } from '@/lib/api/organizations'
import { MembershipPlan } from '@/types'
import { formatCurrency } from '@/lib/utils'
import { ERROR_COPY_FALLBACK } from '@/lib/api/error-copy'
import { audienceFilterChoices, scopeFromPlanList } from '@/lib/pricing/audience'
import { NOT_FOUND_COPY, isNotFound, pricingErrorMessage } from '@/lib/pricing/errors'
import type { PlanAudience } from '@/lib/pricing/types'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { branchesWithoutVisiblePlan, isDeletedPlan, isLastVisiblePlan, isTravellerVisible, planDisplayName, planDurationLabel } from '@/lib/plans/plan-display'
import { AUDIENCE_LABEL, planAudience, cardPrice, hasPricingContract, optionDuration, visibleOptions, visibleSavings, mayDo } from '@/lib/pricing/options'
import { useToast } from '@/hooks/use-toast'
import { usePlanAccess } from '@/hooks/use-plan-access'
import { SENT_FOR_APPROVAL, denialMessage, isSentForApproval, mayAct, planWhere, type PlanTier } from '@/lib/plans/plan-access'

const durationColors: Record<string, string> = {
  DAILY: 'from-blue-500 to-blue-600',
  WEEKLY: 'from-green-500 to-green-600',
  MONTHLY: 'from-purple-500 to-purple-600',
  QUARTERLY: 'from-orange-500 to-orange-600',
  YEARLY: 'from-rose-500 to-rose-600',
}

const LAST_VISIBLE_PLAN = ERROR_COPY_FALLBACK.last_visible_plan.en
const VISIBLE_PLAN_REQUIRED = ERROR_COPY_FALLBACK.visible_plan_required.en

function PlanCard({ plan, branchName, tiers, onEdit, onPricing, onDelete, onToggle, onTogglePublic }: {
  plan: MembershipPlan
  /** The host list sends only `branchId`: the page looks the name up. */
  branchName?: string
  /** What this person may do with this plan (from their permissions at its branch). */
  tiers: { update: PlanTier; archive: PlanTier; pricing: PlanTier }
  onEdit: (p: MembershipPlan) => void
  onPricing: (p: MembershipPlan) => void
  onDelete: (p: MembershipPlan) => void
  onToggle: (p: MembershipPlan) => void
  onTogglePublic: (p: MembershipPlan) => void
}) {
  const gradient = durationColors[plan.durationType] || 'from-gray-500 to-gray-600'
  const visible = isTravellerVisible(plan)
  // NEW-405: a deleted plan (status INACTIVE) has no action: edit, status and delete all answer
  // "Plan not found" (membership-plan.service.js), and no route brings it back. A deactivated plan
  // keeps status ACTIVE with isDeactivated, and POST /:id/status reactivates it.
  const deleted = isDeletedPlan(plan)
  const deactivated = !!plan.isDeactivated
  const money = (amount: number | string) => formatCurrency(Number(amount), plan.currency || undefined)
  // NEW-432: "from" and savings are the server's; a plan without options keeps its own price.
  const price = cardPrice(plan)
  const saving = visibleSavings(plan)
  const options = visibleOptions(plan)
  const ask = (tier: PlanTier) => (tier === 'REQUEST' ? ' (needs approval)' : '')
  const showPricing = tiers.pricing === 'DIRECT' && hasPricingContract(plan) && (mayDo(plan, 'add') || mayDo(plan, 'edit') || visibleOptions(plan).length > 0)
  const hasActions = mayAct(tiers.update) || showPricing || mayAct(tiers.archive)

  return (
    <Card data-testid={`plan-card-${plan.id}`} className="overflow-hidden hover:shadow-md transition-shadow">
      <div className={`bg-gradient-to-r ${gradient} p-4 text-white`}>
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-bold text-lg">{planDisplayName(plan.name)}</h3>
            <p className="text-white/80 text-sm">{planDurationLabel(plan.durationType, plan.durationValue)}</p>
          </div>
          {!deleted && hasActions && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="text-white hover:bg-white/20" aria-label={`Actions for ${planDisplayName(plan.name)}`}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {mayAct(tiers.update) && <DropdownMenuItem onClick={() => onEdit(plan)}>Edit Plan{ask(tiers.update)}</DropdownMenuItem>}
                {/* NEW-432: the server's allowedActions decides; an API without pricing options offers nothing. */}
                {showPricing && <DropdownMenuItem onClick={() => onPricing(plan)}>Manage Pricing</DropdownMenuItem>}
                {mayAct(tiers.update) && (
                  <DropdownMenuItem onClick={() => onTogglePublic(plan)}>
                    {plan.isPublic ? 'Hide from Travellers' : 'Show to Travellers'}{ask(tiers.update)}
                  </DropdownMenuItem>
                )}
                {mayAct(tiers.update) && (
                  <DropdownMenuItem onClick={() => onToggle(plan)}>
                    {deactivated ? 'Activate' : 'Deactivate'}{ask(tiers.update)}
                  </DropdownMenuItem>
                )}
                {mayAct(tiers.archive) && <DropdownMenuItem className="text-destructive" onClick={() => onDelete(plan)}>Delete Plan{ask(tiers.archive)}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        <p className="text-3xl font-bold mt-2" data-testid={`plan-price-${plan.id}`}>
          {price.from && <span className="mr-1 text-base font-medium text-white/80">From</span>}
          {money(price.amount)}
        </p>
        {saving && (
          <p className="mt-1 text-xs text-white/90" data-testid={`plan-savings-${plan.id}`}>
            Save {money(saving.amount)}{saving.comparisonLabel ? ` ${saving.comparisonLabel}` : ''}
          </p>
        )}
      </div>
      <CardContent className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {plan.branchId ? (
            <>
              <GitBranch className="h-3.5 w-3.5 text-muted-foreground" />
              <Badge variant="outline" className="text-xs">{plan.branch?.branchName ?? branchName ?? 'Branch-specific'}</Badge>
            </>
          ) : (
            <Badge variant="secondary" className="text-xs">Gym-wide</Badge>
          )}
          {plan.audience && plan.audience !== 'EVERYONE' && (
            <Badge variant="outline" className="text-xs" data-testid={`plan-audience-${plan.id}`}>{AUDIENCE_LABEL[planAudience(plan)]}</Badge>
          )}
          {/* NEW-112: travellers see a plan only when it is active and shown to them (R-77). */}
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${visible ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'}`}>
            {visible ? <Eye className="h-3 w-3" aria-hidden="true" /> : <EyeOff className="h-3 w-3" aria-hidden="true" />}
            {visible ? 'Shown to travellers' : 'Hidden from travellers'}
          </span>
        </div>
        {plan.description && <p className="text-sm text-muted-foreground">{plan.description}</p>}

        {options.length > 0 && (
          <ul className="space-y-1 text-sm" data-testid={`plan-options-${plan.id}`} aria-label="Durations and prices">
            {options.slice(0, 4).map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-2">
                <span className={o.status === 'ACTIVE' ? '' : 'text-muted-foreground'}>
                  {optionDuration(o)}{o.membershipType === 'FAMILY' ? ' · Family' : ''}{o.status !== 'ACTIVE' ? ` (${o.status.toLowerCase()})` : ''}
                </span>
                <span className="font-medium">{money(o.price)}</span>
              </li>
            ))}
            {options.length > 4 && <li className="text-xs text-muted-foreground">+{options.length - 4} more</li>}
          </ul>
        )}

        <div className="grid grid-cols-2 gap-2 text-sm">
          {Number(plan.joiningFee) > 0 && (
            <div className="flex items-center gap-1 text-muted-foreground">
              <DollarSign className="h-3.5 w-3.5" />
              <span>Joining: {money(plan.joiningFee)}</span>
            </div>
          )}
          {Number(plan.securityFee) > 0 && (
            <div className="flex items-center gap-1 text-muted-foreground">
              <DollarSign className="h-3.5 w-3.5" />
              <span>Security: {money(plan.securityFee)}</span>
            </div>
          )}
          {plan.visitLimit && (
            <div className="flex items-center gap-1 text-muted-foreground">
              <Clock className="h-3.5 w-3.5" />
              <span>{plan.visitLimit} visits</span>
            </div>
          )}
          {plan.freezeLimitDays > 0 && (
            <div className="flex items-center gap-1 text-muted-foreground">
              <Clock className="h-3.5 w-3.5" />
              <span>Freeze: {plan.freezeLimitDays}d</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between">
          <StatusBadge status={deleted || deactivated ? 'INACTIVE' : plan.status} />
          {plan.isTrial && <span className="text-xs bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 px-2 py-0.5 rounded-full">Trial</span>}
        </div>
      </CardContent>
    </Card>
  )
}

export default function PlansPage() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const router = useRouter()
  const access = usePlanAccess()
  const mayCreate = mayAct(access.tier('plans.create', 'any'))
  const tiersFor = (plan: MembershipPlan) => ({
    update: access.tier('plans.update', planWhere(plan)),
    archive: access.tier('plans.archive', planWhere(plan)),
    pricing: access.tier('plans.pricing.manage', planWhere(plan)),
  })
  const [deletePlan, setDeletePlan] = useState<MembershipPlan | null>(null)
  const [publicTarget, setPublicTarget] = useState<MembershipPlan | null>(null)
  // The last plan travellers can see somewhere: refused before sending, with the API's own copy.
  const [mustStayVisible, setMustStayVisible] = useState<string | null>(null)

  const [audienceFilter, setAudienceFilter] = useState<PlanAudience | 'all'>('all')
  const { data, isLoading, error: loadError, refetch } = useQuery({
    queryKey: ['plans'],
    queryFn: () => plansApi.getHostPlans(undefined, undefined, { includeInactive: true }),
  })
  // NEW-427: a restricted staff member sees only their audience and Everyone; the server says which (meta.genderScope).
  const filterChoices = audienceFilterChoices(scopeFromPlanList(data))

  const { data: branchesData } = useQuery({
    queryKey: ['branches'],
    queryFn: () => organizationsApi.getBranches(),
  })
  const branches = branchesData?.data?.branches ?? []
  const activeBranches = branches.filter((b) => (b.status || '').toUpperCase() === 'ACTIVE')

  const failed = (fallback: string) => (err: unknown) =>
    toast({ title: 'Error', description: denialMessage(err) ?? pricingErrorMessage(err, fallback), variant: 'destructive' })
  // 202: the change is waiting for approval. Say so; the plan on screen is not changed, so nothing is refreshed.
  const sentForApproval = () => toast({ ...SENT_FOR_APPROVAL })

  const toggleMutation = useMutation({
    mutationFn: (id: string) => plansApi.togglePlanStatus(id),
    onSuccess: (res) => {
      if (isSentForApproval(res)) return sentForApproval()
      queryClient.invalidateQueries({ queryKey: ['plans'] })
      toast({ title: 'Plan status updated' })
    },
    onError: failed('The plan status was not changed. Please try again.'),
  })

  const publicMutation = useMutation({
    mutationFn: (plan: MembershipPlan) => plansApi.togglePlanPublic(plan.id),
    onSuccess: (res, plan) => {
      setPublicTarget(null)
      if (isSentForApproval(res)) return sentForApproval()
      queryClient.invalidateQueries({ queryKey: ['plans'] })
      toast({ title: plan.isPublic ? 'Plan hidden from travellers.' : 'Plan is now visible to travellers.' })
    },
    onError: (err) => {
      setPublicTarget(null)
      failed('The plan was not changed. Please try again.')(err)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => plansApi.deletePlan(id),
    onSuccess: (res) => {
      setDeletePlan(null)
      if (isSentForApproval(res)) return sentForApproval()
      queryClient.invalidateQueries({ queryKey: ['plans'] })
      toast({ title: 'Plan deleted' })
    },
    onError: (err) => {
      setDeletePlan(null)
      failed('The plan was not deleted. Please try again.')(err)
    },
  })

  const openCreate = () => router.push('/gym/plans/new')
  const openEdit = (plan: MembershipPlan) => router.push(`/gym/plans/${plan.id}/edit`)
  const openPricing = (plan: MembershipPlan) => router.push(`/gym/plans/${plan.id}/pricing`)

  const allPlans = data?.data?.plans ?? []
  // The list is filtered here, so the lock and branch checks below still see every plan.
  const plans = allPlans
  const shownPlans = audienceFilter === 'all' ? allPlans : allPlans.filter((p) => planAudience(p) === audienceFilter)
  const hasAudiences = allPlans.some((p) => !!p.audience)
  const branchIds = activeBranches.map((b) => b.id)
  const mustStay = (plan: MembershipPlan) => isLastVisiblePlan(plan, plans, branchIds)
  const notLive = branchesWithoutVisiblePlan(activeBranches, plans)
  const guard = (plan: MembershipPlan, run: () => void) => {
    if (mustStay(plan)) setMustStayVisible(LAST_VISIBLE_PLAN)
    else run()
  }

  return (
    <>
      <Header title="Membership Plans" description="Manage pricing and membership tiers" />
      <div className="p-6 animate-fade-in">
        <PageHeader
          title="Membership Plans"
          description={`${plans.length} plan${plans.length !== 1 ? 's' : ''} total`}
          action={mayCreate ? <Button onClick={openCreate}><Plus className="h-4 w-4 mr-2" />Create Plan</Button> : undefined}
        />

        {access.note && <Alert data-testid="plans-read-only" className="mb-4"><AlertDescription>{access.note}</AlertDescription></Alert>}

        {/* R-77: a branch is live for travellers only with at least one plan shown to them. */}
        {!isLoading && !loadError && notLive.length > 0 && (
          <Alert data-testid="branches-not-live" className="mb-4">
            <AlertDescription>
              Travellers do not see {notLive.map((b) => b.branchName).join(', ')} yet: no plan there is shown to travellers.{' '}
              {VISIBLE_PLAN_REQUIRED}
            </AlertDescription>
          </Alert>
        )}

        {hasAudiences && (
          <div className="mb-4 flex items-center gap-2" data-testid="audience-filter">
            <span className="text-sm text-muted-foreground">Audience</span>
            <Select value={audienceFilter} onValueChange={(v) => setAudienceFilter(v as PlanAudience | 'all')}>
              <SelectTrigger className="w-44" aria-label="Filter by audience"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All audiences</SelectItem>
                {filterChoices.map((a) => <SelectItem key={a} value={a}>{AUDIENCE_LABEL[a]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}

        {isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-64 rounded-lg" />)}
          </div>
        ) : loadError && isNotFound(loadError) ? (
          <Alert data-testid="plans-not-found"><AlertDescription>{NOT_FOUND_COPY}</AlertDescription></Alert>
        ) : loadError ? (
          <ErrorState error={loadError} what="your membership plans" onRetry={() => refetch()} />
        ) : plans.length === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="No plans yet"
            description="Create your first membership plan to start enrolling members"
            action={mayCreate ? <Button onClick={openCreate}><Plus className="h-4 w-4 mr-2" />Create Plan</Button> : undefined}
          />
        ) : shownPlans.length === 0 ? (
          <EmptyState icon={CreditCard} title="No plans for this audience" description="Try another audience." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shownPlans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                branchName={plan.branchId ? branches.find((b) => b.id === plan.branchId)?.branchName : undefined}
                tiers={tiersFor(plan)}
                onEdit={openEdit}
                onPricing={openPricing}
                onDelete={(p) => guard(p, () => setDeletePlan(p))}
                onToggle={(p) => (p.isDeactivated ? toggleMutation.mutate(p.id) : guard(p, () => toggleMutation.mutate(p.id)))}
                onTogglePublic={(p) => (p.isPublic ? guard(p, () => setPublicTarget(p)) : setPublicTarget(p))}
              />
            ))}
          </div>
        )}
      </div>

      {/* Show to / hide from travellers (mobile host_plans_tab.dart _togglePublic) */}
      <ConfirmDialog
        open={!!publicTarget}
        onOpenChange={(open) => !open && setPublicTarget(null)}
        title={publicTarget?.isPublic ? 'Hide from Travellers' : 'Show to Travellers'}
        description={
          publicTarget?.isPublic
            ? `Hide "${planDisplayName(publicTarget?.name)}" from travellers on GymsEra? It stays available for walk-in enrolments at the gym.`
            : `Make "${planDisplayName(publicTarget?.name)}" visible to travellers on GymsEra?`
        }
        confirmLabel={publicTarget?.isPublic ? 'Hide Plan' : 'Make Public'}
        variant="default"
        loading={publicMutation.isPending}
        onConfirm={() => publicTarget && publicMutation.mutate(publicTarget)}
      />

      <AlertDialog open={!!mustStayVisible} onOpenChange={(open) => !open && setMustStayVisible(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>This plan must stay visible</AlertDialogTitle>
            <AlertDialogDescription>{mustStayVisible}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setMustStayVisible(null)}>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirmation */}
      <ConfirmDialog
        open={!!deletePlan}
        onOpenChange={(open) => !open && setDeletePlan(null)}
        title="Delete Plan"
        description={`Are you sure you want to delete "${planDisplayName(deletePlan?.name)}"? ${deletePlan && tiersFor(deletePlan).archive === 'REQUEST' ? 'It is sent for approval and stays as it is until someone approves it.' : 'This action cannot be undone.'}`}
        confirmLabel="Delete Plan"
        onConfirm={() => deletePlan && deleteMutation.mutate(deletePlan.id)}
        loading={deleteMutation.isPending}
      />
    </>
  )
}
