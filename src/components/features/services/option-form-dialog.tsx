'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollDialog, ScrollDialogBody, ScrollDialogDescription, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle } from '@/components/ui/scroll-dialog'
import { SELECT_CLASS } from '@/components/features/services/select-class'
import { trainersApi } from '@/lib/api/trainers'
import type { OptionBody, ServiceDurationType, ServiceOption, ServiceType } from '@/lib/api/services'

const UNITS: ServiceDurationType[] = ['DAY', 'WEEK', 'MONTH', 'YEAR']
const UNIT_WORD: Record<ServiceDurationType, string> = { DAY: 'Days', WEEK: 'Weeks', MONTH: 'Months', YEAR: 'Years' }
const posInt = (v: string) => /^\d+$/.test(v.trim()) && Number(v) >= 1

export interface OptionDraft extends Omit<OptionBody, 'status'> {}

/** The fields of one option (§2). Used to add and edit; the server decides what an option in use may change. */
export function OptionFields({ draft, onChange, serviceType, branchId, idPrefix = 'opt' }: {
  draft: OptionState
  onChange: (next: OptionState) => void
  serviceType: ServiceType
  branchId?: string
  idPrefix?: string
}) {
  const trainers = useQuery({ queryKey: ['service-trainers', branchId], queryFn: () => trainersApi.getTrainers({ ...(branchId ? { branchId } : {}), status: 'ACTIVE', limit: 100 }), enabled: !!branchId, retry: false })
  const set = (patch: Partial<OptionState>) => onChange({ ...draft, ...patch })
  const recurring = serviceType === 'RECURRING'
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-label`}>Option name *</Label>
        <Input id={`${idPrefix}-label`} value={draft.label} onChange={(e) => set({ label: e.target.value })} placeholder="e.g. 10 sessions" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-price`}>Price *</Label>
          <Input id={`${idPrefix}-price`} inputMode="decimal" value={draft.price} onChange={(e) => set({ price: e.target.value })} />
        </div>
        {serviceType !== 'ONE_TIME' && (
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-sessions`}>Sessions included</Label>
            <Input id={`${idPrefix}-sessions`} inputMode="numeric" value={draft.sessionCount} onChange={(e) => set({ sessionCount: e.target.value })} placeholder="Not counted" />
          </div>
        )}
      </div>
      {serviceType !== 'ONE_TIME' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-unit`}>Lasts {recurring ? '*' : ''}</Label>
            <select id={`${idPrefix}-unit`} className={SELECT_CLASS} value={draft.durationType} onChange={(e) => set({ durationType: e.target.value as ServiceDurationType | '' })}>
              <option value="">{recurring ? 'Choose a unit' : 'No time limit'}</option>
              {UNITS.map((u) => <option key={u} value={u}>{UNIT_WORD[u]}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-length`}>How many</Label>
            <Input id={`${idPrefix}-length`} inputMode="numeric" value={draft.durationValue} onChange={(e) => set({ durationValue: e.target.value })} disabled={!draft.durationType} />
          </div>
        </div>
      )}
      {(trainers.data?.data?.trainers?.length ?? 0) > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-trainer`}>Trainer</Label>
          <select id={`${idPrefix}-trainer`} className={SELECT_CLASS} value={draft.trainerId} onChange={(e) => set({ trainerId: e.target.value })}>
            <option value="">No set trainer</option>
            {trainers.data!.data!.trainers.map((t) => <option key={t.id} value={t.id}>{t.user?.fullName ?? t.specialization ?? t.id.slice(0, 8)}</option>)}
          </select>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-from`}>On sale from</Label><Input id={`${idPrefix}-from`} type="date" value={draft.effectiveFrom} onChange={(e) => set({ effectiveFrom: e.target.value })} /></div>
        <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-to`}>On sale until</Label><Input id={`${idPrefix}-to`} type="date" value={draft.effectiveTo} onChange={(e) => set({ effectiveTo: e.target.value })} /></div>
      </div>
    </div>
  )
}

/** Form state is all strings; `toBody` turns it into the contract body and `optionValid` says if it may be sent. */
export interface OptionState { label: string; price: string; sessionCount: string; durationType: ServiceDurationType | ''; durationValue: string; trainerId: string; effectiveFrom: string; effectiveTo: string }

export const emptyOption = (): OptionState => ({ label: '', price: '', sessionCount: '', durationType: '', durationValue: '', trainerId: '', effectiveFrom: '', effectiveTo: '' })

export const optionToState = (o: ServiceOption): OptionState => ({
  label: o.label ?? '', price: String(Number(o.price)), sessionCount: o.sessionCount ? String(o.sessionCount) : '',
  durationType: o.durationType ?? '', durationValue: o.durationValue ? String(o.durationValue) : '', trainerId: o.trainerId ?? '',
  effectiveFrom: o.effectiveFrom?.slice(0, 10) ?? '', effectiveTo: o.effectiveTo?.slice(0, 10) ?? '',
})

export function optionValid(s: OptionState, serviceType: ServiceType): boolean {
  if (!s.label.trim() || s.price.trim() === '' || !(Number(s.price) >= 0) || Number.isNaN(Number(s.price))) return false
  if (s.sessionCount.trim() !== '' && !posInt(s.sessionCount)) return false
  if (s.durationType && !posInt(s.durationValue)) return false
  if (serviceType === 'RECURRING' && !s.durationType) return false
  return true
}

export function toBody(s: OptionState): OptionDraft {
  return {
    label: s.label.trim(), price: Number(s.price),
    ...(s.sessionCount.trim() !== '' ? { sessionCount: Number(s.sessionCount) } : {}),
    ...(s.durationType ? { durationType: s.durationType, durationValue: Number(s.durationValue) } : {}),
    ...(s.trainerId ? { trainerId: s.trainerId } : {}),
    ...(s.effectiveFrom ? { effectiveFrom: s.effectiveFrom } : {}),
    ...(s.effectiveTo ? { effectiveTo: s.effectiveTo } : {}),
  }
}

/** Add or edit one option on a service. */
export function OptionFormDialog({ open, onOpenChange, option, serviceType, branchId, saving, error, onSave }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  option?: ServiceOption
  serviceType: ServiceType
  branchId?: string
  saving?: boolean
  error?: string | null
  onSave: (body: OptionDraft) => void
}) {
  const [draft, setDraft] = useState<OptionState>(option ? optionToState(option) : emptyOption())
  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="lg">
      <ScrollDialogHeader>
        <ScrollDialogTitle>{option ? 'Edit option' : 'Add an option'}</ScrollDialogTitle>
        <ScrollDialogDescription>{option ? 'The price, length, sessions and trainer of an option that has been bought cannot be changed: duplicate it instead.' : 'The new option starts as a draft until you activate it.'}</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody>
        <OptionFields draft={draft} onChange={setDraft} serviceType={serviceType} branchId={branchId} />
        {error && <p role="alert" className="mt-3 text-sm text-destructive" data-testid="option-error">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" loading={saving} disabled={!optionValid(draft, serviceType)} onClick={() => onSave(toBody(draft))}>{option ? 'Save option' : 'Add option'}</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
