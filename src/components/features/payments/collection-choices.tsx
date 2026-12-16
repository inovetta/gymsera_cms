'use client'

import { useId } from 'react'
import { QueryClient, keepPreviousData, useQuery } from '@tanstack/react-query'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { describeRequestError } from '@/lib/api/request-errors'
import { useDebounce } from '@/hooks/use-debounce'
import { formatMoney } from '@/lib/money'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { quotedFrom } from '@/lib/payments/charge'
import { formatDate } from '@/lib/utils'
import {
  ACTION_LABELS,
  AllowedActions,
  CollectionPreview,
  MAX_REASON_LENGTH,
  actionErrorMessage,
  isAllowed,
  isPastStart,
  needsReason,
  rangeError,
  reasonError,
  startDateRange,
} from '@/lib/subscriptions/allowed-actions'

/** What the person chose. The waiver always starts off. */
export interface CollectionChoice {
  waive: boolean
  startDate: string
  reason: string
}

export const EMPTY_CHOICE: CollectionChoice = { waive: false, startDate: '', reason: '' }

/**
 * NEW-425: the choices the server allows (`waiveJoiningFee`, `setStartDate`), what they make the
 * request body, and whether it may be sent yet. Nothing here prices anything.
 */
export function readChoice(actions: AllowedActions, choice: CollectionChoice) {
  const mayWaive = isAllowed(actions, 'waiveJoiningFee')
  const range = startDateRange(actions)
  const waive = mayWaive && choice.waive
  const startDate = range ? choice.startDate : ''
  const reasonAsked = needsReason({ waive, startDate }, range)
  const reasonProblem = reasonAsked ? reasonError(choice.reason) : null
  const dateProblem = rangeError(startDate, range)
  return {
    mayWaive,
    range,
    reasonAsked,
    reasonProblem,
    dateProblem,
    ready: !reasonProblem && !dateProblem,
    /** The fields to add to the collect / activate body. */
    body: {
      ...(waive ? { waiveJoiningFee: true as const } : {}),
      ...(startDate && !dateProblem ? { startDate } : {}),
      ...(reasonAsked && !reasonProblem ? { reason: choice.reason.trim() } : {}),
    },
  }
}

/**
 * The server's quote for this collection. A start date in the past is sent only once its reason
 * is long enough (the server refuses it without one); the amounts do not depend on the date.
 */
export function useCollectionPreview(subscriptionId: string | null | undefined, actions: AllowedActions | null, choice: CollectionChoice) {
  const reason = useDebounce(choice.reason, 300)
  const read = actions ? readChoice(actions, { ...choice, reason }) : null
  const sendStart = !!read?.body.startDate && !(isPastStart(choice.startDate, read.range) && !read.body.reason)
  const payload = read
    ? {
        waiveJoiningFee: !!read.body.waiveJoiningFee,
        ...(sendStart ? { startDate: read.body.startDate } : {}),
        ...(sendStart && read.body.reason ? { reason: read.body.reason } : {}),
      }
    : null
  const query = useQuery({
    queryKey: ['collection-preview', subscriptionId, payload],
    queryFn: () => subscriptionsApi.collectionPreview(subscriptionId!, payload!),
    enabled: !!subscriptionId && !!payload,
    placeholderData: keepPreviousData,
    retry: false,
  })
  return {
    preview: (query.data?.data ?? null) as CollectionPreview | null,
    loading: query.isFetching,
    error: query.error,
    /** True while the end date shown is not yet for the chosen start. */
    datePending: !!choice.startDate && !sendStart,
  }
}

interface Props {
  actions: AllowedActions
  choice: CollectionChoice
  onChange: (choice: CollectionChoice) => void
  preview: ReturnType<typeof useCollectionPreview>
  /** Hide the amounts (activation without payment takes no money). */
  showAmounts?: boolean
}

