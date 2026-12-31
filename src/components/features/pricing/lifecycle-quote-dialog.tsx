'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ScrollDialog, ScrollDialogBody, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle, ScrollDialogDescription } from '@/components/ui/scroll-dialog'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { staffQuoteApi } from '@/lib/api/pricing'
import { REQUEST_TYPE, actionsApi, refusedForPermission, routeFor } from '@/lib/pricing/approval-tier'
import { plansApi } from '@/lib/api/plans'
import { useBranchNames } from '@/hooks/use-branch-names'
import { isSellablePlan, planChoiceLabel } from '@/lib/plans/plan-choice'
import { isRequoteError, pricingErrorMessage } from '@/lib/pricing/errors'
import { activeOptions, optionTitle } from '@/lib/pricing/options'
import { formatCurrency, formatDate } from '@/lib/utils'

import { plansForMember, type LifecycleKind, type MemberGender } from '@/lib/subscriptions/lifecycle'

export type { LifecycleKind }

const COPY: Record<LifecycleKind, { title: string; description: string; confirm: string; done: string }> = {
  renew: { title: 'Renew', description: 'Get the price of the next period, check it, then apply it. Applying creates a payment for exactly that amount, waiting to be collected.', confirm: 'Apply renewal', done: 'Renewal created: a payment is waiting to be collected.' },
  changePlan: { title: 'Change plan', description: 'Get the price of the new plan, check it, then apply it. Applying creates a payment for exactly that amount; the plan changes once it is verified.', confirm: 'Apply plan change', done: 'Plan change created: a payment is waiting to be collected.' },
  upgrade: { title: 'Upgrade', description: 'Get the price of the upgrade, after credit for the unused days, check it, then apply it. Applying creates a payment for exactly that amount.', confirm: 'Apply upgrade', done: 'Upgrade created: a payment is waiting to be collected.' },
}

const KEEP = 'keep'

/**
 * NEW-432: the server's quote for renewing, changing plan or upgrading one membership, read-only. The
 * routes are the contract's (`/host/subscriptions/:id/renew-quote | change-plan-quote | upgrade-quote`);
 * the CMS sends only a target plan or option, never a price.
 */
