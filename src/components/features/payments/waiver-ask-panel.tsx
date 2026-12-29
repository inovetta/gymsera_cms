'use client'

import { useEffect, useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { familyApi } from '@/lib/api/family'
import { paymentsApi } from '@/lib/api/payments'
import { WAIVER_REASON_MAX, waiverRequestsApi, type WaiverRequest, type WaiverTargetType } from '@/lib/api/waiver-requests'
import { describeRequestError, serverCode } from '@/lib/api/request-errors'
import { holdsAtBranch } from '@/lib/access/menu'
import { useGymAccess } from '@/hooks/use-gym-access'
import { formatMoney } from '@/lib/money'
import { quotedFrom } from '@/lib/payments/charge'
import { isAllowed, type AllowedActions } from '@/lib/subscriptions/allowed-actions'
import { WAIVER_COPY, WAIVER_ERROR_COPY, waiverErrorMessage, waiverReasonError } from '@/lib/waiver/copy'
import { knownPricingError } from '@/lib/pricing/errors'
import type { Payment } from '@/types'
import type { useCollectionPreview } from './collection-choices'

const OFFLINE_METHODS = new Set(['CASH', 'BANK_TRANSFER'])

/** What the panel needs to know to decide whether to show itself (the server still decides on submit). */
export function useWaiverAsk({ payment, branchId, actions, preview }: {
  payment: Payment
  branchId?: string | null
  actions: AllowedActions | null
  preview: ReturnType<typeof useCollectionPreview>
}) {
  const { organization } = useGymAccess()
  const p = preview.preview
  const quoted = quotedFrom(p)
  const joiningOwed = !!p && (p.joiningFeeWaived === true || p.waivedAmount > 0 || (quoted
    ? quoted.lines.some((l) => l.type === 'JOINING_FEE' && (Number(l.amount) > 0 || (l as { waived?: boolean }).waived === true))
    : p.joiningFee > 0))
  const mayRecord = !!branchId && holdsAtBranch(organization, branchId, 'payments.record')
  const waive = actions?.waiveJoiningFee
  // Someone who may waive does it with the switch, except on a family payment, which can only be waived by a request.
  const family = waive?.reason === 'family_quote_required'
  const mayAsk = !!actions && payment.paymentFor === 'MEMBERSHIP' && payment.status === 'PENDING' && mayRecord && !isAllowed(actions, 'waiveJoiningFee')
    && (waive?.reason === 'permission_denied' || family)
  const offline = OFFLINE_METHODS.has(String(payment.method).toUpperCase())
  return { mayAsk, joiningOwed, offline, family }
}

type Phase = 'idle' | 'waiting' | 'approved' | 'declined' | 'cancelled'

/**
 * Ask for a joining-fee waiver instead of waiving it. Asking records no money. The decision is read from the
 * collection preview, which the server answers with the reduced total once the request is approved.
 */
export function WaiverAskPanel({ payment, branchId, method, startDate, preview, onWaiting }: {
  payment: Payment
  branchId?: string | null
  /** The method chosen for the collection: the server cancels the request if it differs from the payment's. */
  method: string
  startDate: string
  preview: ReturnType<typeof useCollectionPreview>
  onWaiting?: (waiting: boolean) => void
}) {
  const id = useId()
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [sent, setSent] = useState<{ method: string; startDate: string } | null>(null)

  // A family has one payment: the request is made for the family, whose id the family list knows by its payment.
  const families = useQuery({
    queryKey: ['family-of-payment', payment.id, branchId],
    queryFn: () => familyApi.listFamilies({ branchId: branchId ?? undefined, status: 'PENDING', limit: 100 }),
    enabled: !!branchId,
    retry: false,
    staleTime: 60_000,
  })
  const familyId = families.data?.data?.families?.find((f) => f.paymentId === payment.id)?.id ?? null
  const target: { type: WaiverTargetType; id: string } = familyId ? { type: 'FAMILY', id: familyId } : { type: 'PAYMENT', id: payment.id }

  const mutation = useMutation({
    mutationFn: () => waiverRequestsApi.create({ targetType: target.type, targetId: target.id, reason: reason.trim() }),
    onSuccess: () => setSent({ method, startDate }),
    onError: (error) => {
      // Already asked, in this screen or another: it is waiting, whoever asked.
      if (serverCode(error) === 'waiver_request_already_open') setSent({ method, startDate })
      else if (serverCode(error) === 'waiver_already_approved') queryClient.invalidateQueries({ queryKey: ['collection-preview'] })
    },
  })

  const p = preview.preview
  const server = p?.waiverRequest ?? null
  const changed = !!sent && (sent.method !== method || sent.startDate !== startDate)
  const phase: Phase =
    server?.status === 'APPROVED' || (p?.joiningFeeWaived === true && !!server) ? 'approved'
    : server?.status === 'DECLINED' ? 'declined'
    : server?.status === 'CANCELLED' || changed ? 'cancelled'
    : sent ? 'waiting'
    : mutation.error && serverCode(mutation.error) === 'waiver_already_approved' ? 'approved'
    : 'idle'

  useEffect(() => { onWaiting?.(phase === 'waiting') }, [phase, onWaiting])

  const problem = waiverReasonError(reason)
  const submit = () => {
    setTouched(true)
    if (problem) return
    mutation.mutate()
  }
  const reset = () => { setSent(null); setReason(''); setTouched(false); mutation.reset() }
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
          {p && <p data-testid="waiver-final-total">{WAIVER_COPY.finalTotal}: <span className="font-semibold">{money(Number(p.total))}</span></p>}
        </div>
      )}
      {phase === 'cancelled' && <p className="text-sm" data-testid="waiver-cancelled" role="status">{WAIVER_COPY.cancelled}</p>}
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
      <Button type="button" variant="outline" loading={mutation.isPending} disabled={mutation.isPending || families.isLoading} onClick={submit}>
        {WAIVER_COPY.ask}
      </Button>
    </div>
  )
}

function Provenance({ who }: { who: NonNullable<ReturnType<typeof useCollectionPreview>['preview']>['waiverRequest'] }) {
  if (!who) return null
  return (
    <p className="text-xs text-muted-foreground" data-testid="waiver-provenance">
      {who.requester?.name ? `Asked by ${who.requester.name}. ` : ''}{who.approvedBy?.name ? `Approved by ${who.approvedBy.name}. ` : ''}Reason: {who.reason}
    </p>
  )
}

export type { WaiverRequest }

/** The section the collection and verify dialogs mount: the panel when this person may ask, a plain note when the method rules it out. */
export function WaiverAskSection({ payment, branchId, actions, preview, method, startDate, onWaiting }: {
  payment: Payment
  branchId?: string | null
  actions: AllowedActions | null
  preview: ReturnType<typeof useCollectionPreview>
  method: string
  startDate: string
  onWaiting?: (waiting: boolean) => void
}) {
  const ask = useWaiverAsk({ payment, branchId, actions, preview })
  if (!ask.mayAsk || !ask.joiningOwed) return null
  if (!ask.offline) {
    return <p className="text-xs text-muted-foreground" data-testid="waive-online-note">{WAIVER_ERROR_COPY.joining_fee_waiver_not_allowed_online}</p>
  }
  return <WaiverAskPanel payment={payment} branchId={branchId} method={method} startDate={startDate} preview={preview} onWaiting={onWaiting} />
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
