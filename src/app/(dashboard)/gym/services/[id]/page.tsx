'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { ServicesShell } from '@/components/features/services/services-shell'
import { OptionFormDialog } from '@/components/features/services/option-form-dialog'
import { DuplicateOptionDialog } from '@/components/features/services/duplicate-option-dialog'
import { ServicePreview } from '@/components/features/services/service-preview'
import { SELECT_CLASS } from '@/components/features/services/select-class'
import { ReasonDialog } from '@/components/features/pricing/reason-dialog'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { servicesApi, type OptionBody, type ServiceOption, type ServiceStatus } from '@/lib/api/services'
import { serviceErrorMessage } from '@/lib/services/errors'
import { SERVICE_STATUS_LABEL, SERVICE_TYPE_LABEL, optionLine } from '@/lib/services/view'
import { REQUEST_TIER_NOTE, useServiceAccess, useServiceTier } from '@/hooks/use-service-access'
import { useToast } from '@/hooks/use-toast'
import { formatCurrency } from '@/lib/utils'

type Dialog = null | { kind: 'add' } | { kind: 'edit' | 'duplicate' | 'deactivate'; option: ServiceOption }

function ServiceBody({ serviceId }: { serviceId: string }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const access = useServiceAccess()
  const [dialog, setDialog] = useState<Dialog>(null)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [previewOption, setPreviewOption] = useState('')
  const [previewQty, setPreviewQty] = useState('1')

  const query = useQuery({ queryKey: ['service', access.organizationId, serviceId], queryFn: () => servicesApi.get(serviceId), enabled: access.view, retry: false })
  const service = query.data?.data?.service
  const { tier } = useServiceTier(service?.branchId, 'services.manage')
  const refresh = () => { queryClient.invalidateQueries({ queryKey: ['service'] }); queryClient.invalidateQueries({ queryKey: ['services'] }); queryClient.invalidateQueries({ queryKey: ['service-preview'] }) }
  const useRun = <T,>(fn: (v: T) => Promise<unknown>, message: string, after?: () => void) => useMutation({
    mutationFn: fn,
    onSuccess: () => { refresh(); after?.(); toast({ title: message }) },
  })
  const setStatus = useRun((status: ServiceStatus) => servicesApi.update(serviceId, { status }), 'Service updated')
  const saveInfo = useRun((body: { name: string; description: string }) => servicesApi.update(serviceId, body), 'Service updated', () => setEditing(false))
  const addOption = useRun((body: OptionBody) => servicesApi.addOption(serviceId, body), 'Option added', () => setDialog(null))
  const editOption = useRun((v: { id: string; body: Partial<OptionBody> }) => servicesApi.updateOption(serviceId, v.id, v.body), 'Option saved', () => setDialog(null))
  const deactivate = useRun((v: { id: string; reason: string }) => servicesApi.deactivateOption(serviceId, v.id, v.reason), 'Option deactivated', () => setDialog(null))
  const duplicate = useRun((v: { id: string; changes: { label?: string; price?: number } }) => servicesApi.duplicateOption(serviceId, v.id, v.changes), 'Draft copy created', () => setDialog(null))
  const activateOption = useRun((id: string) => servicesApi.updateOption(serviceId, id, { status: 'ACTIVE' }), 'Option activated')

  if (query.isLoading) return <Skeleton className="h-64 rounded-lg" />
  if (query.error) return <ErrorState error={query.error} what="this service" onRetry={() => query.refetch()} messageOverride={serviceErrorMessage(query.error, 'The service could not be loaded.')} />
  if (!service) return null

  const allowed = (key: 'edit' | 'deactivate' | 'duplicate') => (service.allowedActions?.[key] ? service.allowedActions[key]!.allowed : access.manageAt(service.branchId)) && tier === 'direct'
  const canEdit = allowed('edit')
  const options = service.pricingOptions ?? []
  const previewable = options.filter((o) => o.status !== 'INACTIVE')
  const previewQtyNum = Number(previewQty)
  const previewAllowed = service.allowedActions?.preview?.allowed !== false

  return (
    <div className="space-y-6">
      <Link href="/gym/services" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />All services</Link>
      <Card><CardContent className="space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold" data-testid="service-name">{service.name}</h3>
            <div className="mt-1 flex gap-2"><Badge variant={service.status === 'ACTIVE' ? 'default' : 'secondary'} data-testid="service-status">{SERVICE_STATUS_LABEL[service.status] ?? service.status}</Badge><Badge variant="outline">{SERVICE_TYPE_LABEL[service.serviceType]}</Badge></div>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => { setName(service.name); setDescription(service.description ?? ''); saveInfo.reset(); setEditing(true) }}>Edit</Button>
              {service.status !== 'ACTIVE' && <Button size="sm" loading={setStatus.isPending} onClick={() => setStatus.mutate('ACTIVE')}>Activate</Button>}
              {service.status === 'ACTIVE' && <Button size="sm" variant="outline" loading={setStatus.isPending} onClick={() => setStatus.mutate('INACTIVE')}>Make unavailable</Button>}
            </div>
          )}
        </div>
        {service.description && <p className="text-sm text-muted-foreground">{service.description}</p>}
        {setStatus.error && <p role="alert" className="text-sm text-destructive" data-testid="status-error">{serviceErrorMessage(setStatus.error, 'The service could not be updated.')}</p>}
        {tier === 'request' && access.manageAt(service.branchId) && <p className="text-xs text-muted-foreground" data-testid="tier-note">{REQUEST_TIER_NOTE}</p>}
      </CardContent></Card>

      {editing && (
        <Card><CardContent className="space-y-3 p-5">
          <div className="space-y-1.5"><Label htmlFor="edit-name">Name</Label><Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="edit-desc">Description</Label><Textarea id="edit-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
          {saveInfo.error && <p role="alert" className="text-sm text-destructive">{serviceErrorMessage(saveInfo.error, 'The service could not be updated.')}</p>}
          <div className="flex gap-2"><Button size="sm" loading={saveInfo.isPending} disabled={!name.trim()} onClick={() => saveInfo.mutate({ name: name.trim(), description: description.trim() })}>Save</Button><Button size="sm" variant="outline" onClick={() => setEditing(false)}>Cancel</Button></div>
        </CardContent></Card>
      )}

      <section aria-labelledby="options-heading" className="space-y-2">
        <div className="flex items-center justify-between"><h3 id="options-heading" className="text-base font-semibold">Options</h3>{canEdit && <Button size="sm" onClick={() => { addOption.reset(); setDialog({ kind: 'add' }) }}>Add option</Button>}</div>
        {options.length === 0 ? <p className="text-sm text-muted-foreground">No options yet. Add one to be able to activate this service.</p> : (
          <div className="rounded-md border"><Table>
            <TableHeader><TableRow><TableHead>Option</TableHead><TableHead>Price</TableHead><TableHead>Status</TableHead><TableHead className="w-72" /></TableRow></TableHeader>
            <TableBody>{options.map((o) => (
              <TableRow key={o.id} data-testid={`option-row-${o.id}`}>
                <TableCell>{optionLine(o)}</TableCell>
                <TableCell>{formatCurrency(Number(o.price), o.currency)}</TableCell>
                <TableCell><Badge variant={o.status === 'ACTIVE' ? 'default' : 'secondary'}>{SERVICE_STATUS_LABEL[o.status] ?? o.status}</Badge></TableCell>
                <TableCell><div className="flex flex-wrap justify-end gap-1">
                  {canEdit && o.status === 'DRAFT' && <Button size="sm" variant="ghost" onClick={() => activateOption.mutate(o.id)}>Activate</Button>}
                  {allowed('edit') && <Button size="sm" variant="ghost" onClick={() => { editOption.reset(); setDialog({ kind: 'edit', option: o }) }}>Edit</Button>}
                  {allowed('duplicate') && <Button size="sm" variant="ghost" onClick={() => { duplicate.reset(); setDialog({ kind: 'duplicate', option: o }) }}>Duplicate</Button>}
                  {allowed('deactivate') && o.status !== 'INACTIVE' && <Button size="sm" variant="ghost" onClick={() => { deactivate.reset(); setDialog({ kind: 'deactivate', option: o }) }}>Deactivate</Button>}
                </div></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table></div>
        )}
        {activateOption.error && <p role="alert" className="text-sm text-destructive">{serviceErrorMessage(activateOption.error, 'The option could not be activated.')}</p>}
      </section>

      {previewAllowed && previewable.length > 0 && (
        <section aria-labelledby="preview-heading" className="space-y-2">
          <h3 id="preview-heading" className="text-base font-semibold">Price preview</h3>
          <p className="text-xs text-muted-foreground">The price the server would charge. Nothing is sold or recorded.</p>
          <div className="grid max-w-xl gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="preview-option">Option</Label>
              <select id="preview-option" className={SELECT_CLASS} value={previewOption} onChange={(e) => setPreviewOption(e.target.value)}>
                <option value="">Choose an option</option>{previewable.map((o) => <option key={o.id} value={o.id}>{optionLine(o)}</option>)}
              </select></div>
            <div className="space-y-1.5"><Label htmlFor="preview-qty">Quantity</Label><Input id="preview-qty" inputMode="numeric" value={previewQty} onChange={(e) => setPreviewQty(e.target.value)} /></div>
          </div>
          {previewOption && /^\d+$/.test(previewQty.trim()) && previewQtyNum >= 1 && <div className="max-w-xl"><ServicePreview serviceId={serviceId} optionId={previewOption} quantity={previewQtyNum} /></div>}
        </section>
      )}

      {dialog?.kind === 'add' && <OptionFormDialog open onOpenChange={(o) => !o && setDialog(null)} serviceType={service.serviceType} branchId={service.branchId} saving={addOption.isPending}
        error={addOption.error ? serviceErrorMessage(addOption.error, 'The option could not be added.') : null} onSave={(body) => addOption.mutate(body)} />}
      {dialog?.kind === 'edit' && <OptionFormDialog open onOpenChange={(o) => !o && setDialog(null)} option={dialog.option} serviceType={service.serviceType} branchId={service.branchId} saving={editOption.isPending}
        error={editOption.error ? serviceErrorMessage(editOption.error, 'The option could not be saved.') : null} onSave={(body) => editOption.mutate({ id: dialog.option.id, body })} />}
      {dialog?.kind === 'duplicate' && <DuplicateOptionDialog open onOpenChange={(o) => !o && setDialog(null)} option={dialog.option} saving={duplicate.isPending}
        error={duplicate.error ? serviceErrorMessage(duplicate.error, 'The option could not be duplicated.') : null} onConfirm={(changes) => duplicate.mutate({ id: dialog.option.id, changes })} />}
      <ReasonDialog open={dialog?.kind === 'deactivate'} onOpenChange={(o) => !o && setDialog(null)} title="Deactivate this option?"
        description="It can no longer be bought. Purchases already made keep their price and details."
        confirmLabel="Deactivate" pending={deactivate.isPending} error={deactivate.error ? serviceErrorMessage(deactivate.error, 'The option could not be deactivated.') : null}
        onConfirm={(reason) => dialog?.kind === 'deactivate' && deactivate.mutate({ id: dialog.option.id, reason })} />
    </div>
  )
}

export default function ServicePage() {
  const params = useParams<{ id: string }>()
  return <ServicesShell title="Service" tabs={false}><ServiceBody serviceId={params.id} /></ServicesShell>
}