export function LifecycleQuoteDialog({ open, onOpenChange, kind, subscriptionId, branchId, memberUserId, currentPlanId, currency, memberGender, accountManaged, onApplied }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: LifecycleKind
  subscriptionId: string
  /** The subscription's branch: its tier is looked up here, and an approval request is filed here. */
  branchId?: string
  memberUserId?: string
  currentPlanId?: string
  currency?: string | null
  /** The gym's record of the member's gender: only plans that suit it are offered (see `plansForMember`). */
  memberGender?: MemberGender
  accountManaged?: boolean
  /** Called once the server took the renewal, plan change or upgrade (or the approval request). The payment, if any, is collected next. */
  onApplied?: (how: 'direct' | 'approval') => void
}) {
  const [planId, setPlanId] = useState(KEEP)
  const [optionId, setOptionId] = useState(KEEP)
  const [reason, setReason] = useState('')
  const [applyNote, setApplyNote] = useState<string | null>(null)
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const branchNames = useBranchNames(open)
  const plansQuery = useQuery({ queryKey: ['host-plans'], queryFn: () => plansApi.getHostPlans(), enabled: open })
  const plans = plansForMember((plansQuery.data?.data?.plans ?? []).filter(isSellablePlan), { gender: memberGender, accountManaged, currentPlanId })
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
  const total = result ? (result.total ?? result.amount) : undefined
  // Applying needs all three of these from the quote; a quote without them cannot be applied.
  const applicable = !!result?.quoteId && !!result?.pricingOptionId && !!result?.membershipType

  // Direct staff apply; REQUEST-tier staff (and anyone whose tier cannot be read) send an approval request instead.
  const tiers = useQuery({ queryKey: ['actions-available', branchId], queryFn: () => actionsApi.available(branchId!), enabled: open && !!branchId, retry: false, staleTime: 60_000 })
  const tiersSettled = !branchId || tiers.isSuccess || tiers.isError
  const route = routeFor(kind, tiers.isSuccess ? tiers.data?.data : null)
  const body = () => ({
    ...(planId !== KEEP ? { planId } : {}),
    pricingOptionId: result!.pricingOptionId!,
    membershipType: result!.membershipType!,
    quoteId: result!.quoteId,
    ...(reason.trim().length >= 3 ? { reason: reason.trim() } : {}),
  })
  const sendForApproval = () => {
    const target = planId !== KEEP ? planId : result?.plan?.id ?? currentPlanId
    return actionsApi.submitRequest(branchId!, REQUEST_TYPE[kind], {
      branchId, subscriptionId, memberUserId,
      ...(kind === 'renew' ? (planId !== KEEP ? { planId } : {}) : { newPlanId: target }),
      pricingOptionId: result!.pricingOptionId!, membershipType: result!.membershipType!, quoteId: result!.quoteId,
      ...(reason.trim().length >= 3 ? { reason: reason.trim() } : {}),
    }).then(() => 'approval' as const)
  }
  const apply = useMutation({
    mutationFn: async (): Promise<'direct' | 'approval'> => {
      if (route === 'direct') {
        try { await staffQuoteApi.apply(kind, subscriptionId, body()); return 'direct' } catch (err) {
          // Refused for permission: nothing was applied, so ask for approval instead.
          if (!refusedForPermission(err) || !branchId) throw err
        }
      }
      return sendForApproval()
    },
    onSuccess: (how) => {
      queryClient.invalidateQueries({ queryKey: ['subscription-detail', subscriptionId] })
      queryClient.invalidateQueries({ queryKey: ['staff-subscriptions'] })
      queryClient.invalidateQueries({ queryKey: ['payments'] })
      toast(how === 'approval'
        ? { title: 'Sent for approval', description: 'It is not applied yet. Someone with approval rights will review it.' }
        : { title: COPY[kind].done })
      onOpenChange(false)
      onApplied?.(how)
    },
    onError: (err) => {
      // An expired, used or changed quote: price it again and ask staff to check the new amount.
      if (isRequoteError(err)) { setApplyNote(pricingErrorMessage(err, '')); quote.mutate() } else setApplyNote(pricingErrorMessage(err, 'It could not be applied. Try again.'))
    },
  })

  return (
    <ScrollDialog open={open} onOpenChange={(o) => { if (!o) { quote.reset(); apply.reset(); setPlanId(KEEP); setOptionId(KEEP); setReason(''); setApplyNote(null) } onOpenChange(o) }} size="md">
      <ScrollDialogHeader>
        <ScrollDialogTitle>{COPY[kind].title}</ScrollDialogTitle>
        <ScrollDialogDescription>{COPY[kind].description}</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-4">
        {kind !== 'renew' && (
          <div className="space-y-1.5">
            <Label htmlFor="lq-plan">Plan</Label>
            <Select value={planId} onValueChange={(v) => { setPlanId(v); setOptionId(KEEP); quote.reset(); setApplyNote(null) }}>
              <SelectTrigger id="lq-plan" aria-label="Plan"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={KEEP}>Choose the plan for me</SelectItem>
                {plans.map((p) => <SelectItem key={p.id} value={p.id}>{planChoiceLabel(p, plans, { branchNames })}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        {options.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor="lq-option">Duration</Label>
            <Select value={optionId} onValueChange={(v) => { setOptionId(v); quote.reset(); setApplyNote(null) }}>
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
            <PriceLines lines={result.lines ?? []} taxLine={result.taxLine} total={total} currency={result.currency ?? currency} testIdPrefix="lifecycle-line" />
            {result.period?.startDate && result.period?.endDate && (
              <p className="text-xs text-muted-foreground" data-testid="lifecycle-period">
                Starts {formatDate(result.period.startDate)} · Ends {formatDate(result.period.endDate)}
              </p>
            )}
          </div>
        )}
        {result && !applicable && <p className="text-xs text-muted-foreground">This plan has no pricing option, so it cannot be applied from here.</p>}
        {applyNote && <p role="alert" className="text-sm text-destructive" data-testid="lifecycle-apply-error">{applyNote}</p>}
        {result && applicable && route === 'approval' && tiersSettled && (
          <p className="text-xs text-muted-foreground" data-testid="lifecycle-approval-note">This needs approval. Sending it files a request with this price; nothing is applied until it is approved.</p>
        )}
        {result && applicable && route === 'off' && <p className="text-xs text-muted-foreground">You can see this price, but you are not allowed to apply it.</p>}
        {result && applicable && (
          <div className="space-y-1.5">
            <Label htmlFor="lq-reason">Reason (optional)</Label>
            <Textarea id="lq-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        {result && applicable && route !== 'off' && (
          <Button type="button" loading={apply.isPending} disabled={quote.isPending || !tiersSettled || !branchId} onClick={() => apply.mutate()}>
            {route === 'direct' ? COPY[kind].confirm : 'Send for approval'}
          </Button>
        )}
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
