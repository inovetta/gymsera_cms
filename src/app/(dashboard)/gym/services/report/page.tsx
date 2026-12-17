'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BarChart3 } from 'lucide-react'
import { ServicesShell } from '@/components/features/services/services-shell'
import { SELECT_CLASS } from '@/components/features/services/select-class'
import { EmptyState } from '@/components/features/empty-state'
import { ErrorState } from '@/components/features/error-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { servicesApi } from '@/lib/api/services'
import { serviceErrorMessage } from '@/lib/services/errors'
import { useServiceAccess } from '@/hooks/use-service-access'
import { formatCurrency } from '@/lib/utils'

function ReportBody() {
  const access = useServiceAccess()
  const [branchId, setBranchId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [groupBy, setGroupBy] = useState<'service' | 'option'>('service')
  const branches = access.reportBranches
  const activeBranch = branchId || branches[0]?.id || ''
  const rangeOk = !!from && !!to && from <= to
  const query = useQuery({
    queryKey: ['service-report', access.organizationId, activeBranch, from, to, groupBy],
    queryFn: () => servicesApi.report({ branchId: activeBranch, from, to, groupBy }),
    enabled: access.view && !!activeBranch && rangeOk,
    retry: false,
  })
  const report = query.data?.data
  const money = (n: number | string) => formatCurrency(Number(n), report?.currency || undefined)

  if (!access.anyReports) return <p className="text-sm text-muted-foreground" data-testid="no-report">You do not have permission to see the service revenue report.</p>
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {branches.length > 1 && <div className="w-48 space-y-1.5"><Label htmlFor="rep-branch">Branch</Label><select id="rep-branch" className={SELECT_CLASS} value={activeBranch} onChange={(e) => setBranchId(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>}
        <div className="space-y-1.5"><Label htmlFor="rep-from">From *</Label><Input id="rep-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="rep-to">To *</Label><Input id="rep-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="w-40 space-y-1.5"><Label htmlFor="rep-group">Group by</Label><select id="rep-group" className={SELECT_CLASS} value={groupBy} onChange={(e) => setGroupBy(e.target.value as 'service' | 'option')}><option value="service">Service</option><option value="option">Option</option></select></div>
      </div>
      {!!from && !!to && from > to && <p role="alert" className="text-sm text-destructive">The start date must be on or before the end date.</p>}
      {!rangeOk ? <p className="text-sm text-muted-foreground" data-testid="pick-dates">Choose a start and end date to see the report.</p>
        : query.isLoading ? <Skeleton className="h-48 rounded-lg" />
        : query.error ? <ErrorState error={query.error} what="the service report" onRetry={() => query.refetch()} messageOverride={serviceErrorMessage(query.error, 'The report could not be loaded.')} />
        : report && (
          <>
            <div className="grid gap-3 sm:grid-cols-3" data-testid="report-totals">
              <div className="rounded-md border p-4"><p className="text-xs text-muted-foreground">Revenue</p><p className="text-xl font-semibold" data-testid="total-revenue">{money(report.totals.revenue)}</p></div>
              <div className="rounded-md border p-4"><p className="text-xs text-muted-foreground">Payments</p><p className="text-xl font-semibold" data-testid="total-payments">{report.totals.paymentCount}</p></div>
              <div className="rounded-md border p-4"><p className="text-xs text-muted-foreground">Purchases</p><p className="text-xl font-semibold" data-testid="total-purchases">{report.totals.purchaseCount}</p></div>
            </div>
            {report.rows.length === 0 ? <EmptyState icon={BarChart3} title="No service sales in this period" description="Verified service payments in these dates appear here." /> : (
              <div className="rounded-md border"><Table>
                <TableHeader><TableRow><TableHead>Service</TableHead>{groupBy === 'option' && <TableHead>Option</TableHead>}<TableHead className="text-right">Revenue</TableHead><TableHead className="text-right">Payments</TableHead><TableHead className="text-right">Purchases</TableHead></TableRow></TableHeader>
                <TableBody>{report.rows.map((r) => (
                  <TableRow key={`${r.serviceId}-${r.optionId ?? ''}`} data-testid={`report-row-${r.serviceId}${r.optionId ? `-${r.optionId}` : ''}`}>
                    <TableCell>{r.serviceName}</TableCell>{groupBy === 'option' && <TableCell>{r.optionName ?? '—'}</TableCell>}
                    <TableCell className="text-right">{money(r.revenue)}</TableCell><TableCell className="text-right">{r.paymentCount}</TableCell><TableCell className="text-right">{r.purchaseCount}</TableCell>
                  </TableRow>))}</TableBody>
              </Table></div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border p-4 text-sm" data-testid="report-unclassified"><p className="font-medium">Unclassified</p><p className="text-muted-foreground">{money(report.unclassified.revenue)} in {report.unclassified.paymentCount} payment(s) that could not be matched to a purchase.</p></div>
              <div className="rounded-md border p-4 text-sm" data-testid="report-unverified"><p className="font-medium">Not verified yet</p><p className="text-muted-foreground">{money(report.unverified.amount)} in {report.unverified.paymentCount} payment(s). This is not counted in the revenue above.</p></div>
            </div>
          </>
        )}
    </div>
  )
}

export default function ServiceReportPage() {
  return <ServicesShell title="Service revenue" description="Verified service payments, from the saved purchase details."><ReportBody /></ServicesShell>
}
