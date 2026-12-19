'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollDialog, ScrollDialogBody, ScrollDialogDescription, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle } from '@/components/ui/scroll-dialog'
import type { ServiceOption } from '@/lib/api/services'

/** Duplicate an option as a DRAFT with a new name and/or price (the server never activates a duplicate identity). */
export function DuplicateOptionDialog({ open, onOpenChange, option, saving, error, onConfirm }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  option: ServiceOption
  saving?: boolean
  error?: string | null
  onConfirm: (changes: { label?: string; price?: number }) => void
}) {
  const [label, setLabel] = useState(`${option.label} (copy)`)
  const [price, setPrice] = useState(String(Number(option.price)))
  const priceOk = price.trim() !== '' && Number(price) >= 0
  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="sm">
      <ScrollDialogHeader>
        <ScrollDialogTitle>Duplicate option</ScrollDialogTitle>
        <ScrollDialogDescription>The copy is a draft. Check it, then activate it when it is ready to sell.</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-3">
        <div className="space-y-1.5"><Label htmlFor="dup-label">Name</Label><Input id="dup-label" value={label} onChange={(e) => setLabel(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="dup-price">Price</Label><Input id="dup-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        {error && <p role="alert" className="text-sm text-destructive" data-testid="duplicate-error">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" loading={saving} disabled={!label.trim() || !priceOk} onClick={() => onConfirm({ label: label.trim(), price: Number(price) })}>Create draft copy</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
