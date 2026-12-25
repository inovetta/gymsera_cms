'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, GitBranch, Tags } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { ErrorState } from '@/components/features/error-state'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { plansApi } from '@/lib/api/plans'
import { organizationsApi } from '@/lib/api/organizations'
import { ERROR_COPY_FALLBACK } from '@/lib/api/error-copy'
import { AUDIENCE_CHANGE_WARNING, AUDIENCE_HINT, audienceChoices, scopeFromPlanList } from '@/lib/pricing/audience'
import { NOT_FOUND_COPY, isNotFound, pricingErrorMessage } from '@/lib/pricing/errors'
import { isLastVisiblePlan } from '@/lib/plans/plan-display'
import { EMPTY_PLAN_FORM, PlanForm, createPayload, planSchema, updatePayload, withPriceRules } from '@/lib/plans/plan-form'
import { AUDIENCE_LABEL, hasPricingContract, optionsOf, planAudience } from '@/lib/pricing/options'
import { useToast } from '@/hooks/use-toast'
import { usePlanAccess } from '@/hooks/use-plan-access'
import { NO_PLAN_PERMISSION, NO_PRICE_PERMISSION, SENT_FOR_APPROVAL, denialMessage, isSentForApproval, mayAct, planWhere } from '@/lib/plans/plan-access'

const LAST_VISIBLE_PLAN = ERROR_COPY_FALLBACK.last_visible_plan.en

const SECTIONS = [
  ['basics', 'Basics'],
  ['price', 'Default price'],
  ['fees', 'Fees'],
  ['rules', 'Rules'],
  ['visibility', 'Visibility'],
  ['audience', 'Who can buy'],
] as const

/**
 * NEW-432: create and edit a plan on a full page, in sections, with the actions in a bar that
 * stays on screen. The fields and the bodies are exactly the dialog's (NEW-400); only the
 * place changed. Durations and prices beyond the plan's own are under Manage Pricing.
 */
