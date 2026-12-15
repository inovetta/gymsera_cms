'use client'

import { useEffect } from 'react'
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
import { plainRequestError } from '@/lib/api/request-errors'
import { isLastVisiblePlan } from '@/lib/plans/plan-display'
import { EMPTY_PLAN_FORM, PlanForm, createPayload, planSchema, updatePayload } from '@/lib/plans/plan-form'
import { hasPricingContract, optionsOf } from '@/lib/pricing/options'
import { useToast } from '@/hooks/use-toast'

const LAST_VISIBLE_PLAN = ERROR_COPY_FALLBACK.last_visible_plan.en

const SECTIONS = [
  ['basics', 'Basics'],
  ['price', 'Default price'],
  ['fees', 'Fees'],
  ['rules', 'Rules'],
  ['visibility', 'Visibility'],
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

  const plansQuery = useQuery({ queryKey: ['plans'], queryFn: () => plansApi.getHostPlans() })
  const { data: branchesData } = useQuery({ queryKey: ['branches'], queryFn: () => organizationsApi.getBranches() })
  const branches = branchesData?.data?.branches ?? []
  const activeBranches = branches.filter((b) => (b.status || '').toUpperCase() === 'ACTIVE')
  const plans = plansQuery.data?.data?.plans ?? []
  const plan = editing ? plans.find((p) => p.id === planId) : undefined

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
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.id])

  const failed = (fallback: string) => (err: unknown) =>
    toast({ title: 'Error', description: plainRequestError(err, fallback), variant: 'destructive' })

  const done = (title: string) => {
    queryClient.invalidateQueries({ queryKey: ['plans'] })
    toast({ title })
    router.push('/gym/plans')
  }

  const createMutation = useMutation({
    mutationFn: (v: PlanForm) => plansApi.createPlan(createPayload(v)),
    onSuccess: () => done('Plan created successfully'),
    onError: failed('The plan was not created. Please try again.'),
  })
  const updateMutation = useMutation({
    mutationFn: (v: PlanForm) => plansApi.updatePlan(planId!, updatePayload(v)),
    onSuccess: () => done('Plan updated successfully'),
    onError: failed('The plan was not saved. Please try again.'),
  })
  const saving = createMutation.isPending || updateMutation.isPending
  const onSubmit = (v: PlanForm) => (editing ? updateMutation.mutate(v) : createMutation.mutate(v))

  const chosenBranchId = form.watch('branchId')
  const formCurrency =
    (plan?.currency && plan.branchId === (chosenBranchId === 'gym-wide' ? undefined : chosenBranchId) ? plan.currency : null) ||
    activeBranches.find((b) => b.id === chosenBranchId)?.currency ||
    plan?.currency ||
    branches[0]?.currency ||
    null

  const missing = editing && !plansQuery.isLoading && !plansQuery.error && !plan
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
            ) : plansQuery.error ? (
              <ErrorState error={plansQuery.error} what="this plan" onRetry={() => plansQuery.refetch()} />
            ) : missing ? (
              <Alert data-testid="plan-not-found"><AlertDescription>This plan was not found. It may have been deleted.</AlertDescription></Alert>
            ) : (
              <Form {...form}>
                <form id="plan-form" onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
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
                          <Select onValueChange={field.onChange} value={field.value ?? ''} disabled={editing}>
                            <FormControl><SelectTrigger><SelectValue placeholder="Gym-wide (applies to all branches)" /></SelectTrigger></FormControl>
                            <SelectContent>
                              <SelectItem value="gym-wide">Gym-wide (all branches)</SelectItem>
                              {branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.branchName}</SelectItem>)}
                            </SelectContent>
                          </Select>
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
                            <FormControl><Input type="number" min="0" step="0.01" {...field} /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                      </div>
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
                          <FormControl><Input type="number" min="0" step="0.01" {...field} /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="securityFee" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Security Fee</FormLabel>
                          <FormControl><Input type="number" min="0" step="0.01" {...field} /></FormControl>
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
                </form>
              </Form>
            )}
          </div>
        </div>

        {!missing && !plansQuery.error && (
          <div className="sticky bottom-0 z-20 -mx-6 -mb-6 mt-6 border-t bg-background px-6 py-3" data-testid="plan-form-actions">
            <div className="mx-auto flex max-w-3xl justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => router.push('/gym/plans')}>Cancel</Button>
              <Button type="submit" form="plan-form" loading={saving} disabled={editing && !plan}>
                {editing ? 'Save Changes' : 'Create Plan'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
