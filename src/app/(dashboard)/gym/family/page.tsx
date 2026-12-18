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
import { Button, buttonVariants } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { familyApi } from '@/lib/api/family'
import { familyErrorMessage } from '@/lib/family/errors'
import { FAMILY_STATUS_LABEL } from '@/lib/family/view'
import { useFamilyAccess } from '@/hooks/use-family-access'
import { formatDate } from '@/lib/utils'

const LIMIT = 20

export default function FamiliesPage() {
  const access = useFamilyAccess()
  const [branchId, setBranchId] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['families', access.organizationId, branchId, status, page],
    queryFn: () => familyApi.listFamilies({ ...(branchId ? { branchId } : {}), ...(status ? { status } : {}), page, limit: LIMIT }),
    enabled: access.view,
    retry: false,
  })
  const data = query.data && query.data.available ? query.data.data.data : undefined
  const families = data?.families ?? []
  const total = data?.pagination?.total ?? families.length
  return (
    <FamilyShell title="Families" description="Every family at your branches."
      action={access.createBranches.length > 0 ? <Link href="/gym/family/sell" className={buttonVariants()}><Plus className="mr-1 h-4 w-4" />New family</Link> : undefined}>
      <div className="mb-4 flex flex-wrap gap-4">
        <div className="space-y-1"><Label htmlFor="f-branch">Branch</Label>
          <select id="f-branch" className={SELECT_CLASS} value={branchId} onChange={(e) => { setBranchId(e.target.value); setPage(1) }}>
            <option value="">All my branches</option>
            {access.viewBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></div>
        <div className="space-y-1"><Label htmlFor="f-status">Status</Label>
          <select id="f-status" className={SELECT_CLASS} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
            <option value="">Any</option>
            {Object.entries(FAMILY_STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></div>
      </div>
      {query.isLoading ? <Skeleton className="h-40 rounded-lg" /> :
        query.error ? <ErrorState error={query.error} what="the families" onRetry={() => query.refetch()} messageOverride={familyErrorMessage(query.error, 'The families could not be loaded.')} /> :
        query.data && !query.data.available ? <NotAvailableYet title="Families are not available yet" /> :
        families.length === 0 ? <EmptyState title="No families yet" description="Families you sell will appear here." /> : (
          <>
            <Table data-testid="families-table">
              <TableHeader><TableRow><TableHead>Plan</TableHead><TableHead>Payer</TableHead><TableHead>People</TableHead><TableHead>Status</TableHead><TableHead>Started</TableHead></TableRow></TableHeader>
              <TableBody>
                {families.map((f) => (
                  <TableRow key={f.id} data-testid={`family-row-${f.id}`}>
                    <TableCell><Link className="font-medium underline-offset-4 hover:underline" href={`/gym/family/${f.id}`}>{f.planName ?? 'Family'}</Link></TableCell>
                    <TableCell data-testid={`payer-${f.id}`}>{f.primaryName || '—'}</TableCell>
                    <TableCell>{f.memberCount ?? '—'}</TableCell>
                    <TableCell><Badge variant="outline">{FAMILY_STATUS_LABEL[f.state] ?? f.state}</Badge></TableCell>
                    <TableCell>{f.createdAt ? formatDate(f.createdAt) : '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="mt-4 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">{total} families</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="outline" size="sm" disabled={page * LIMIT >= total} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          </>
        )}
    </FamilyShell>
  )
}
