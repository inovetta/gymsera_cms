'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { FamilyShell } from '@/components/features/family/family-shell'
import { NotAvailableYet } from '@/components/features/family/not-available'
import { SELECT_CLASS } from '@/components/features/family/select-class'
import { EmptyState } from '@/components/features/empty-state'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { familyApi, type FamilyPlanStatus } from '@/lib/api/family'
import { familyErrorMessage } from '@/lib/family/errors'
import { METHOD_LABEL, PLAN_STATUS_LABEL } from '@/lib/family/view'
import { useFamilyAccess } from '@/hooks/use-family-access'

export default function FamilyPlansPage() {
  const access = useFamilyAccess()
  const [branchId, setBranchId] = useState('')
  const [status, setStatus] = useState<'' | FamilyPlanStatus>('')
  const query = useQuery({
    queryKey: ['family-plans', access.organizationId, branchId, status],
    queryFn: () => familyApi.listPlans({ ...(branchId ? { branchId } : {}), ...(status ? { status } : {}) }),
    enabled: access.view,
    retry: false,
  })
  const branchName = (id: string) => access.organization?.branches.find((b) => b.id === id)?.name ?? ''
  const plans = query.data && query.data.available ? query.data.data.data?.plans ?? [] : []
  return (
    <FamilyShell title="Family plans" description="How a family is priced, and how many people it holds."
      action={access.anyManage ? <Link href="/gym/family/plans/new" className={buttonVariants()}><Plus className="mr-1 h-4 w-4" />New family plan</Link> : undefined}>
      <div className="mb-4 flex flex-wrap gap-4">
        <div className="space-y-1"><Label htmlFor="fp-filter-branch">Branch</Label>
          <select id="fp-filter-branch" className={SELECT_CLASS} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">All my branches</option>
            {access.viewBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></div>
        <div className="space-y-1"><Label htmlFor="fp-filter-status">Status</Label>
          <select id="fp-filter-status" className={SELECT_CLASS} value={status} onChange={(e) => setStatus(e.target.value as '' | FamilyPlanStatus)}>
            <option value="">Any</option>
            {(Object.keys(PLAN_STATUS_LABEL) as FamilyPlanStatus[]).map((s) => <option key={s} value={s}>{PLAN_STATUS_LABEL[s]}</option>)}
          </select></div>
      </div>
      {query.isLoading ? <Skeleton className="h-40 rounded-lg" /> :
        query.error ? <ErrorState error={query.error} what="the family plans" onRetry={() => query.refetch()} messageOverride={familyErrorMessage(query.error, 'The family plans could not be loaded.')} /> :
        query.data && !query.data.available ? <NotAvailableYet title="Family plans are not available yet" /> :
        plans.length === 0 ? <EmptyState title="No family plans yet" description={access.anyManage ? 'Create one to start selling family memberships.' : 'A manager can create one.'} /> : (
          <div className="grid gap-3" data-testid="family-plans">
            {plans.map((p) => (
              <Link key={p.id} href={`/gym/family/plans/${p.id}`} data-testid={`family-plan-${p.id}`}>
                <Card className="transition-colors hover:bg-muted/40"><CardContent className="flex items-center justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <p className="font-medium">{p.name}</p>
                    <p className="text-sm text-muted-foreground">{branchName(p.branchId)} · {METHOD_LABEL[p.pricingMethod] ?? p.pricingMethod} · up to {p.capacity} people</p>
                  </div>
                  <Badge variant={p.status === 'ACTIVE' ? 'default' : 'outline'}>{PLAN_STATUS_LABEL[p.status] ?? p.status}</Badge>
                </CardContent></Card>
              </Link>
            ))}
          </div>
        )}
    </FamilyShell>
  )
}
