'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { FamilyShell } from '@/components/features/family/family-shell'
import { NotAvailableYet } from '@/components/features/family/not-available'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { familyApi, type FamilyPricingRule } from '@/lib/api/family'
import { familyErrorMessage } from '@/lib/family/errors'
import { DURATION_UNITS, METHOD_LABEL, PLAN_STATUS_LABEL } from '@/lib/family/view'
import { useFamilyAccess } from '@/hooks/use-family-access'

const unitLabel = (u: unknown) => DURATION_UNITS.find((d) => d.value === u)?.label.toLowerCase() ?? String(u)

/** One rule in words. The numbers are the server's: nothing is added or worked out here. */
function ruleText(r: FamilyPricingRule): string {
  const x = r as unknown as Record<string, string | number>
  if ('percent' in x) return `${x.minMembers}–${x.maxMembers} members: ${x.percent}% of the option price`
  if ('memberCount' in x) return `${x.memberCount} members, ${x.durationValue} ${unitLabel(x.durationUnit)}: ${x.amount}`
  return `${x.durationValue} ${unitLabel(x.durationUnit)}: payer ${x.primaryAmount}, each additional member ${x.perAdditionalAmount}`
}

export default function FamilyPlanDetailPage() {
  const { id } = useParams<{ id: string }>()
  const access = useFamilyAccess()
  const query = useQuery({ queryKey: ['family-plan', id], queryFn: () => familyApi.getPlan(id), enabled: access.view, retry: false })
  const found = query.data && query.data.available ? query.data.data.data : undefined
  const plan = found?.plan
  const mayEdit = !!plan && access.manageAt(plan.branchId)
  return (
    <FamilyShell title={plan?.name ?? 'Family plan'} tabs={false}
      action={mayEdit ? <Link href={`/gym/family/plans/${id}/edit`} className={buttonVariants({ variant: 'outline' })}><Pencil className="mr-1 h-4 w-4" />Edit</Link> : undefined}>
      {query.isLoading ? <Skeleton className="h-48 rounded-lg" /> :
        query.error ? <ErrorState error={query.error} what="this family plan" onRetry={() => query.refetch()} messageOverride={familyErrorMessage(query.error, 'The family plan could not be loaded.')} /> :
        query.data && !query.data.available ? <NotAvailableYet title="Family plans are not available yet" /> :
        plan && (
          <div className="space-y-4" data-testid="family-plan-detail">
            <Card><CardHeader><CardTitle className="flex items-center gap-2">{plan.name}<Badge variant="outline">{PLAN_STATUS_LABEL[plan.status] ?? plan.status}</Badge></CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p>Branch: {found?.branch?.name ?? '—'}</p>
                <p>Capacity {plan.capacity}{plan.minMembers != null ? `, minimum ${plan.minMembers}` : ''}{plan.maxMembers != null ? `, maximum ${plan.maxMembers}` : ''}</p>
                <p>{plan.allowUnderfilledActivation ? 'May start before it is full (never below the minimum).' : 'Starts only when full.'}</p>
                <p>Pricing option: {found?.pricingOptions?.find((o) => o.id === plan.pricingOptionId)?.displayName ?? found?.pricingOptions?.find((o) => o.id === plan.pricingOptionId)?.durationLabel ?? plan.pricingOptionId}</p>
              </CardContent></Card>
            <Card><CardHeader><CardTitle>{METHOD_LABEL[plan.pricingMethod] ?? plan.pricingMethod}</CardTitle></CardHeader>
              <CardContent><ul className="space-y-1 text-sm" data-testid="plan-rules">{(plan.pricingRules ?? []).map((r, i) => <li key={i}>{ruleText(r)}</li>)}</ul></CardContent></Card>
          </div>
        )}
    </FamilyShell>
  )
}
