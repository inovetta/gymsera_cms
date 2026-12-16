'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollDialog, ScrollDialogBody, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle, ScrollDialogDescription } from '@/components/ui/scroll-dialog'
import { toMinor } from '@/lib/money'
import type { PricingOption } from '@/lib/pricing/types'
import { optionTitle } from '@/lib/pricing/options'

/** NEW-432: the copy is an inactive draft; the server never activates a duplicate identity. */
export function DuplicateOptionDialog({ open, onOpenChange, option, pending, error, onSubmit }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  option: PricingOption | null
  pending?: boolean
  error?: string | null
  onSubmit: (changes: { label?: string; price?: number }) => void
}) {
  const [label, setLabel] = useState('')
  const [price, setPrice] = useState('')
  useEffect(() => {
    if (open && option) { setLabel(`${optionTitle(option)} (copy)`); setPrice(String(option.price)) }
  }, [open, option])
  const priceOk = toMinor(price) !== null && (toMinor(price) as number) >= 0
  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="sm">
      <ScrollDialogHeader>
        <ScrollDialogTitle>Duplicate option</ScrollDialogTitle>
        <ScrollDialogDescription>The copy is saved as a draft. Edit it and activate it when it is ready.</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="dup-label">Name</Label>
          <Input id="dup-label" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dup-price">Price</Label>
          <Input id="dup-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" loading={pending} disabled={!label.trim() || !priceOk} onClick={() => onSubmit({ label: label.trim(), price: Number(price) })}>
          Create draft
        </Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
