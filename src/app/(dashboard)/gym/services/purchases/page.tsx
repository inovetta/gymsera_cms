'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { ShoppingBag } from 'lucide-react'
import { ServicesShell } from '@/components/features/services/services-shell'
import { SELECT_CLASS } from '@/components/features/services/select-class'
import { EmptyState } from '@/components/features/empty-state'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { servicePurchasesApi, type PurchaseStatus } from '@/lib/api/services'
import { serviceErrorMessage } from '@/lib/services/errors'
import { PURCHASE_STATUS_LABEL } from '@/lib/services/view'
import { useServiceAccess } from '@/hooks/use-service-access'
import { formatCurrency, formatDate } from '@/lib/utils'

const PAGE_SIZE = 20
export const NOT_AVAILABLE_TITLE = 'Purchase list not available yet'

function PurchasesBody() {
  const access = useServiceAccess()
  const [branchId, setBranchId] = useState('')
  const [status, setStatus] = useState<'' | PurchaseStatus>('')
  const [page, setPage] = useState(1)
  const activeBranch = branchId || access.viewBranches[0]?.id || ''

  const query = useQuery({
    queryKey: ['service-purchases', access.organizationId, activeBranch, status, page],
    queryFn: () => servicePurchasesApi.list({ branchId: activeBranch, ...(status ? { status } : {}), page, limit: PAGE_SIZE }),
    enabled: access.view && !!activeBranch,
    retry: false,
  })
  const result = query.data
  const purchases = result?.available ? result.data.data?.purchases ?? [] : []
  const total = result?.available ? result.data.data?.pagination?.total ?? purchases.length : 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        {access.viewBranches.length > 1 && (
          <div className="w-52"><select aria-label="Branch" className={SELECT_CLASS} value={activeBranch} onChange={(e) => { setBranchId(e.target.value); setPage(1) }}>
            {access.viewBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></div>
        )}
        <div className="w-48"><select aria-label="Status" className={SELECT_CLASS} value={status} onChange={(e) => { setStatus(e.target.value as '' | PurchaseStatus); setPage(1) }}>
          <option value="">All statuses</option>
          {(Object.keys(PURCHASE_STATUS_LABEL) as PurchaseStatus[]).map((s) => <option key={s} value={s}>{PURCHASE_STATUS_LABEL[s]}</option>)}
        </select></div>
      </div>
      {query.isLoading ? <Skeleton className="h-48 rounded-lg" /> : query.error ? (
        <ErrorState error={query.error} what="the purchases" onRetry={() => query.refetch()} messageOverride={serviceErrorMessage(query.error, 'The purchases could not be loaded.')} />
      ) : result && !result.available ? (
        <EmptyState icon={ShoppingBag} title={NOT_AVAILABLE_TITLE} description="The list of service purchases is coming soon. You can still sell a service, and open a purchase from the sale result." />
      ) : purchases.length === 0 ? (
        <EmptyState icon={ShoppingBag} title="No purchases" description="Nothing has been sold with these filters." />
      ) : (
        <div className="rounded-md border"><Table>
          <TableHeader><TableRow><TableHead>Service</TableHead><TableHead>Member</TableHead><TableHead>Status</TableHead><TableHead>Sessions left</TableHead><TableHead>Amount</TableHead><TableHead>Bought</TableHead></TableRow></TableHeader>
          <TableBody>{purchases.map((p) => (
            <TableRow key={p.id} data-testid={`purchase-row-${p.id}`}>
              <TableCell><Link className="font-medium text-primary hover:underline" href={`/gym/services/purchases/${p.id}`}>{p.serviceName ?? 'Service'}{p.optionName ? ` · ${p.optionName}` : ''}</Link></TableCell>
              <TableCell>{p.memberName ?? '—'}</TableCell>
              <TableCell><Badge variant={p.status === 'ACTIVE' ? 'default' : 'secondary'}>{PURCHASE_STATUS_LABEL[p.status] ?? p.status}</Badge></TableCell>
              <TableCell>{p.remainingSessions ?? '—'}</TableCell>
              <TableCell>{formatCurrency(Number(p.amount), p.currency)}</TableCell>
              <TableCell>{p.createdAt ? formatDate(p.createdAt) : '—'}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></div>
      )}
      {pages > 1 && <div className="mt-4 flex items-center justify-center gap-3 text-sm"><Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><span>Page {page} of {pages}</span><Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button></div>}
    </>
  )
}

export default function ServicePurchasesPage() {
  return <ServicesShell title="Purchases" description="What members bought, and whether it is paid."><PurchasesBody /></ServicesShell>
}
