'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BarChart3 } from 'lucide-react'
import { EmptyState } from '@/components/features/empty-state'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { revenueApi, type MembershipRevenueParams } from '@/lib/api/pricing'
import { plansApi } from '@/lib/api/plans'
import { useBranchNames } from '@/hooks/use-branch-names'
import { planChoiceLabel } from '@/lib/plans/plan-choice'
import { describeRequestError } from '@/lib/api/request-errors'
import { audienceFilterChoices, scopeFromPlanList } from '@/lib/pricing/audience'
import { AUDIENCE_LABEL, MEMBERSHIP_TYPE_LABEL, optionTitle, optionsOf } from '@/lib/pricing/options'
import type { DurationUnit, MembershipType, MembershipRevenueRow, PlanAudience, RevenueGroupBy } from '@/lib/pricing/types'
import { UNIT_LABEL } from '@/lib/pricing/duration-presets'
import { formatCurrency } from '@/lib/utils'

const ANY = 'any'
const GROUPS: { value: RevenueGroupBy; label: string }[] = [
  { value: 'option', label: 'By option' },
  { value: 'duration', label: 'By duration' },
  { value: 'audience', label: 'By audience' },
]

/** What a row is called: the server's duration label, with the type and audience it grouped by. */
function rowTitle(row: MembershipRevenueRow, groupBy: RevenueGroupBy): string {
  if (row.durationUnit === 'LEGACY') return 'Before pricing options'
  const duration = row.durationLabel || optionTitle({ durationLabel: null, durationUnit: row.durationUnit as DurationUnit, durationValue: row.durationValue ?? 0, membershipType: row.membershipType ?? 'INDIVIDUAL' })
  if (groupBy === 'audience') return AUDIENCE_LABEL[row.audience] ?? row.audience
  if (groupBy === 'duration') return duration
  return `${duration}${row.membershipType ? ` · ${MEMBERSHIP_TYPE_LABEL[row.membershipType] ?? row.membershipType}` : ''}`
}

/**
 * NEW-432: membership revenue grouped by option, duration or audience, from the server's snapshots of new
 * payments. Every figure is the server's; the CMS adds nothing up. Rows from before pricing options are
 * grouped as one legacy row by the server.
 */
export function MembershipRevenueSection({ branchId, enabled }: { branchId?: string; enabled: boolean }) {
  const [groupBy, setGroupBy] = useState<RevenueGroupBy>('option')
  const [optionId, setOptionId] = useState(ANY)
  const [unit, setUnit] = useState<string>(ANY)
  const [value, setValue] = useState('')
  const [type, setType] = useState<string>(ANY)
  const [audience, setAudience] = useState<string>(ANY)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const branchNames = useBranchNames(enabled)
  const plansQuery = useQuery({ queryKey: ['plans'], queryFn: () => plansApi.getHostPlans(undefined, undefined, { includeInactive: true }), enabled })
  const audiences = audienceFilterChoices(scopeFromPlanList(plansQuery.data))
  // A report may still find old sales: inactive plans stay in the list, labelled.
  const reportPlans = (plansQuery.data?.data?.plans ?? []).filter((p) => !branchId || !p.branchId || p.branchId === branchId)
  const optionChoices = reportPlans.flatMap((p) => optionsOf(p).map((o) => ({ id: o.id, label: `${planChoiceLabel(p, reportPlans, { markInactive: true, branchNames })} · ${optionTitle(o)}` })))

  const valueNum = value.trim() === '' ? undefined : Number(value)
  const valueOk = valueNum === undefined || (Number.isInteger(valueNum) && valueNum >= 1)
  const params: MembershipRevenueParams = {
    groupBy,
    ...(branchId ? { branchId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(optionId !== ANY ? { pricingOptionId: optionId } : {}),
    ...(unit !== ANY ? { durationUnit: unit as DurationUnit } : {}),
    ...(valueNum !== undefined && valueOk ? { durationValue: valueNum } : {}),
    ...(type !== ANY ? { membershipType: type as MembershipType } : {}),
    ...(audience !== ANY ? { audience: audience as PlanAudience } : {}),
  }
  const query = useQuery({
    queryKey: ['membership-revenue', params],
    queryFn: () => revenueApi.membershipRevenue(params),
    enabled: enabled && valueOk && !(from && to && to < from),
  })
  const rows = query.data?.data?.rows ?? []

  return (
    <section className="space-y-3" aria-labelledby="membership-revenue-title" data-testid="membership-revenue">
      <div>
        <h3 id="membership-revenue-title" className="text-lg font-semibold">Membership revenue</h3>
        <p className="text-sm text-muted-foreground">New membership payments, by what was bought. Older payments are grouped together.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label htmlFor="rev-group">Group</Label>
          <Select value={groupBy} onValueChange={(v) => setGroupBy(v as RevenueGroupBy)}>
            <SelectTrigger id="rev-group" aria-label="Group by"><SelectValue /></SelectTrigger>
            <SelectContent>{GROUPS.map((g) => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rev-option">Option</Label>
          <Select value={optionId} onValueChange={setOptionId}>
            <SelectTrigger id="rev-option" aria-label="Option"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any option</SelectItem>
              {optionChoices.map((o) => <SelectItem key={o.id} value={o.id}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rev-unit">Duration unit</Label>
          <Select value={unit} onValueChange={setUnit}>
            <SelectTrigger id="rev-unit" aria-label="Duration unit"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any unit</SelectItem>
              {(Object.keys(UNIT_LABEL) as DurationUnit[]).map((u) => <SelectItem key={u} value={u}>{UNIT_LABEL[u]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rev-value">Duration length</Label>
          <Input id="rev-value" type="number" min="1" step="1" placeholder="Any" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!valueOk} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rev-type">Type</Label>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger id="rev-type" aria-label="Membership type"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any type</SelectItem>
              <SelectItem value="INDIVIDUAL">Individual</SelectItem>
              <SelectItem value="FAMILY">Family</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rev-audience">Audience</Label>
          <Select value={audience} onValueChange={setAudience}>
            <SelectTrigger id="rev-audience" aria-label="Audience"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any audience</SelectItem>
              {audiences.map((a) => <SelectItem key={a} value={a}>{AUDIENCE_LABEL[a]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rev-from">From</Label>
          <Input id="rev-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rev-to">To</Label>
          <Input id="rev-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      {!valueOk && <p role="alert" className="text-sm text-destructive">The duration length must be a whole number, at least 1.</p>}
      {from && to && to < from && <p role="alert" className="text-sm text-destructive">The end date is before the start date.</p>}

      {query.isLoading ? <Skeleton className="h-40 w-full" /> : query.error ? (
        <p role="alert" className="text-sm text-destructive">{describeRequestError(query.error, 'Could not load the membership revenue. Try again.')}</p>
      ) : rows.length === 0 ? (
        <EmptyState icon={BarChart3} title="No membership payments match" description="Change the filters or the dates." />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{GROUPS.find((g) => g.value === groupBy)?.label}</CardTitle>
            <CardDescription>Amounts as the server recorded them.</CardDescription>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm" data-testid="membership-revenue-rows">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1 font-medium">Group</th>
                  <th className="py-1 text-right font-medium">Payments</th>
                  <th className="py-1 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.groupKey} className="border-t" data-testid={`revenue-row-${r.groupKey}`}>
                    <td className="py-2">{rowTitle(r, groupBy)}</td>
                    <td className="py-2 text-right">{r.paymentCount}</td>
                    <td className="py-2 text-right font-medium">{formatCurrency(Number(r.amount), r.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </section>
  )
}
