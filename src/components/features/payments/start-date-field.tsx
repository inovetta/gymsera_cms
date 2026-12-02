'use client'

import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { startDateBounds, startDateError } from '@/lib/subscriptions/start-date'

export function StartDateField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId()
  const { min, max } = startDateBounds()
  const error = startDateError(value)
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        Start date <span className="text-xs text-muted-foreground">(optional, today if empty)</span>
      </label>
      <Input id={id} type="date" min={min} max={max} value={value} onChange={(e) => onChange(e.target.value)} />
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
