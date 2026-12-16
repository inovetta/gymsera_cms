'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ScrollDialog, ScrollDialogBody, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle, ScrollDialogDescription } from '@/components/ui/scroll-dialog'
import type { PricingOptionPayload, PricingOptionUpdate } from '@/lib/api/pricing'
import type { DiscountType, DurationUnit, MembershipType, PricingOption } from '@/lib/pricing/types'
import { CUSTOM_PRESET, DURATION_PRESETS, UNIT_LABEL, presetFor } from '@/lib/pricing/duration-presets'
import { toMinor } from '@/lib/money'

interface State {
  label: string
  membershipType: MembershipType
  preset: string
  unit: DurationUnit
  value: string
  price: string
  effectiveFrom: string
  effectiveTo: string
  discountType: DiscountType
  discountValue: string
  maxDiscountAmount: string
  reason: string
}

const initial = (o?: PricingOption | null): State => ({
  label: o?.displayName ?? '',
  membershipType: o?.membershipType ?? 'INDIVIDUAL',
  preset: o ? presetFor(o.durationUnit, o.durationValue) : 'monthly',
  unit: o?.durationUnit ?? 'MONTH',
  value: String(o?.durationValue ?? 1),
  price: o ? String(o.price) : '',
  effectiveFrom: '',
  effectiveTo: '',
  discountType: o?.discountType ?? 'PERCENT',
  discountValue: o?.discountValue != null ? String(o.discountValue) : '',
  maxDiscountAmount: o?.maxDiscountAmount != null ? String(o.maxDiscountAmount) : '',
  reason: '',
})

