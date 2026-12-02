'use client'

import { useId } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Input } from '@/components/ui/input'
import { organizationsApi } from '@/lib/api/organizations'
import { startDateBounds, startDateError } from '@/lib/subscriptions/start-date'

/** The timezone of a branch, for the date range. Undefined until known (or when it cannot be read). */
export function useBranchTimezone(branchId?: string, enabled = true): string | undefined {
  const { data } = useQuery({
    queryKey: ['branches'],
    queryFn: () => organizationsApi.getBranches(),
    enabled: enabled && !!branchId,
  })
  return data?.data?.branches?.find((b) => b.id === branchId)?.timezone ?? undefined
}

interface Props {
  value: string
  onChange: (value: string) => void
  timeZone?: string
}

export function StartDateField({ value, onChange, timeZone }: Props) {
  const id = useId()
  const { min, max } = startDateBounds(new Date(), timeZone)
  const error = startDateError(value, new Date(), timeZone)
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        Start date <span className="text-xs text-muted-foreground">(optional, today if empty)</span>
      </label>
      <Input id={id} type="date" min={min} max={max} value={value} onChange={(e) => onChange(e.target.value)} />
      <p className="text-xs text-muted-foreground">Used when the payment is approved.</p>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
