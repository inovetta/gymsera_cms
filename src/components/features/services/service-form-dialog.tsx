'use client'

import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ScrollDialog, ScrollDialogBody, ScrollDialogDescription, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle } from '@/components/ui/scroll-dialog'
import { SELECT_CLASS } from '@/components/features/services/select-class'
import { OptionFields, emptyOption, optionValid, toBody, type OptionState } from '@/components/features/services/option-form-dialog'
import type { ServiceCreateBody, ServiceType, ServiceVisibility } from '@/lib/api/services'
import { SERVICE_TYPE_LABEL } from '@/lib/services/view'

/** Create a service with its first options. Options start as drafts unless the service is created Active. */
export function ServiceFormDialog({ open, onOpenChange, branches, defaultBranchId, saving, error, onCreate }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  branches: { id: string; name: string }[]
  defaultBranchId?: string
  saving?: boolean
  error?: string | null
  onCreate: (body: ServiceCreateBody) => void
}) {
  const [branchId, setBranchId] = useState(defaultBranchId ?? branches[0]?.id ?? '')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [serviceType, setServiceType] = useState<ServiceType>('ONE_TIME')
  const [visibility, setVisibility] = useState<ServiceVisibility>('PUBLIC')
  const [activate, setActivate] = useState(false)
  const [options, setOptions] = useState<OptionState[]>([emptyOption()])
  const setOne = (i: number, next: OptionState) => setOptions((cur) => cur.map((o, j) => (j === i ? next : o)))
  const valid = !!branchId && name.trim().length > 0 && options.length > 0 && options.every((o) => optionValid(o, serviceType))

  const submit = () => onCreate({
    branchId, name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}), serviceType, visibility,
    status: activate ? 'ACTIVE' : 'DRAFT', options: options.map(toBody),
  })

  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="xl">
      <ScrollDialogHeader>
        <ScrollDialogTitle>New service</ScrollDialogTitle>
        <ScrollDialogDescription>A service is sold on its own and does not change a membership. Prices are set per option.</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="svc-branch">Branch *</Label>
            <select id="svc-branch" className={SELECT_CLASS} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="svc-type">Type *</Label>
            <select id="svc-type" className={SELECT_CLASS} value={serviceType} onChange={(e) => setServiceType(e.target.value as ServiceType)}>
              {(Object.keys(SERVICE_TYPE_LABEL) as ServiceType[]).map((t) => <option key={t} value={t}>{SERVICE_TYPE_LABEL[t]}</option>)}
            </select>
          </div>
        </div>
        <div className="space-y-1.5"><Label htmlFor="svc-name">Name *</Label><Input id="svc-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Personal training" /></div>
        <div className="space-y-1.5"><Label htmlFor="svc-desc">Description</Label><Textarea id="svc-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="svc-visibility">Who can see it</Label>
            <select id="svc-visibility" className={SELECT_CLASS} value={visibility} onChange={(e) => setVisibility(e.target.value as ServiceVisibility)}>
              <option value="PUBLIC">Members can see and buy it</option>
              <option value="PRIVATE">Staff sell it at the desk only</option>
            </select>
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" className="accent-primary" checked={activate} onChange={(e) => setActivate(e.target.checked)} />Make it available now</label>
        </div>

        <div className="space-y-3">
          <h4 className="text-sm font-medium">Options *</h4>
          {options.map((o, i) => (
            <div key={i} className="space-y-2 rounded-md border p-3" data-testid={`service-option-${i}`}>
              <OptionFields draft={o} onChange={(n) => setOne(i, n)} serviceType={serviceType} branchId={branchId} idPrefix={`new-opt-${i}`} />
              {options.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => setOptions((cur) => cur.filter((_, j) => j !== i))}><Trash2 className="mr-1 h-4 w-4" />Remove</Button>}
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setOptions((cur) => [...cur, emptyOption()])}><Plus className="mr-1 h-4 w-4" />Add another option</Button>
        </div>
        {error && <p role="alert" className="text-sm text-destructive" data-testid="service-form-error">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" loading={saving} disabled={!valid} onClick={submit}>Create service</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