/** NEW-432: add or edit one pricing option. The server validates; this only stops an empty or malformed box. */
export function OptionFormDialog({ open, onOpenChange, option, currency, pending, error, onSubmit }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Present = edit. */
  option?: PricingOption | null
  currency?: string | null
  pending?: boolean
  /** The server's sentence for the last failed save. */
  error?: string | null
  onSubmit: (body: PricingOptionPayload | PricingOptionUpdate) => void
}) {
  const [s, setS] = useState<State>(initial(option))
  const [touched, setTouched] = useState(false)
  useEffect(() => { if (open) { setS(initial(option)); setTouched(false) } }, [open, option])
  const set = <K extends keyof State>(k: K, v: State[K]) => setS((prev) => ({ ...prev, [k]: v }))
  const editing = !!option

  const choosePreset = (key: string) => {
    const p = DURATION_PRESETS.find((x) => x.key === key)
    setS((prev) => (p ? { ...prev, preset: key, unit: p.unit, value: String(p.value) } : { ...prev, preset: CUSTOM_PRESET }))
  }

  const valueNum = Number(s.value)
  const priceMinor = toMinor(s.price)
  const discountNum = s.discountValue === '' ? null : Number(s.discountValue)
  const hadDiscount = editing && !!option?.discountType && Number(option?.discountValue ?? 0) > 0
  const maxMinor = s.maxDiscountAmount === '' ? null : toMinor(s.maxDiscountAmount)
  const priceChanged = editing && option!.status !== 'DRAFT' && priceMinor !== toMinor(option!.price)
  const problems: string[] = []
  if (!s.label.trim() && !(editing && !option?.displayName)) problems.push('Enter a name for this option.')
  if (discountNum !== null && (!Number.isFinite(discountNum) || discountNum < 0 || (s.discountType === 'PERCENT' && discountNum > 100))) problems.push(s.discountType === 'PERCENT' ? 'The discount must be between 0 and 100 percent.' : 'The discount must be a number, at least 0.')
  if (!Number.isInteger(valueNum) || valueNum < 1) problems.push('The duration must be a whole number, at least 1.')
  if (priceMinor === null || priceMinor < 0) problems.push('Enter the price, with at most two decimals.')
  if (s.maxDiscountAmount !== '' && (maxMinor === null || maxMinor < 0)) problems.push('The most discount must be a number, at least 0.')
  if (s.effectiveFrom && s.effectiveTo && s.effectiveTo < s.effectiveFrom) problems.push('The end date is before the start date.')
  if (priceChanged && !s.reason.trim()) problems.push('Say why the price changes.')

  const submit = () => {
    setTouched(true)
    if (problems.length) return
    const body: PricingOptionUpdate = {
      ...(s.label.trim() ? { label: s.label.trim() } : {}),
      membershipType: s.membershipType,
      durationUnit: s.unit,
      durationValue: valueNum,
      price: Number(s.price),
      ...(s.effectiveFrom ? { effectiveFrom: s.effectiveFrom } : {}),
      ...(s.effectiveTo ? { effectiveTo: s.effectiveTo } : {}),
      ...(discountNum !== null && discountNum > 0
        ? { discountType: s.discountType, discountValue: discountNum }
        // An emptied (or zero) discount on an option that had one clears it.
        : hadDiscount ? { discountType: null, discountValue: null } : {}),
      ...(s.maxDiscountAmount !== '' ? { maxDiscountAmount: Number(s.maxDiscountAmount) } : {}),
      ...(priceChanged ? { reason: s.reason.trim() } : {}),
    }
    onSubmit(body)
  }

  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="lg">
      <ScrollDialogHeader>
        <ScrollDialogTitle>{editing ? 'Edit pricing option' : 'Add pricing option'}</ScrollDialogTitle>
        <ScrollDialogDescription>
          {editing
            ? 'Members who already bought keep what they paid. Only new purchases use the new price.'
            : 'A duration and a price members can buy. Change anything later; past purchases are never repriced.'}
        </ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="opt-label">{editing && !option?.displayName ? 'Name' : 'Name *'}</Label>
          <Input id="opt-label" value={s.label} maxLength={80} placeholder={editing ? 'Leave blank to keep the name' : '3 months'} onChange={(e) => set('label', e.target.value)} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="opt-preset">Duration *</Label>
            <Select value={s.preset} onValueChange={choosePreset}>
              <SelectTrigger id="opt-preset" aria-label="Duration"><SelectValue /></SelectTrigger>
              <SelectContent>
                {DURATION_PRESETS.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}
                <SelectItem value={CUSTOM_PRESET}>Custom</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="opt-type">Membership type *</Label>
            <Select value={s.membershipType} onValueChange={(v) => set('membershipType', v as MembershipType)}>
              <SelectTrigger id="opt-type" aria-label="Membership type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="INDIVIDUAL">Individual</SelectItem>
                <SelectItem value="FAMILY">Family</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {s.preset === CUSTOM_PRESET && (
          <div className="grid gap-4 sm:grid-cols-2" data-testid="custom-duration">
            <div className="space-y-1.5">
              <Label htmlFor="opt-value">Length *</Label>
              <Input id="opt-value" type="number" min="1" step="1" value={s.value} onChange={(e) => set('value', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="opt-unit">Unit *</Label>
              <Select value={s.unit} onValueChange={(v) => set('unit', v as DurationUnit)}>
                <SelectTrigger id="opt-unit" aria-label="Unit"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(UNIT_LABEL) as DurationUnit[]).map((u) => <SelectItem key={u} value={u}>{UNIT_LABEL[u]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="opt-price">{currency ? `Price (${currency}) *` : 'Price *'}</Label>
          <Input id="opt-price" inputMode="decimal" value={s.price} onChange={(e) => set('price', e.target.value)} />
          <p className="text-xs text-muted-foreground">The full price for this duration. Joining and security fees are set on the plan.</p>
        </div>

        {priceChanged && (
          <div className="space-y-1.5" data-testid="price-change-reason">
            <Label htmlFor="opt-reason">Reason for the price change *</Label>
            <Textarea id="opt-reason" rows={2} maxLength={500} value={s.reason} onChange={(e) => set('reason', e.target.value)} />
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="opt-from">On sale from</Label>
            <Input id="opt-from" type="date" value={s.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="opt-to">On sale until</Label>
            <Input id="opt-to" type="date" value={s.effectiveTo} onChange={(e) => set('effectiveTo', e.target.value)} />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="opt-dtype">Discount on this option</Label>
            <Select value={s.discountType} onValueChange={(v) => set('discountType', v as DiscountType)}>
              <SelectTrigger id="opt-dtype" aria-label="Discount type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="PERCENT">Percent</SelectItem>
                <SelectItem value="FIXED_AMOUNT">Fixed amount</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="opt-dvalue">{s.discountType === 'PERCENT' ? 'Discount (%)' : 'Discount amount'}</Label>
            <Input id="opt-dvalue" inputMode="decimal" value={s.discountValue} placeholder="None" onChange={(e) => set('discountValue', e.target.value)} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="opt-max">Most discount allowed (optional)</Label>
          <Input id="opt-max" inputMode="decimal" value={s.maxDiscountAmount} onChange={(e) => set('maxDiscountAmount', e.target.value)} />
        </div>

        {touched && problems.length > 0 && (
          <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-destructive">
            {problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" loading={pending} onClick={submit}>{editing ? 'Save option' : 'Add option'}</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
