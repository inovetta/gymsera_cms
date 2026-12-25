'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, MoreHorizontal, Plus, Tags } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { StatusBadge } from '@/components/features/status-badge'
import { EmptyState } from '@/components/features/empty-state'
import { ErrorState } from '@/components/features/error-state'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { OptionFormDialog } from '@/components/features/pricing/option-form-dialog'
import { DuplicateOptionDialog } from '@/components/features/pricing/duplicate-option-dialog'
import { PreviewDialog } from '@/components/features/pricing/preview-dialog'
import { ReasonDialog } from '@/components/features/pricing/reason-dialog'
import { plansApi } from '@/lib/api/plans'
import { pricingApi, type PricingOptionPayload, type PricingOptionUpdate } from '@/lib/api/pricing'
import { organizationsApi } from '@/lib/api/organizations'
import { describeRequestError } from '@/lib/api/request-errors'
import { formatCurrency } from '@/lib/utils'
import { planDisplayName } from '@/lib/plans/plan-display'
import { MEMBERSHIP_TYPE_LABEL, hasPricingContract, mayDo, optionDiscountText, optionName, optionTitle, optionsOf, whyNot } from '@/lib/pricing/options'
import type { PricingOption } from '@/lib/pricing/types'
import { useToast } from '@/hooks/use-toast'
import { usePlanAccess } from '@/hooks/use-plan-access'
import { NO_PRICING_OPTION_PERMISSION, denialMessage, planWhere } from '@/lib/plans/plan-access'

/**
 * NEW-432: Manage Pricing. One row per duration and price of a plan: add, edit, deactivate,
 * duplicate, archive and preview. What a person may do comes from the server's allowedActions;
 * the server checks again on every call. Nothing here works out a price.
 */
