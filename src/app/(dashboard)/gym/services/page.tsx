'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Package, Plus } from 'lucide-react'
import { ServicesShell } from '@/components/features/services/services-shell'
import { ServiceFormDialog } from '@/components/features/services/service-form-dialog'
import { SELECT_CLASS } from '@/components/features/services/select-class'
import { EmptyState } from '@/components/features/empty-state'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { servicesApi, type ServiceCreateBody, type ServiceStatus } from '@/lib/api/services'
import { serviceErrorMessage } from '@/lib/services/errors'
import { SERVICE_STATUS_LABEL, SERVICE_TYPE_LABEL } from '@/lib/services/view'
import { REQUEST_TIER_NOTE, useServiceAccess, useServiceTier } from '@/hooks/use-service-access'
import { useToast } from '@/hooks/use-toast'
import { formatCurrency } from '@/lib/utils'

const PAGE_SIZE = 20

function CatalogBody() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const access = useServiceAccess()
  const [branchId, setBranchId] = useState('')
  const [status, setStatus] = useState<'' | ServiceStatus>('')
  const [page, setPage] = useState(1)
  const [formOpen, setFormOpen] = useState(false)
  const branches = access.viewBranches
  const activeBranch = branchId || branches[0]?.id || ''
  const { tier } = useServiceTier(activeBranch, 'services.manage')

  const list = useQuery({
    queryKey: ['services', access.organizationId, activeBranch, status, page],
    queryFn: () => servicesApi.list({ branchId: activeBranch, ...(status ? { status } : {}), page, limit: PAGE_SIZE }),
    enabled: access.view && !!activeBranch,
    retry: false,
  })
  const create = useMutation({
    mutationFn: (body: ServiceCreateBody) => servicesApi.create(body),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['services'] }); setFormOpen(false); toast({ title: 'Service created' }) },
  })
  const services = list.data?.data?.services ?? []
  const total = list.data?.data?.pagination?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const mayCreate = access.manageAt(activeBranch) && tier === 'direct'
  const add = mayCreate ? <Button onClick={() => { create.reset(); setFormOpen(true) }}><Plus className="mr-2 h-4 w-4" />New service</Button> : null

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        {branches.length > 1 && (
          <div className="w-52"><select aria-label="Branch" className={SELECT_CLASS} value={activeBranch} onChange={(e) => { setBranchId(e.target.value); setPage(1) }}>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></div>
        )}
        <div className="w-44"><select aria-label="Status" className={SELECT_CLASS} value={status} onChange={(e) => { setStatus(e.target.value as '' | ServiceStatus); setPage(1) }}>
          <option value="">All statuses</option>
          {(Object.keys(SERVICE_STATUS_LABEL) as ServiceStatus[]).map((s) => <option key={s} value={s}>{SERVICE_STATUS_LABEL[s]}</option>)}
        </select></div>
        <div className="ml-auto">{add}</div>
      </div>
      {tier === 'request' && access.manageAt(activeBranch) && <p className="mb-3 text-sm text-muted-foreground" data-testid="tier-note">{REQUEST_TIER_NOTE}</p>}

      {list.isLoading ? <Skeleton className="h-48 rounded-lg" /> : list.error ? (
        <ErrorState error={list.error} what="the services" onRetry={() => list.refetch()} messageOverride={serviceErrorMessage(list.error, 'The services could not be loaded.')} />
      ) : services.length === 0 ? (
        <EmptyState icon={Package} title="No services here" description="Create a service such as personal training or a class pack, with at least one option, to sell it." action={add ?? undefined} />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader><TableRow><TableHead>Service</TableHead><TableHead>Type</TableHead><TableHead>Status</TableHead><TableHead>Options</TableHead></TableRow></TableHeader>
            <TableBody>
              {services.map((s) => (
                <TableRow key={s.id} data-testid={`service-row-${s.id}`}>
                  <TableCell><Link className="font-medium text-primary hover:underline" href={`/gym/services/${s.id}`}>{s.name}</Link></TableCell>
                  <TableCell>{SERVICE_TYPE_LABEL[s.serviceType] ?? s.serviceType}</TableCell>
                  <TableCell><Badge variant={s.status === 'ACTIVE' ? 'default' : 'secondary'}>{SERVICE_STATUS_LABEL[s.status] ?? s.status}</Badge></TableCell>
                  <TableCell className="text-sm">
                    {(s.pricingOptions ?? []).filter((o) => o.status !== 'INACTIVE').map((o) => (
                      <div key={o.id}>{o.label} · {formatCurrency(Number(o.price), o.currency)}{o.status === 'DRAFT' ? ' (draft)' : ''}</div>
                    ))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page} of {pages}</span>
          <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
      {formOpen && (
        <ServiceFormDialog open onOpenChange={setFormOpen} branches={branches.filter((b) => access.manageAt(b.id))} defaultBranchId={activeBranch} saving={create.isPending}
          error={create.error ? serviceErrorMessage(create.error, 'The service could not be created.') : null} onCreate={(body) => create.mutate(body)} />
      )}
    </>
  )
}

export default function ServicesPage() {
  return (
    <ServicesShell title="Services" description="Extra offers sold separately from a membership. They never change a membership.">
      <CatalogBody />
    </ServicesShell>
  )
}