export function CollectionChoices({ actions, choice, onChange, preview, showAmounts = true }: Props) {
  const id = useId()
  const read = readChoice(actions, choice)
  const p = preview.preview
  // NEW-432: an option-priced payment is collected at its frozen quote; its waiver (if any) is already in it.
  const quoted = quotedFrom(p)
  const currency = p?.currency || 'PKR'
  const money = (value: number) => formatMoney(value, currency)
  const set = (patch: Partial<CollectionChoice>) => onChange({ ...choice, ...patch })

  return (
    <div className="space-y-3">
      {showAmounts && (
        <div className="rounded-md border p-3 text-sm space-y-1" data-testid="collection-breakdown" aria-busy={preview.loading}>
          {p && quoted ? (
            <PriceLines lines={quoted.lines} total={quoted.total} currency={currency} testIdPrefix="collection-line" />
          ) : p ? (
            <>
              <Row label="Plan" value={money(p.planAmount)} />
              <Row label="Joining fee" value={money(p.joiningFee)} />
              <Row label="Security fee" value={money(p.securityFee)} />
              {p.waivedAmount > 0 && <Row label="Waived" value={`− ${money(p.waivedAmount)}`} testId="collection-waived" />}
              <div className="flex justify-between border-t pt-1 font-semibold">
                <span>Total</span>
                <span data-testid="collection-total">{money(p.total)}</span>
              </div>
            </>
          ) : preview.error ? null : (
            <p className="text-muted-foreground">Working out the amount…</p>
          )}
        </div>
      )}

      {read.mayWaive && !quoted && (!p || p.joiningFee > 0) && (
        <label className="flex items-center justify-between gap-3 text-sm" htmlFor={`${id}-waive`}>
          <span>{ACTION_LABELS.waiveJoiningFee}</span>
          <Switch id={`${id}-waive`} checked={choice.waive} onCheckedChange={(on) => set({ waive: on })} />
        </label>
      )}

      {read.range && (
        <div className="space-y-1">
          <label htmlFor={`${id}-start`} className="text-sm font-medium">
            Start date <span className="text-xs text-muted-foreground">(optional)</span>
          </label>
          <Input
            id={`${id}-start`}
            type="date"
            min={read.range.min}
            max={read.range.max}
            value={choice.startDate}
            onChange={(e) => set({ startDate: e.target.value })}
          />
          {read.dateProblem ? (
            <p role="alert" className="text-xs text-destructive">{read.dateProblem}</p>
          ) : (
            p && (
              <p className="text-xs text-muted-foreground" data-testid="collection-period">
                {preview.datePending
                  ? 'Give the reason to see the end date.'
                  : `${p.startDate ? formatDate(p.startDate) : 'Today'} → ${p.endDate ? formatDate(p.endDate) : '—'}`}
              </p>
            )
          )}
        </div>
      )}

      {read.reasonAsked && (
        <div className="space-y-1">
          <label htmlFor={`${id}-reason`} className="text-sm font-medium">Reason *</label>
          <Textarea
            id={`${id}-reason`}
            rows={2}
            maxLength={MAX_REASON_LENGTH}
            placeholder={choice.waive ? 'e.g. Joining fee waived for a returning member' : 'e.g. Member started training on that day'}
            value={choice.reason}
            onChange={(e) => set({ reason: e.target.value })}
          />
          {read.reasonProblem && <p className="text-xs text-muted-foreground">{read.reasonProblem}</p>}
        </div>
      )}

      {preview.error != null && (
        <p role="alert" className="text-sm font-medium text-destructive" data-testid="collection-preview-error">
          {actionErrorMessage(preview.error) ?? describeRequestError(preview.error, 'The amount could not be worked out. Close and try again.')}
        </p>
      )}
    </div>
  )
}

function Row({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span data-testid={testId}>{value}</span>
    </div>
  )
}

/**
 * After a successful action: refetch the lists and the Subscription Detail (the action answers with
 * `data.payment` only), and mark the collection preview stale without asking for it again. The dialog
 * is still mounted while it closes; a refetch would quote a membership that is no longer pending.
 */
export function refreshAfterCollection(queryClient: QueryClient, keys: string[]) {
  for (const key of keys) queryClient.invalidateQueries({ queryKey: [key] })
  queryClient.invalidateQueries({ queryKey: ['collection-preview'], refetchType: 'none' })
}
