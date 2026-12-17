'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { FamilyShell } from '@/components/features/family/family-shell'
import { PricingRulesEditor, draftsToRules, emptyRule, ruleToDraft, rulesFilled, type RuleDraft } from '@/components/features/family/pricing-rules-editor'
import { SELECT_CLASS } from '@/components/features/family/select-class'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { familyApi, type FamilyPlanBody, type FamilyPlanStatus, type FamilyPricingMethod } from '@/lib/api/family'
import { familyErrorMessage, fieldErrors } from '@/lib/family/errors'
import { METHOD_HELP, METHOD_LABEL } from '@/lib/family/view'
import { useFamilyAccess } from '@/hooks/use-family-access'
import { useFamilyOptions } from '@/hooks/use-family-options'
import { useToast } from '@/hooks/use-toast'

const METHODS = Object.keys(METHOD_LABEL) as FamilyPricingMethod[]
const STATUSES: FamilyPlanStatus[] = ['DRAFT', 'ACTIVE', 'INACTIVE']
const intOrNull = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v) : null)

/**
 * NEW-434 §2: create and edit a family plan on a full page. The server checks every rule (sizes, gaps, overlaps,
 * duplicates, amounts, the FAMILY option) and names the field: each message is shown under its field. The CMS
 * only turns the typed text into the contract's body; it never works out a price.
 */
