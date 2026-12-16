'use client'

import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ScrollDialog, ScrollDialogBody, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle, ScrollDialogDescription } from '@/components/ui/scroll-dialog'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { staffQuoteApi } from '@/lib/api/pricing'
import { plansApi } from '@/lib/api/plans'
import { pricingErrorMessage } from '@/lib/pricing/errors'
import { activeOptions, optionTitle } from '@/lib/pricing/options'
import { formatCurrency, formatDate } from '@/lib/utils'

export type LifecycleKind = 'renew' | 'changePlan' | 'upgrade'

const COPY: Record<LifecycleKind, { title: string; description: string }> = {
  renew: { title: 'Renewal price', description: 'What the next period costs. This only shows the price; nothing is charged or changed.' },
  changePlan: { title: 'Change-plan price', description: 'What changing plan would cost, and from when. This only shows the price; nothing is changed.' },
  upgrade: { title: 'Upgrade price', description: 'What an upgrade would cost, after credit for the unused days. This only shows the price; nothing is changed.' },
}

const KEEP = 'keep'

/**
 * NEW-432: the server's quote for renewing, changing plan or upgrading one membership, read-only. The
 * routes are the contract's (`/host/subscriptions/:id/renew-quote | change-plan-quote | upgrade-quote`);
 * the CMS sends only a target plan or option, never a price.
 */
export function LifecycleQuoteDialog({ open, onOpenChange, kind, subscriptionId, currentPlanId, currency }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: LifecycleKind
  subscriptionId: string
  currentPlanId?: string
  currency?: string | null
}) {
  const [planId, setPlanId] = useState(KEEP)
  const [optionId, setOptionId] = useState(KEEP)
  const plansQuery = useQuery({ queryKey: ['host-plans'], queryFn: () => plansApi.getHostPlans(), enabled: open })
  const plans = (plansQuery.data?.data?.plans ?? []).filter((p) => p.status === 'ACTIVE' && !p.isDeactivated)
  const targetPlan = plans.find((p) => p.id === (planId === KEEP ? currentPlanId : planId))
  const options = targetPlan ? activeOptions(targetPlan) : []

  const quote = useMutation({
    mutationFn: () => {
      const body = {
        ...(planId !== KEEP ? { planId } : {}),
        ...(optionId !== KEEP ? { pricingOptionId: optionId } : {}),
      }
      return staffQuoteApi[kind](subscriptionId, body)
    },
  })
  const result = quote.data?.data

  return (
    <ScrollDialog open={open} onOpenChange={(o) => { if (!o) { quote.reset(); setPlanId(KEEP); setOptionId(KEEP) } onOpenChange(o) }} size="md">
      <ScrollDialogHeader>
        <ScrollDialogTitle>{COPY[kind].title}</ScrollDialogTitle>
        <ScrollDialogDescription>{COPY[kind].description}</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-4">
        {kind !== 'renew' && (
          <div className="space-y-1.5">
            <Label htmlFor="lq-plan">Plan</Label>
            <Select value={planId} onValueChange={(v) => { setPlanId(v); setOptionId(KEEP); quote.reset() }}>
              <SelectTrigger id="lq-plan" aria-label="Plan"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={KEEP}>Choose the plan for me</SelectItem>
                {plans.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        {options.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor="lq-option">Duration</Label>
            <Select value={optionId} onValueChange={(v) => { setOptionId(v); quote.reset() }}>
              <SelectTrigger id="lq-option" aria-label="Duration"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={KEEP}>Same as now</SelectItem>
                {options.map((o) => <SelectItem key={o.id} value={o.id}>{optionTitle(o)} · {formatCurrency(Number(o.price), targetPlan?.currency || currency || undefined)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <Button type="button" variant="outline" loading={quote.isPending} onClick={() => quote.mutate()}>Get price</Button>
        {quote.error && <p role="alert" className="text-sm text-destructive" data-testid="lifecycle-error">{pricingErrorMessage(quote.error, 'The price could not be worked out.')}</p>}
        {result && (
          <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm" data-testid="lifecycle-quote">
            <PriceLines lines={result.lines ?? []} taxLine={result.taxLine} total={result.total} currency={result.currency ?? currency} testIdPrefix="lifecycle-line" />
            {result.period?.startDate && result.period?.endDate && (
              <p className="text-xs text-muted-foreground">{formatDate(result.period.startDate)} to {formatDate(result.period.endDate)}</p>
            )}
          </div>
        )}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
