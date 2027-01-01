'use client'

import { useEffect, useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { paymentsApi } from '@/lib/api/payments'
import { WAIVER_REASON_MAX, waiverRequestsApi, type WaiverRequest, type WaiverTargetType } from '@/lib/api/waiver-requests'
import { describeRequestError, serverCode } from '@/lib/api/request-errors'
import { formatMoney } from '@/lib/money'
import { refusalCode, type AllowedActions } from '@/lib/subscriptions/allowed-actions'
import { WAIVER_COPY, WAIVER_ERROR_COPY, cancelledCopy, waiverErrorMessage, waiverReasonError } from '@/lib/waiver/copy'
import { knownPricingError } from '@/lib/pricing/errors'
import type { Payment } from '@/types'
import type { useCollectionPreview } from './collection-choices'

type Preview = ReturnType<typeof useCollectionPreview>

/** The server's two waiver actions for this person: the preview's (read again on every poll) before the membership's. */
const waiverActions = (actions: AllowedActions | null, preview: Preview) => ({
  waive: preview.preview?.allowedActions?.waiveJoiningFee ?? actions?.waiveJoiningFee,
  request: preview.preview?.allowedActions?.requestJoiningFeeWaiver ?? actions?.requestJoiningFeeWaiver,
})

/**
 * Whether to show the ask. Everything comes from the server: `requestJoiningFeeWaiver` (may this person ask?)
 * and the preview's `waiverRequest` (the latest request and its status). A person who may waive directly
 * never sees it: they have the switch.
 */
export function useWaiverAsk({ actions, preview }: { actions: AllowedActions | null; preview: Preview }) {
  const { waive, request } = waiverActions(actions, preview)
  const latest = preview.preview?.waiverRequest ?? null
  const direct = waive?.allowed === true || refusalCode(request) === 'direct_waiver_available'
  const code = refusalCode(request)
  // The ask form appears only when the server says this person may ask.
  const mayAsk = !direct && request?.allowed === true
  // A request already made stays on screen in its state (the status only, never the form), whatever the server now says about asking again.
  const showStatus = !direct && !!latest && code !== 'permission_denied'
  // Online or gateway payments cannot be waived: say so instead of the form.
  const online = !direct && code === 'joining_fee_waiver_not_allowed_online'
  return { mayAsk, showStatus, online, latest }
}

type Phase = 'idle' | 'waiting' | 'approved' | 'declined' | 'cancelled'

/**
 * Ask for a joining-fee waiver instead of waiving it. Asking records no money. The state of the request is the
 * server's: the collection preview carries the latest request (PENDING, APPROVED, DECLINED or CANCELLED).
 */
export function WaiverAskPanel({ payment, preview, canAsk, onWaiting }: {
  payment: Payment
  preview: Preview
  /** The server's `requestJoiningFeeWaiver.allowed`: false while a request is open or approved, and when asking is refused. */
  canAsk: boolean
  onWaiting?: (waiting: boolean) => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)

  // A family payment is waived for the family: the server sends its id on the payment.
  const target: { type: WaiverTargetType; id: string } = payment.targetType === 'FAMILY' && payment.familyId
    ? { type: 'FAMILY', id: payment.familyId }
    : { type: 'PAYMENT', id: payment.id }

  const mutation = useMutation({
    mutationFn: () => waiverRequestsApi.create({ targetType: target.type, targetId: target.id, reason: reason.trim() }),
    // Read the preview again: it now carries the PENDING request.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['collection-preview'] }),
    // Already asked, or already approved, in this screen or another: the preview shows which.
    onError: (error) => {
      const code = serverCode(error)
      if (code === 'waiver_request_already_open' || code === 'waiver_already_approved' || code === 'waiver_request_stale') {
        queryClient.invalidateQueries({ queryKey: ['collection-preview'] })
      }
    },
  })

  const p = preview.preview
  const server = p?.waiverRequest ?? null
  const phase: Phase =
    server?.status === 'PENDING' ? 'waiting'
    : server?.status === 'APPROVED' ? 'approved'
    : server?.status === 'DECLINED' ? 'declined'
    : server?.status === 'CANCELLED' ? 'cancelled'
    : 'idle'

  useEffect(() => { onWaiting?.(phase === 'waiting') }, [phase, onWaiting])

  const problem = waiverReasonError(reason)
  const submit = () => {
    setTouched(true)
    if (problem) return
    mutation.mutate()
  }
  const message = mutation.error
    ? (waiverErrorMessage(mutation.error) ?? knownPricingError(mutation.error) ?? describeRequestError(mutation.error, 'The waiver could not be requested. Reload and try again.'))
    : null
  const money = (value: number) => formatMoney(value, p?.currency || payment.currency || 'PKR')

  if (phase === 'approved') {
    return (
      <div className="space-y-1 text-sm" data-testid="waiver-approved" role="status">
        <p className="font-medium text-success">{WAIVER_COPY.approved}</p>
        {p && <p data-testid="waiver-final-total">{WAIVER_COPY.finalTotal}: <span className="font-semibold">{money(Number(p.total))}</span></p>}
        {server && <Provenance who={server} />}
      </div>
    )
  }
  if (phase === 'waiting') {
    return (
      <div className="space-y-1 text-sm" data-testid="waiver-waiting" role="status">
        <p className="font-medium">{WAIVER_COPY.requested}</p>
        <p className="text-xs text-muted-foreground">{WAIVER_COPY.requestedNote}</p>
      </div>
    )
  }

  return (
    <div className="space-y-2" data-testid="waiver-ask">
      {phase === 'declined' && (
        <div className="text-sm" data-testid="waiver-declined" role="status">
          <p>{WAIVER_COPY.declined}</p>
          {server?.decisionNote && <p className="text-xs text-muted-foreground" data-testid="waiver-decision-note">{WAIVER_COPY.declinedNote}: {server.decisionNote}</p>}
          {p && <p data-testid="waiver-final-total">{WAIVER_COPY.finalTotal}: <span className="font-semibold">{money(Number(p.total))}</span></p>}
        </div>
      )}
      {phase === 'cancelled' && <p className="text-sm" data-testid="waiver-cancelled" role="status">{cancelledCopy(server?.cancelReason)}</p>}
      {!canAsk ? null : (<>
      <p className="text-xs text-muted-foreground">{target.type === 'FAMILY' ? WAIVER_COPY.familyIntro : WAIVER_COPY.askIntro}</p>
      <label htmlFor={`${id}-reason`} className="text-sm font-medium">{WAIVER_COPY.reasonLabel}</label>
      <Textarea
        id={`${id}-reason`}
        rows={2}
        maxLength={WAIVER_REASON_MAX}
        placeholder={WAIVER_COPY.reasonPlaceholder}
        value={reason}
        onChange={(e) => { setReason(e.target.value); mutation.reset() }}
      />
      <div className="flex justify-between gap-2 text-xs text-muted-foreground">
        <span role={touched && problem ? 'alert' : undefined}>{touched && problem ? problem : ''}</span>
        <span data-testid="waiver-reason-count">{reason.length}/{WAIVER_REASON_MAX}</span>
      </div>
      {message && <p role="alert" className="text-sm font-medium text-destructive" data-testid="waiver-ask-error">{message}</p>}
      <Button type="button" variant="outline" loading={mutation.isPending} disabled={mutation.isPending} onClick={submit}>
        {WAIVER_COPY.ask}
      </Button>
      </>)}
    </div>
  )
}

function Provenance({ who }: { who: NonNullable<ReturnType<typeof useCollectionPreview>['preview']>['waiverRequest'] }) {
  if (!who) return null
  return (
    <p className="text-xs text-muted-foreground" data-testid="waiver-provenance">
      {who.requester?.name ? `Asked by ${who.requester.name}. ` : ''}{(who.approvedBy ?? who.approver)?.name ? `Approved by ${(who.approvedBy ?? who.approver)?.name}. ` : ''}Reason: {who.reason}
    </p>
  )
}

export type { WaiverRequest }

/** The section the collection and verify dialogs mount: the panel when the server says this person may ask (or has asked), a plain note when the method rules it out. */
export function WaiverAskSection({ payment, actions, preview, onWaiting }: {
  payment: Payment
  actions: AllowedActions | null
  preview: Preview
  onWaiting?: (waiting: boolean) => void
}) {
  const ask = useWaiverAsk({ actions, preview })
  if (ask.online) {
    return <p className="text-xs text-muted-foreground" data-testid="waive-online-note">{WAIVER_ERROR_COPY.joining_fee_waiver_not_allowed_online}</p>
  }
  if (!ask.mayAsk && !ask.showStatus) return null
  return <WaiverAskPanel payment={payment} preview={preview} canAsk={ask.mayAsk} onWaiting={onWaiting} />
}

/** Who asked for the waiver, who approved it and why: on the payment once a request was applied (verification, receipts). */
export function WaiverProvenanceBlock({ paymentId }: { paymentId: string }) {
  const { data } = useQuery({
    queryKey: ['payment-waiver', paymentId],
    queryFn: () => paymentsApi.getPayment(paymentId),
    retry: false,
    staleTime: 30_000,
  })
  const waiver = data?.data?.joiningFeeWaiver
  if (!waiver) return null
  const currency = data?.data?.payment?.currency || 'PKR'
  return (
    <div className="rounded-md border p-3 text-sm space-y-1" data-testid="waiver-details">
      <p className="font-medium">
        Joining fee waived{waiver.joiningFeeAmount != null ? `: ${formatMoney(Number(waiver.joiningFeeAmount), currency)}` : ''}
      </p>
      <p className="text-xs text-muted-foreground" data-testid="waiver-requester">Asked by {waiver.requester?.name ?? 'a team member'}</p>
      <p className="text-xs text-muted-foreground" data-testid="waiver-approver">Approved by {waiver.approvedBy?.name ?? 'an approver'}</p>
      <p className="text-xs text-muted-foreground" data-testid="waiver-reason">Reason: {waiver.reason}</p>
    </div>
  )
}