export function FamilyPlanFormPage({ planId }: { planId?: string }) {
  const router = useRouter()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const access = useFamilyAccess()
  const editing = !!planId

  const existing = useQuery({ queryKey: ['family-plan', planId], queryFn: () => familyApi.getPlan(planId as string), enabled: editing, retry: false })
  const plan = existing.data && existing.data.available ? existing.data.data.data?.plan : undefined

  const [branchId, setBranchId] = useState('')
  const [name, setName] = useState('')
  const [pricingOptionId, setPricingOptionId] = useState('')
  const [method, setMethod] = useState<FamilyPricingMethod>('PERCENT_BY_SIZE')
  const [rules, setRules] = useState<RuleDraft[]>([emptyRule('PERCENT_BY_SIZE')])
  const [capacity, setCapacity] = useState('')
  const [minMembers, setMinMembers] = useState('')
  const [maxMembers, setMaxMembers] = useState('')
  const [underfilled, setUnderfilled] = useState(false)
  const [status, setStatus] = useState<FamilyPlanStatus>('DRAFT')
  const [seeded, setSeeded] = useState(false)

  useEffect(() => {
    if (!plan || seeded) return
    setSeeded(true)
    setBranchId(plan.branchId); setName(plan.name); setPricingOptionId(plan.pricingOptionId); setMethod(plan.pricingMethod)
    setRules((plan.pricingRules ?? []).map(ruleToDraft)); setCapacity(String(plan.capacity))
    setMinMembers(plan.minMembers != null ? String(plan.minMembers) : ''); setMaxMembers(plan.maxMembers != null ? String(plan.maxMembers) : '')
    setUnderfilled(!!plan.allowUnderfilledActivation); setStatus(plan.status)
  }, [plan, seeded])

  const branches = access.manageBranches
  const effectiveBranch = branchId || (editing ? '' : branches[0]?.id ?? '')

  // FAMILY pricing options of the plans at this branch: the server rejects anything else.
  const { options } = useFamilyOptions(effectiveBranch)

  const save = useMutation({
    mutationFn: () => {
      const cap = intOrNull(capacity) as number
      const body: FamilyPlanBody = {
        name: name.trim(), pricingOptionId, pricingMethod: method, pricingRules: draftsToRules(method, rules), capacity: cap,
        allowUnderfilledActivation: underfilled, status,
        ...(intOrNull(minMembers) !== null ? { minMembers: intOrNull(minMembers) as number } : {}),
        ...(intOrNull(maxMembers) !== null ? { maxMembers: intOrNull(maxMembers) as number } : {}),
      }
      return editing ? familyApi.updatePlan(planId as string, body) : familyApi.createPlan({ ...body, branchId: effectiveBranch })
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['family-plans'] })
      queryClient.invalidateQueries({ queryKey: ['family-plan'] })
      toast({ title: editing ? 'Family plan saved' : 'Family plan created' })
      router.push(`/gym/family/plans/${res.data?.plan?.id ?? planId ?? ''}`)
    },
  })
  const errors = fieldErrors(save.error)
  const shown = new Set(['name', 'pricingOptionId', 'pricingMethod', 'capacity', 'minMembers', 'maxMembers', 'allowUnderfilledActivation', 'status', 'branchId'])
  const other = Object.entries(errors).filter(([k]) => !shown.has(k) && !k.startsWith('pricingRules'))
  const ready = !!name.trim() && !!pricingOptionId && intOrNull(capacity) !== null && rulesFilled(method, rules) && (editing || !!effectiveBranch)
  const mayManage = editing ? access.manageAt(plan?.branchId) : branches.length > 0

  const onMethod = (m: FamilyPricingMethod) => { setMethod(m); setRules([emptyRule(m)]) }
  const fieldError = (key: string) => errors[key] && <p role="alert" className="text-xs text-destructive" data-testid={`error-${key}`}>{errors[key]}</p>

  return (
    <FamilyShell title={editing ? 'Edit family plan' : 'New family plan'} description="Changes apply to future sales only. Families already sold keep their prices." tabs={false}
      action={<Link href="/gym/family/plans" className={buttonVariants({ variant: 'ghost', size: 'sm' })}><ArrowLeft className="mr-1 h-4 w-4" />Plans</Link>}>
      {editing && existing.isLoading ? <Skeleton className="h-64 rounded-lg" /> :
        editing && existing.data && !existing.data.available ? <Alert><AlertDescription>Family plans are not available on this server yet.</AlertDescription></Alert> :
        editing && existing.error ? <Alert variant="destructive" role="alert"><AlertDescription>{familyErrorMessage(existing.error, 'The family plan could not be loaded.')}</AlertDescription></Alert> :
        !mayManage ? <Alert><AlertDescription>You need the permission to manage family plans at this branch.</AlertDescription></Alert> : (
        <form className="mx-auto max-w-3xl space-y-6" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate() }}>
          <Card>
            <CardHeader><CardTitle>Basics</CardTitle></CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              {!editing && (
                <div className="space-y-1.5">
                  <Label htmlFor="fp-branch">Branch *</Label>
                  <select id="fp-branch" className={SELECT_CLASS} value={effectiveBranch} onChange={(e) => { setBranchId(e.target.value); setPricingOptionId('') }}>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                  {fieldError('branchId')}
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="fp-name">Name *</Label>
                <Input id="fp-name" value={name} maxLength={120} aria-invalid={!!errors.name} onChange={(e) => setName(e.target.value)} />
                {fieldError('name')}
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="fp-option">Pricing option *</Label>
                <select id="fp-option" className={SELECT_CLASS} value={pricingOptionId} onChange={(e) => setPricingOptionId(e.target.value)}>
                  <option value="">Choose a family pricing option</option>
                  {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  {pricingOptionId && !options.some((o) => o.id === pricingOptionId) && <option value={pricingOptionId}>Current option</option>}
                </select>
                <p className="text-xs text-muted-foreground">Only active options of type Family, on plans at this branch.</p>
                {fieldError('pricingOptionId')}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fp-status">Status</Label>
                <select id="fp-status" className={SELECT_CLASS} value={status} onChange={(e) => setStatus(e.target.value as FamilyPlanStatus)}>
                  {STATUSES.map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}
                </select>
                {fieldError('status')}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Size</CardTitle><CardDescription>Leave minimum and maximum empty to require exactly the capacity.</CardDescription></CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1.5"><Label htmlFor="fp-capacity">Capacity *</Label><Input id="fp-capacity" inputMode="numeric" value={capacity} aria-invalid={!!errors.capacity} onChange={(e) => setCapacity(e.target.value)} />{fieldError('capacity')}</div>
              <div className="space-y-1.5"><Label htmlFor="fp-min">Minimum members</Label><Input id="fp-min" inputMode="numeric" value={minMembers} aria-invalid={!!errors.minMembers} onChange={(e) => setMinMembers(e.target.value)} />{fieldError('minMembers')}</div>
              <div className="space-y-1.5"><Label htmlFor="fp-max">Maximum members</Label><Input id="fp-max" inputMode="numeric" value={maxMembers} aria-invalid={!!errors.maxMembers} onChange={(e) => setMaxMembers(e.target.value)} />{fieldError('maxMembers')}</div>
              <label className="flex items-center gap-2 text-sm md:col-span-3">
                <input type="checkbox" checked={underfilled} onChange={(e) => setUnderfilled(e.target.checked)} />
                Allow the family to start before it is full (never below the minimum)
              </label>
              {fieldError('allowUnderfilledActivation')}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Pricing</CardTitle><CardDescription>{METHOD_HELP[method]}</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="fp-method">Pricing method *</Label>
                <select id="fp-method" className={SELECT_CLASS} value={method} onChange={(e) => onMethod(e.target.value as FamilyPricingMethod)}>
                  {METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
                </select>
                {fieldError('pricingMethod')}
              </div>
              <PricingRulesEditor method={method} rules={rules} onChange={setRules} errors={errors} />
            </CardContent>
          </Card>

          {save.error && (
            <Alert variant="destructive" role="alert" data-testid="save-error">
              <AlertDescription>
                {familyErrorMessage(save.error, 'The family plan could not be saved.')}
                {other.length > 0 && <ul className="mt-1 list-disc pl-5">{other.map(([k, m]) => <li key={k}>{m}</li>)}</ul>}
              </AlertDescription>
            </Alert>
          )}
          <div className="sticky bottom-0 flex justify-end gap-2 border-t bg-background py-3">
            <Link href="/gym/family/plans" className={buttonVariants({ variant: 'outline' })}>Cancel</Link>
            <Button type="submit" loading={save.isPending} disabled={!ready}>{editing ? 'Save changes' : 'Create family plan'}</Button>
          </div>
        </form>
      )}
    </FamilyShell>
  )
}