export default function ManagePricingPage() {
  const { id: planId } = useParams<{ id: string }>()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const access = usePlanAccess()

  const [showArchived, setShowArchived] = useState(false)
  const [formFor, setFormFor] = useState<PricingOption | 'new' | null>(null)
  const [duplicateOf, setDuplicateOf] = useState<PricingOption | null>(null)
  const [deactivating, setDeactivating] = useState<PricingOption | null>(null)
  const [archiving, setArchiving] = useState<PricingOption | null>(null)
  const [previewing, setPreviewing] = useState<PricingOption | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)

  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['plans'], queryFn: () => plansApi.getHostPlans(undefined, undefined, { includeInactive: true }) })
  const { data: branchesData } = useQuery({ queryKey: ['branches'], queryFn: () => organizationsApi.getBranches() })
  const branches = (branchesData?.data?.branches ?? []).filter((b) => (b.status || '').toUpperCase() === 'ACTIVE')
  const plan = (data?.data?.plans ?? []).find((p) => p.id === planId)

  const options = plan ? optionsOf(plan) : []
  const shown = options.filter((o) => showArchived || o.status !== 'ARCHIVED')
  const currency = plan?.currency || undefined
  const money = (amount: number | string, c?: string | null) => formatCurrency(Number(amount), c || currency)

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['plans'] })
  const closeAll = () => { setFormFor(null); setDuplicateOf(null); setDeactivating(null); setArchiving(null); setDialogError(null) }
  const run = (okTitle: string) => ({
    onSuccess: () => { refresh(); closeAll(); toast({ title: okTitle }) },
    onError: (err: unknown) => setDialogError(denialMessage(err, NO_PRICING_OPTION_PERMISSION) ?? describeRequestError(err, 'This was not saved. Please try again.')),
  })

  const saveMutation = useMutation({
    mutationFn: ({ option, body }: { option: PricingOption | 'new'; body: PricingOptionPayload | PricingOptionUpdate }) =>
      option === 'new' ? pricingApi.createOption(planId, body as PricingOptionPayload) : pricingApi.updateOption(planId, option.id, body as PricingOptionUpdate),
    ...run('Pricing option saved'),
  })
  const deactivateMutation = useMutation({
    mutationFn: ({ option, reason }: { option: PricingOption; reason: string }) => pricingApi.deactivateOption(planId, option.id, reason),
    ...run('Option deactivated. New sales stop; current members are not affected.'),
  })
  const archiveMutation = useMutation({
    mutationFn: ({ option, reason }: { option: PricingOption; reason: string }) => pricingApi.archiveOption(planId, option.id, reason),
    ...run('Option archived'),
  })
  const duplicateMutation = useMutation({
    mutationFn: ({ option, changes }: { option: PricingOption; changes: { label?: string; price?: number } }) => pricingApi.duplicateOption(planId, option.id, changes),
    ...run('Draft created'),
  })

  // Writes are checked at the plan's own branch: someone without it sees the prices and no controls.
  const mayManage = !plan || access.tier('plans.pricing.manage', planWhere(plan)) === 'DIRECT'
  const can: typeof mayDo = (p, action, o) => mayManage && mayDo(p, action, o)
  const canAdd = !!plan && can(plan, 'add')
  const supported = !!plan && hasPricingContract(plan)

  return (
    <>
      <Header title="Manage Pricing" description={plan ? planDisplayName(plan.name) : 'Membership plans'} />
      <div className="p-6 animate-fade-in">
        <Link href="/gym/plans" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Membership plans
        </Link>

        {isLoading ? (
          <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 rounded-lg" />)}</div>
        ) : error ? (
          <ErrorState error={error} what="this plan" onRetry={() => refetch()} />
        ) : !plan ? (
          <Alert data-testid="plan-not-found"><AlertDescription>This plan was not found. It may have been deleted.</AlertDescription></Alert>
        ) : !supported ? (
          <Alert data-testid="pricing-unsupported">
            <AlertDescription>
              Durations and prices beyond the plan&apos;s own are not available on this server yet. The plan keeps selling at {money(plan.price)}.
            </AlertDescription>
          </Alert>
        ) : (
          <>
            {!mayManage && <Alert data-testid="pricing-read-only" className="mb-4"><AlertDescription>{access.note ?? `${NO_PRICING_OPTION_PERMISSION} You can see the prices here.`}</AlertDescription></Alert>}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Switch id="show-archived" checked={showArchived} onCheckedChange={setShowArchived} />
                <Label htmlFor="show-archived" className="text-sm">Show archived</Label>
              </div>
              {canAdd && <Button onClick={() => { setDialogError(null); setFormFor('new') }}><Plus className="mr-2 h-4 w-4" />Add option</Button>}
            </div>

            {shown.length === 0 ? (
              <EmptyState
                icon={Tags}
                title="No pricing options yet"
                description={canAdd ? 'Add a duration and a price. Until then the plan sells at its own price.' : 'The plan sells at its own price.'}
                action={canAdd ? <Button onClick={() => { setDialogError(null); setFormFor('new') }}><Plus className="mr-2 h-4 w-4" />Add option</Button> : undefined}
              />
            ) : (
              <div className="space-y-3" data-testid="pricing-options">
                {shown.map((o) => {
                  const archived = o.status === 'ARCHIVED'
                  return (
                    <Card key={o.id} data-testid={`option-${o.id}`} className={archived ? 'opacity-60' : undefined}>
                      <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <p className="font-medium">{optionName(o)}</p>
                          <p className="text-sm text-muted-foreground">
                            {o.displayName ? `${optionTitle(o)} · ` : ''}{MEMBERSHIP_TYPE_LABEL[o.membershipType] ?? o.membershipType}{optionDiscountText(o, (n) => money(n)) ? ` · ${optionDiscountText(o, (n) => money(n))}` : ''}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold" data-testid={`option-price-${o.id}`}>{money(o.price)}</p>
                          {o.effectiveMonthly != null && (
                            <p className="text-xs text-muted-foreground" data-testid={`option-monthly-${o.id}`}>{money(o.effectiveMonthly)} a month</p>
                          )}
                        </div>
                        <StatusBadge status={o.status} />
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${optionTitle(o)}`}><MoreHorizontal className="h-4 w-4" /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setPreviewing(o)}>Preview price</DropdownMenuItem>
                            {!archived && can(plan, 'edit', o) && (
                              <DropdownMenuItem onClick={() => { setDialogError(null); setFormFor(o) }}>Edit</DropdownMenuItem>
                            )}
                            {!archived && can(plan, 'duplicate', o) && (
                              <DropdownMenuItem onClick={() => { setDialogError(null); setDuplicateOf(o) }}>Duplicate</DropdownMenuItem>
                            )}
                            {o.status === 'ACTIVE' && can(plan, 'deactivate', o) && (
                              <DropdownMenuItem onClick={() => { setDialogError(null); setDeactivating(o) }}>Deactivate</DropdownMenuItem>
                            )}
                            {!archived && can(plan, 'archive', o) && (
                              <DropdownMenuItem className="text-destructive" onClick={() => { setDialogError(null); setArchiving(o) }}>Archive</DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </CardContent>
                      {!archived && !can(plan, 'edit', o) && whyNot(plan, 'edit', o) && (
                        <p className="px-4 pb-3 text-xs text-muted-foreground">You cannot change this option.</p>
                      )}
                    </Card>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      <OptionFormDialog
        open={formFor !== null}
        onOpenChange={(o) => !o && closeAll()}
        option={formFor && formFor !== 'new' ? formFor : null}
        currency={currency}
        pending={saveMutation.isPending}
        error={dialogError}
        onSubmit={(body) => formFor && saveMutation.mutate({ option: formFor, body })}
      />
      <DuplicateOptionDialog
        open={!!duplicateOf}
        onOpenChange={(o) => !o && closeAll()}
        option={duplicateOf}
        pending={duplicateMutation.isPending}
        error={dialogError}
        onSubmit={(changes) => duplicateOf && duplicateMutation.mutate({ option: duplicateOf, changes })}
      />
      <ReasonDialog
        open={!!deactivating}
        onOpenChange={(o) => !o && closeAll()}
        title="Deactivate option"
        description="New sales of this option stop. Members who already bought it keep their membership."
        confirmLabel="Deactivate"
        pending={deactivateMutation.isPending}
        error={dialogError}
        onConfirm={(reason) => deactivating && deactivateMutation.mutate({ option: deactivating, reason })}
      />
      <ReasonDialog
        open={!!archiving}
        onOpenChange={(o) => !o && closeAll()}
        title="Archive option"
        description="An archived option is kept in history and cannot be sold again. It cannot be archived while a quote or payment still uses it."
        confirmLabel="Archive"
        pending={archiveMutation.isPending}
        error={dialogError}
        onConfirm={(reason) => archiving && archiveMutation.mutate({ option: archiving, reason })}
      />
      <PreviewDialog
        open={!!previewing}
        onOpenChange={(o) => !o && setPreviewing(null)}
        planId={planId}
        planBranchId={plan?.branchId}
        option={previewing}
        branches={branches}
      />
    </>
  )
}
