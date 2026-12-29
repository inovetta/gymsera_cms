'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { CheckCircle2, ShieldAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState } from '@/components/features/empty-state'
import { familyApi } from '@/lib/api/family'
import { paymentsApi } from '@/lib/api/payments'
import { describeRequestError } from '@/lib/api/request-errors'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { WAIVER_NOTE_MAX, waiverRequestsApi, type WaiverRequest } from '@/lib/api/waiver-requests'
import { knownPricingError } from '@/lib/pricing/errors'
import { WAIVER_COPY, isWaiverGone, waiverErrorMessage } from '@/lib/waiver/copy'
import { formatMoney } from '@/lib/money'
import { useToast } from '@/hooks/use-toast'

export const WAIVER_REQUESTS_KEY = ['waiver-requests'] as const

/** Pending waiver requests at the branches this person may decide for. A 403 means they may not decide anywhere. */
export function useWaiverRequests(enabled: boolean) {
  return useQuery({
    queryKey: WAIVER_REQUESTS_KEY,
    queryFn: () => waiverRequestsApi.listPending(),
    enabled,
    retry: false,
  })
}

const failureText = (error: unknown, fallback: string) =>
  waiverErrorMessage(error) ?? knownPricingError(error) ?? describeRequestError(error, fallback)

const ageLabel = (at: string) => {
  const minutes = Math.floor((Date.now() - new Date(at).getTime()) / 60_000)
  if (!Number.isFinite(minutes) || minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h ago`
  return `${Math.floor(minutes / (60 * 24))}d ago`
}

/** The person and plan a request is about. The list names neither, so they are read from the payment or the family. */
function useTarget(request: WaiverRequest) {
  return useQuery({
    queryKey: ['waiver-target', request.targetType, request.targetId],
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<{ person: string | null; plan: string | null; currency: string | null }> => {
      if (request.targetType === 'FAMILY') {
        const family = (await familyApi.getFamily(request.targetId)).data?.family
        return { person: family?.primaryName ?? null, plan: family?.planName ?? null, currency: null }
      }
      const payment = (await paymentsApi.getPayment(request.targetId)).data?.payment
      let plan: string | null = null
      if (payment?.referenceEntityId) {
        try {
          const sub = (await subscriptionsApi.getStaffSubscription(payment.referenceEntityId)).data?.subscription
          plan = sub?.plan?.name ?? sub?.membershipPlan?.name ?? null
        } catch { /* the plan is a convenience; the person and the fee are enough to decide */ }
      }
      return { person: payment?.user?.fullName ?? null, plan, currency: payment?.currency ?? null }
    },
  })
}

function RequestCard({ request, onDecide }: { request: WaiverRequest; onDecide: (decision: 'APPROVE' | 'DECLINE') => void }) {
  const target = useTarget(request).data
  const fee = formatMoney(Number(request.joiningFeeAmount), target?.currency || 'PKR')
  return (
    <Card data-testid={`waiver-request-${request.id}`}>
      <CardContent className="space-y-2 p-4 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-medium" data-testid="waiver-person">
            {target?.person ?? '—'}{request.targetType === 'FAMILY' ? ' (family)' : ''}
          </p>
          <p className="text-xs text-muted-foreground">{ageLabel(request.requestedAt)}</p>
        </div>
        <p className="text-muted-foreground" data-testid="waiver-plan">Plan: {target?.plan ?? '—'}</p>
        <p data-testid="waiver-fee">Joining fee to waive: <span className="font-semibold">{fee}</span></p>
        <p data-testid="waiver-reason">Reason: {request.reason}</p>
        <p className="text-muted-foreground" data-testid="waiver-requester">Asked by {request.requester?.name ?? 'a team member'}</p>
        <div className="flex gap-2 pt-1">
          <Button variant="outline" size="sm" className="flex-1 border-destructive text-destructive hover:bg-destructive/10" onClick={() => onDecide('DECLINE')}>{WAIVER_COPY.decline}</Button>
          <Button variant="success" size="sm" className="flex-1" onClick={() => onDecide('APPROVE')}>{WAIVER_COPY.approve}</Button>
        </div>
      </CardContent>
    </Card>
  )
}

/** The approver's list of pending joining-fee waiver requests, with Approve and Decline (an optional note). */
export function WaiverRequestsList({ query }: { query: UseQueryResult<{ data?: { requests: WaiverRequest[] } } | undefined> }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [deciding, setDeciding] = useState<{ request: WaiverRequest; decision: 'APPROVE' | 'DECLINE' } | null>(null)
  const [note, setNote] = useState('')

  const mutation = useMutation({
    mutationFn: ({ request, decision }: { request: WaiverRequest; decision: 'APPROVE' | 'DECLINE' }) =>
      waiverRequestsApi.decide(request.id, { decision, ...(note.trim() ? { decisionNote: note.trim() } : {}) }),
    onSuccess: (_, vars) => {
      toast({ title: vars.decision === 'APPROVE' ? 'Waiver approved' : 'Waiver declined' })
      queryClient.invalidateQueries({ queryKey: WAIVER_REQUESTS_KEY })
      queryClient.invalidateQueries({ queryKey: ['collection-preview'] })
      close()
    },
    onError: (error) => {
      // Someone else decided it, or the collection changed: show the list as it is now.
      if (isWaiverGone(error)) queryClient.invalidateQueries({ queryKey: WAIVER_REQUESTS_KEY })
    },
  })
  const close = () => { setDeciding(null); setNote(''); mutation.reset() }

  const requests = query.data?.data?.requests ?? []
  if (query.isLoading) return <Skeleton className="h-32 rounded-lg" />
  if (query.error) {
    return (
      <Alert variant="destructive" data-testid="waiver-list-error"><AlertDescription>{failureText(query.error, 'The waiver requests could not be loaded. Reload and try again.')}</AlertDescription></Alert>
    )
  }
  if (!requests.length) {
    return <EmptyState icon={CheckCircle2} title={WAIVER_COPY.approverEmptyTitle} description={WAIVER_COPY.approverEmptyDescription} />
  }

  return (
    <>
      <div className="space-y-3" data-testid="waiver-requests">
        {requests.map((request) => <RequestCard key={request.id} request={request} onDecide={(decision) => setDeciding({ request, decision })} />)}
      </div>
      <Dialog open={!!deciding} onOpenChange={(open) => !open && close()}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{deciding?.decision === 'APPROVE' ? 'Approve the waiver' : 'Decline the waiver'}</DialogTitle>
            <DialogDescription>
              {deciding?.decision === 'APPROVE'
                ? 'The joining fee is removed when the collection is recorded.'
                : 'The normal total, with the joining fee, stays.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <label htmlFor="waiver-note" className="text-sm font-medium">{WAIVER_COPY.noteLabel}</label>
            <Textarea id="waiver-note" rows={2} maxLength={WAIVER_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
            <p className="text-right text-xs text-muted-foreground">{note.length}/{WAIVER_NOTE_MAX}</p>
          </div>
          {mutation.isError && (
            <p role="alert" className="flex items-start gap-1 text-sm font-medium text-destructive" data-testid="waiver-decision-error">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />{failureText(mutation.error, 'The decision was not saved. Reload and try again.')}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={close}>Cancel</Button>
            <Button
              variant={deciding?.decision === 'APPROVE' ? 'success' : 'destructive'}
              loading={mutation.isPending}
              onClick={() => deciding && mutation.mutate(deciding)}
            >
              {deciding?.decision === 'APPROVE' ? WAIVER_COPY.approve : WAIVER_COPY.decline}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