export function PlanFormPage({ planId }: { planId?: string }) {
  const router = useRouter()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const editing = !!planId

  const plansQuery = useQuery({ queryKey: ['plans'], queryFn: () => plansApi.getHostPlans(undefined, undefined, { includeInactive: true }) })
  const { data: branchesData } = useQuery({ queryKey: ['branches'], queryFn: () => organizationsApi.getBranches() })
  const branches = branchesData?.data?.branches ?? []
  const activeBranches = branches.filter((b) => (b.status || '').toUpperCase() === 'ACTIVE')
  const plans = plansQuery.data?.data?.plans ?? []
  const plan = editing ? plans.find((p) => p.id === planId) : undefined

  const access = usePlanAccess()
  const { organization } = access
  const form = useForm<PlanForm>({ resolver: zodResolver(planSchema), defaultValues: EMPTY_PLAN_FORM })

  // The last plan travellers can see somewhere must stay visible (R-77); the API refuses it too.
  const editLocked = !!plan && isLastVisiblePlan(plan, plans, activeBranches.map((b) => b.id))

  useEffect(() => {
    if (!plan) return
    form.reset({
      name: plan.name,
      description: plan.description || '',
      branchId: plan.branchId || 'gym-wide',
      durationType: plan.durationType,
      durationValue: plan.durationValue,
      price: Number(plan.price),
      joiningFee: Number(plan.joiningFee),
      securityFee: Number(plan.securityFee),
      visitLimit: plan.visitLimit ?? null,
      freezeLimitDays: plan.freezeLimitDays,
      isTrial: plan.isTrial,
      isPublic: !!plan.isPublic || editLocked,
      audience: planAudience(plan),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.id])

  const failed = (fallback: string) => (err: unknown) =>
    toast({ title: 'Error', description: denialMessage(err) ?? pricingErrorMessage(err, fallback), variant: 'destructive' })

  const done = (title: string, description?: string) => {
    queryClient.invalidateQueries({ queryKey: ['plans'] })
    toast({ title, description })
    router.push('/gym/plans')
  }

  // 202: waiting for approval. Nothing was changed, so the plan list is left as it is.
  // The form stays as it is: nothing was saved, so there is nothing to leave and the plan on screen is unchanged.
  const [sentRequest, setSentRequest] = useState(false)
  // Editing the form again clears the notice, so the next click sends a new request on purpose.
  useEffect(() => { const sub = form.watch((_v, info) => { if (info.type === 'change') setSentRequest(false) }); return () => sub.unsubscribe() }, [form])
  const sentForApproval = () => {
    toast({ ...SENT_FOR_APPROVAL })
    setSentRequest(true)
  }

  const createMutation = useMutation({
    mutationFn: (v: PlanForm) => plansApi.createPlan(createPayload(v)),
    onSuccess: (res) => (isSentForApproval(res) ? sentForApproval() : done('Plan created successfully')),
    onError: failed('The plan was not created. Please try again.'),
  })
  const updateMutation = useMutation({
    mutationFn: (v: PlanForm) => plansApi.updatePlan(planId!, withPriceRules(updatePayload(v, plan ? planAudience(plan) : undefined), priceTier, plan)),
    onSuccess: (res, v) => {
      if (isSentForApproval(res)) return sentForApproval()
      // The reply counts the ACTIVE and FROZEN members; say so when the audience was what changed.
      const count = res?.data?.plan?.activeSubscriptionCount ?? plan?.activeSubscriptionCount ?? 0
      const changed = !!plan && v.audience !== planAudience(plan)
      done('Plan updated successfully', changed && count > 0 ? `${count} current member${count === 1 ? '' : 's'} on this plan. ${AUDIENCE_CHANGE_WARNING}` : undefined)
    },
    onError: failed('The plan was not saved. Please try again.'),
  })
  const saving = createMutation.isPending || updateMutation.isPending
  const onSubmit = (v: PlanForm) => (editing ? updateMutation.mutate(v) : createMutation.mutate(v))

  // Edit: the plan's branch, read from the plan row (`branchId`; the server sends no nested `branch`).
  const editBranchLabel = !plan
    ? 'Loading branch…'
    : !plan.branchId
      ? 'Gym-wide (all branches)'
      : branches.find((b) => b.id === plan.branchId)?.branchName ?? plan.branch?.branchName ?? (branchesData ? 'Branch-specific' : 'Loading branch…')
  const chosenBranchId = form.watch('branchId')
  const chosenAudience = form.watch('audience')
  // What this person may do here, from their permissions at the plan's branch (the chosen one on create).
  const where = editing ? (plan ? planWhere(plan) : 'any') : (!chosenBranchId || chosenBranchId === 'gym-wide' ? 'org' : chosenBranchId)
  const mainTier = access.tier(editing ? 'plans.update' : 'plans.create', where)
  // Prices are their own permission when editing; on create they belong to the plan being created.
  const priceTier = editing ? access.tier('plans.price.update', where) : 'DIRECT'
  const priceLocked = editing && priceTier === 'OFF'
  const refused = !access.loading && !mayAct(mainTier) && (!editing || !!plan)
  const needsApproval = mainTier === 'REQUEST'

  // NEW-427: a restricted staff member may write only their own audience; the plan list says which (meta.genderScope).
  const scope = scopeFromPlanList(plansQuery.data)
  const choices = audienceChoices(scope)
  useEffect(() => {
    // Create only: a restricted staff member's default is their own audience (EVERYONE is not allowed).
    if (!editing && plansQuery.isSuccess && !choices.includes(chosenAudience)) form.setValue('audience', choices[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, plansQuery.isSuccess, scope])
  // Create: someone who may not create a gym-wide plan starts on a branch where they may.
  const firstCreatable = organization && !editing ? activeBranches.find((b) => mayAct(access.tier('plans.create', b.id)))?.id : undefined
  useEffect(() => {
    if (!editing && organization && chosenBranchId === 'gym-wide' && !mayAct(access.tier('plans.create', 'org')) && firstCreatable) {
      form.setValue('branchId', firstCreatable)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, organization, firstCreatable, chosenBranchId])
  const audienceChanged = editing && !!plan && chosenAudience !== planAudience(plan)
  const showAudienceWarning = audienceChanged && (plan?.activeSubscriptionCount ?? 1) > 0
  const formCurrency =
    (plan?.currency && plan.branchId === (chosenBranchId === 'gym-wide' ? undefined : chosenBranchId) ? plan.currency : null) ||
    activeBranches.find((b) => b.id === chosenBranchId)?.currency ||
    plan?.currency ||
    branches[0]?.currency ||
    null

  const missing = editing && !plansQuery.isLoading && !plansQuery.error && !plan
  // An out-of-scope plan is a 404 from the server: a normal not-found state, not a failure.
  const loadNotFound = !!plansQuery.error && isNotFound(plansQuery.error)
  const withOptions = !!plan && hasPricingContract(plan) && optionsOf(plan).length > 0

  return (
    <>
      <Header title={editing ? 'Edit Plan' : 'Create Membership Plan'} description="Membership plans" />
      <div className="p-6 animate-fade-in">
        <div>
          <div className="mx-auto max-w-3xl">
            <Link href="/gym/plans" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-4 w-4" /> Membership plans
            </Link>

            {editing && plansQuery.isLoading ? (
              <div className="space-y-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-40 rounded-lg" />)}</div>
            ) : loadNotFound ? (
              <Alert data-testid="plan-not-found"><AlertDescription>{NOT_FOUND_COPY}</AlertDescription></Alert>
            ) : plansQuery.error ? (
              <ErrorState error={plansQuery.error} what="this plan" onRetry={() => plansQuery.refetch()} />
            ) : missing ? (
              <Alert data-testid="plan-not-found"><AlertDescription>This plan was not found. It may have been deleted.</AlertDescription></Alert>
            ) : (
              <Form {...form}>
                <form id="plan-form" onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                  {refused && <Alert data-testid="plan-refused"><AlertDescription>{access.note ?? NO_PLAN_PERMISSION}</AlertDescription></Alert>}
                  {sentRequest && (
                    <Alert data-testid="plan-sent-for-approval"><AlertDescription>
                      {SENT_FOR_APPROVAL.title}. {SENT_FOR_APPROVAL.description} <Link href="/gym/plans" className="underline">Back to the plans</Link>
                    </AlertDescription></Alert>
                  )}
                  {needsApproval && !refused && !sentRequest && (
                    <Alert data-testid="plan-needs-approval"><AlertDescription>
                      {editing ? 'Your changes to this plan are sent for approval.' : 'This plan is sent for approval.'} Nothing changes until someone approves it.
                    </AlertDescription></Alert>
                  )}
                  <nav aria-label="Sections" className="flex flex-wrap gap-2 text-sm">
                    {SECTIONS.map(([id, label]) => (
                      <a key={id} href={`#section-${id}`} className="rounded-full border px-3 py-1 text-muted-foreground hover:bg-muted hover:text-foreground">{label}</a>
                    ))}
                  </nav>

                  <Card id="section-basics" data-testid="section-basics">
                    <CardHeader><CardTitle className="text-base">Basics</CardTitle></CardHeader>
                    <CardContent className="space-y-4">
                      <FormField control={form.control} name="name" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Plan Name *</FormLabel>
                          <FormControl><Input placeholder="Monthly Basic" {...field} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="description" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Description</FormLabel>
                          <FormControl><Textarea placeholder="Plan details..." rows={2} {...field} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="branchId" render={({ field }) => (
                        <FormItem>
                          <FormLabel className="flex items-center gap-1.5"><GitBranch className="h-3.5 w-3.5" /> Branch</FormLabel>
                          {editing ? (
                            /* Read-only on edit: the label comes straight from the plan row, not from a Select value that can be reset to '' (Radix's hidden native select does that when its options lag the value). */
                            <FormControl><Input readOnly disabled value={editBranchLabel} data-testid="plan-branch-readonly" /></FormControl>
                          ) : (
                          <Select onValueChange={field.onChange} value={field.value ?? ''}>
                            <FormControl><SelectTrigger><SelectValue placeholder="Gym-wide (applies to all branches)" /></SelectTrigger></FormControl>
                            <SelectContent>
                              <SelectItem value="gym-wide">Gym-wide (all branches)</SelectItem>
                              {branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.branchName}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          )}
                          <p className="text-xs text-muted-foreground">
                            {editing ? 'A plan keeps its branch. Create a new plan for another branch.' : 'Gym-wide plans are shown to all members regardless of branch.'}
                          </p>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="isTrial" render={({ field }) => (
                        <FormItem className="flex items-center justify-between rounded-lg border p-3">
                          <div>
                            <FormLabel className="text-sm font-medium">Trial Plan</FormLabel>
                            <p className="text-xs text-muted-foreground">Mark this as a free trial offer</p>
                          </div>
                          <FormControl><Switch checked={field.value} onCheckedChange={field.onChange} /></FormControl>
                        </FormItem>
                      )} />
                    </CardContent>
                  </Card>

                  <Card id="section-price" data-testid="section-price">
                    <CardHeader>
                      <CardTitle className="text-base">Default price and duration</CardTitle>
                      <CardDescription>
                        {withOptions
                          ? 'Older app versions sell this one price. Other durations and prices are under Manage Pricing.'
                          : 'What members pay for this plan.'}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-3">
                        <FormField control={form.control} name="durationType" render={({ field }) => (
                          <FormItem>
                            <FormLabel>Duration Type *</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                              <SelectContent>
                                <SelectItem value="DAILY">Daily</SelectItem>
                                <SelectItem value="WEEKLY">Weekly</SelectItem>
                                <SelectItem value="MONTHLY">Monthly</SelectItem>
                                <SelectItem value="QUARTERLY">Quarterly (3 months)</SelectItem>
                                <SelectItem value="YEARLY">Yearly</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )} />
                        <FormField control={form.control} name="durationValue" render={({ field }) => (
                          <FormItem>
                            <FormLabel>Duration Value *</FormLabel>
                            <FormControl><Input type="number" min="1" {...field} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                        <FormField control={form.control} name="price" render={({ field }) => (
                          <FormItem>
                            <FormLabel>{formCurrency ? `Price (${formCurrency}) *` : 'Price *'}</FormLabel>
                            <FormControl><Input type="number" min="0" step="0.01" disabled={priceLocked} {...field} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                      </div>
                      {priceLocked && <p className="text-xs text-muted-foreground" data-testid="price-locked">{NO_PRICE_PERMISSION}</p>}
                      {editing && plan && hasPricingContract(plan) && (
                        <Link href={`/gym/plans/${plan.id}/pricing`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                          <Tags className="mr-2 h-4 w-4" />Manage Pricing
                        </Link>
                      )}
                    </CardContent>
                  </Card>

                  <Card id="section-fees" data-testid="section-fees">
                    <CardHeader><CardTitle className="text-base">Fees</CardTitle></CardHeader>
                    <CardContent className="grid gap-4 sm:grid-cols-2">
                      <FormField control={form.control} name="joiningFee" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Joining Fee</FormLabel>
                          <FormControl><Input type="number" min="0" step="0.01" disabled={priceLocked} {...field} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="securityFee" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Security Fee</FormLabel>
                          <FormControl><Input type="number" min="0" step="0.01" disabled={priceLocked} {...field} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    </CardContent>
                  </Card>

                  <Card id="section-rules" data-testid="section-rules">
                    <CardHeader><CardTitle className="text-base">Rules</CardTitle></CardHeader>
                    <CardContent className="grid gap-4 sm:grid-cols-2">
                      <FormField control={form.control} name="visitLimit" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Visit Limit (optional)</FormLabel>
                          <FormControl><Input type="number" min="0" placeholder="Unlimited" {...field} value={field.value ?? ''} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="freezeLimitDays" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Freeze Limit (days)</FormLabel>
                          <FormControl><Input type="number" min="0" {...field} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    </CardContent>
                  </Card>

                  <Card id="section-visibility" data-testid="section-visibility">
                    <CardHeader><CardTitle className="text-base">Visibility</CardTitle></CardHeader>
                    <CardContent>
                      <FormField control={form.control} name="isPublic" render={({ field }) => (
                        <FormItem className="flex items-center justify-between rounded-lg border p-3">
                          <div>
                            <FormLabel className="text-sm font-medium">Show to Travellers</FormLabel>
                            <p className="text-xs text-muted-foreground">{editLocked ? LAST_VISIBLE_PLAN : 'Visible in the traveller listing'}</p>
                          </div>
                          <FormControl>
                            <Switch aria-label="Show to Travellers" checked={field.value} disabled={editLocked} onCheckedChange={field.onChange} />
                          </FormControl>
                        </FormItem>
                      )} />
                    </CardContent>
                  </Card>

                  <Card id="section-audience" data-testid="section-audience">
                    <CardHeader>
                      <CardTitle className="text-base">Who can buy</CardTitle>
                      <CardDescription>Who this plan is offered to. It never affects check-in or device access.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <FormField control={form.control} name="audience" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Audience</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value} disabled={!plansQuery.isSuccess}>
                            <FormControl><SelectTrigger aria-label="Audience"><SelectValue /></SelectTrigger></FormControl>
                            <SelectContent>
                              {(field.value && !choices.includes(field.value) ? [field.value, ...choices] : choices).map((a) => (
                                <SelectItem key={a} value={a} disabled={!choices.includes(a)}>{AUDIENCE_LABEL[a]}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="text-xs text-muted-foreground" data-testid="audience-hint">{AUDIENCE_HINT}</p>
                          <FormMessage />
                        </FormItem>
                      )} />
                      {showAudienceWarning && (
                        <Alert data-testid="audience-warning">
                          <AlertDescription>
                            {plan?.activeSubscriptionCount ? `${plan.activeSubscriptionCount} current member${plan.activeSubscriptionCount === 1 ? '' : 's'} on this plan. ` : ''}
                            {AUDIENCE_CHANGE_WARNING}
                          </AlertDescription>
                        </Alert>
                      )}
                    </CardContent>
                  </Card>
                </form>
              </Form>
            )}
          </div>
        </div>

        {!missing && !plansQuery.error && (
          <div className="sticky bottom-0 z-20 -mx-6 -mb-6 mt-6 border-t bg-background px-6 py-3" data-testid="plan-form-actions">
            <div className="mx-auto flex max-w-3xl justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => router.push('/gym/plans')}>Cancel</Button>
              <Button type="submit" form="plan-form" loading={saving} disabled={(editing && !plan) || refused || access.loading || sentRequest}>
                {needsApproval ? 'Send for approval' : editing ? 'Save Changes' : 'Create Plan'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
