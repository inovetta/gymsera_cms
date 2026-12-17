'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FamilyShell } from '@/components/features/family/family-shell'
import { NotAvailableYet } from '@/components/features/family/not-available'
import { SELECT_CLASS } from '@/components/features/family/select-class'
import { EmptyState } from '@/components/features/empty-state'
import { ErrorState } from '@/components/features/error-state'
import { NoAccess } from '@/components/features/no-access'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { familyApi } from '@/lib/api/family'
import { familyErrorMessage } from '@/lib/family/errors'
import { useFamilyAccess } from '@/hooks/use-family-access'
import { formatCurrency } from '@/lib/utils'

export default function FamilyReportPage() {
  const access = useFamilyAccess()
  const [chosenBranch, setBranchId] = useState('')
  const branchId = chosenBranch || access.reportBranches[0]?.id || ''
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [groupBy, setGroupBy] = useState<'plan' | 'status'>('plan')
  const ready = !!branchId && !!from && !!to && from <= to
  const query = useQuery({ queryKey: ['family-report', branchId, from, to, groupBy], queryFn: () => familyApi.report({ branchId, from, to, groupBy }), enabled: ready, retry: false })
  const report = query.data && query.data.available ? query.data.data.data : undefined
  const money = (v: number | string | undefined) => (v === undefined ? '—' : formatCurrency(Number(v)))
  return (
    <FamilyShell title="Family report" description="One family counts as one subscription and one payment. People are counted separately and never repeat the revenue.">
      {access.reportBranches.length === 0 ? <NoAccess what="The family report" needs="View family reports" /> : (
        <>
          <div className="mb-4 flex flex-wrap gap-4">
            <div className="space-y-1"><Label htmlFor="r-branch">Branch *</Label>
              <select id="r-branch" className={SELECT_CLASS} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {access.reportBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select></div>
            <div className="space-y-1"><Label htmlFor="r-from">From *</Label><Input id="r-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="r-to">To *</Label><Input id="r-to" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="r-group">Group by</Label>
              <select id="r-group" className={SELECT_CLASS} value={groupBy} onChange={(e) => setGroupBy(e.target.value as 'plan' | 'status')}><option value="plan">Plan</option><option value="status">Status</option></select></div>
          </div>
          {!ready ? <EmptyState title="Choose the dates" description="Pick a branch and a range to see the report." /> :
            query.isLoading ? <Skeleton className="h-40 rounded-lg" /> :
            query.error ? <ErrorState error={query.error} what="the family report" onRetry={() => query.refetch()} messageOverride={familyErrorMessage(query.error, 'The report could not be loaded.')} /> :
            query.data && !query.data.available ? <NotAvailableYet title="The family report is not available yet" /> :
            report && (
              <div className="space-y-4" data-testid="family-report">
                <div className="grid gap-3 md:grid-cols-5">
                  {[['Families', report.familySubscriptions, 'families'], ['People', report.memberCount, 'people'], ['Payments', report.paymentCount, 'payments']].map(([l, v, k]) => (
                    <Card key={String(k)}><CardContent className="p-4"><p className="text-xs text-muted-foreground">{l}</p><p className="text-xl font-semibold" data-testid={`total-${k}`}>{String(v)}</p></CardContent></Card>
                  ))}
                  <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Collected</p><p className="text-xl font-semibold" data-testid="total-collected">{money(report.collectedAmount)}</p></CardContent></Card>
                  <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Pending</p><p className="text-xl font-semibold" data-testid="total-pending">{money(report.pendingAmount)}</p></CardContent></Card>
                </div>
                {(report.rows ?? []).length > 0 && (
                  <Table data-testid="report-rows">
                    <TableHeader><TableRow><TableHead>{groupBy === 'plan' ? 'Plan' : 'Status'}</TableHead><TableHead>Families</TableHead><TableHead>People</TableHead><TableHead>Payments</TableHead><TableHead>Collected</TableHead><TableHead>Pending</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {(report.rows ?? []).map((r) => (
                        <TableRow key={r.key} data-testid={`report-row-${r.key}`}>
                          <TableCell>{r.label}</TableCell><TableCell>{r.familySubscriptions}</TableCell><TableCell>{r.memberCount}</TableCell><TableCell>{r.paymentCount}</TableCell>
                          <TableCell>{money(r.collectedAmount)}</TableCell><TableCell>{money(r.pendingAmount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            )}
        </>
      )}
    </FamilyShell>
  )
}
