'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DataTable, Column } from '@/components/features/data-table'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { formatDate } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'
import {
  FREEZE_STATUS_LABEL,
  REJECT_REASON_REQUIRED,
  approvedDaysInput,
  freezeEndDate,
  freezeErrorMessage,
  freezeMemberCode,
  freezeMemberName,
  isFreezeGone,
  remainingAllowance,
  type FreezeRequest,
  type FreezeStatus,
} from '@/lib/subscriptions/freeze'

export const FREEZE_QUEUE_KEY = 'freeze-requests'

const STATUS_FILTERS: Array<FreezeStatus | 'all'> = ['PENDING', 'APPROVED', 'REJECTED', 'ENDED_EARLY', 'COMPLETED', 'WITHDRAWN', 'all']

interface Props {
  /** Branches the person can see subscriptions at: `{id, name}`. */
  branches: Array<{ id: string; name: string }>
  /** A branch to pin the queue to (one-branch staff), else the filter offers all. */
  pinnedBranchId?: string
}

const tone = (s: FreezeStatus) => (s === 'PENDING' ? 'secondary' : s === 'REJECTED' || s === 'CANCELLED' || s === 'WITHDRAWN' ? 'outline' : 'default')

export function FreezeRequestsPanel({ branches, pinnedBranchId }: Props) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<FreezeStatus | 'all'>('PENDING')
  const [branchId, setBranchId] = useState<string>('all')
  const [decide, setDecide] = useState<{ request: FreezeRequest; mode: 'APPROVE' | 'REJECT' } | null>(null)
  const [ending, setEnding] = useState<FreezeRequest | null>(null)

  const effectiveBranch = pinnedBranchId ?? (branchId === 'all' ? undefined : branchId)
  const branchName = (id: string) => branches.find((b) => b.id === id)?.name ?? '—'

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [FREEZE_QUEUE_KEY, status, effectiveBranch ?? 'all'],
    queryFn: () => subscriptionsApi.getFreezeRequests({
      ...(status !== 'all' ? { status } : {}),
      ...(effectiveBranch ? { branchId: effectiveBranch } : {}),
    }),
    retry: false,
  })
  const requests = data?.data?.requests ?? []

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: [FREEZE_QUEUE_KEY] })
    queryClient.invalidateQueries({ queryKey: ['staff-subscriptions'] })
    queryClient.invalidateQueries({ queryKey: ['subscription-detail'] })
  }
  /** A request that vanished (decided elsewhere, or outside the person's scope) just leaves the list. */
  const gone = (err: unknown) => {
    if (isFreezeGone(err)) { refresh(); setDecide(null); setEnding(null); return true }
    return false
  }

  const columns: Column<FreezeRequest>[] = [
    {
      key: 'member',
      header: 'Member',
      cell: (r) => (
        <div>
          <p className="text-sm font-medium leading-none">{freezeMemberName(r)}</p>
          {freezeMemberCode(r) && <p className="text-xs text-muted-foreground mt-1">{freezeMemberCode(r)}</p>}
        </div>
      ),
    },
    { key: 'plan', header: 'Plan', cell: (r) => <span className="text-sm">{r.planName ?? '—'}</span> },
    { key: 'branch', header: 'Branch', cell: (r) => <span className="text-sm">{branchName(r.branchId)}</span> },
    {
      key: 'start',
      header: 'Starts',
      cell: (r) => <span className="text-sm whitespace-nowrap">{formatDate(r.startDate)}</span>,
    },
    {
      key: 'days',
      header: 'Days',
      cell: (r) => (
        <span className="text-sm whitespace-nowrap">
          {r.requestedDays}
          {r.approvedDays != null && r.approvedDays !== r.requestedDays ? ` (approved ${r.approvedDays})` : ''}
        </span>
      ),
    },
    {
      key: 'allowance',
      header: 'Allowance',
      cell: (r) => {
        const left = remainingAllowance(r)
        return (
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {typeof r.allowanceDays === 'number' ? `${r.usedDays ?? 0} used · ${left} left of ${r.allowanceDays}` : '—'}
          </span>
        )
      },
    },
    { key: 'reason', header: 'Reason', className: 'max-w-[16rem]', cell: (r) => <span className="text-sm line-clamp-2">{r.reason ?? '—'}</span> },
    {
      key: 'requestedAt',
      header: 'Requested',
      cell: (r) => <span className="text-xs text-muted-foreground whitespace-nowrap">{r.requestedAt ? formatDate(r.requestedAt) : '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => <Badge variant={tone(r.status)} className="text-xs">{FREEZE_STATUS_LABEL[r.status] ?? r.status}</Badge>,
    },
    {
      key: 'actions',
      header: '',
      cell: (r) => (
        <div className="flex gap-2 justify-end">
          {r.status === 'PENDING' && (
            <>
              <Button size="sm" onClick={() => setDecide({ request: r, mode: 'APPROVE' })}>Approve</Button>
              <Button size="sm" variant="outline" onClick={() => setDecide({ request: r, mode: 'REJECT' })}>Reject</Button>
            </>
          )}
          {r.status === 'APPROVED' && (
            <Button size="sm" variant="outline" onClick={() => setEnding(r)}>End freeze early</Button>
          )}
        </div>
      ),
    },
  ]

  return (
    <div data-testid="freeze-requests-panel">
      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
          <SelectTrigger className="w-48" aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((s) => (
              <SelectItem key={s} value={s}>{s === 'all' ? 'All statuses' : FREEZE_STATUS_LABEL[s]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!pinnedBranchId && branches.length > 1 && (
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger className="w-48" aria-label="Branch"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All branches</SelectItem>
              {branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>

      <DataTable
        columns={columns}
        data={requests}
        loading={isLoading}
        error={error}
        errorWhat="the freeze requests"
        onRetry={() => refetch()}
        emptyTitle={status === 'PENDING' ? 'No freeze requests waiting' : 'No freeze requests found'}
        emptyDescription="A member's request to freeze a membership appears here for review."
      />

      <DecideDialog
        target={decide}
        onClose={() => setDecide(null)}
        onDone={(msg) => { setDecide(null); refresh(); toast({ title: msg }) }}
        onError={(err) => {
          if (gone(err)) { toast({ title: 'No longer available', description: freezeErrorMessage(err) }); return }
          // Decided by someone else: the queue reloads so this row shows its new state.
          if ((err as any)?.response?.data?.code === 'freeze_request_decided') { setDecide(null); refresh() }
          toast({ title: 'Could not save', description: freezeErrorMessage(err), variant: 'destructive' })
        }}
      />
      <EndEarlyDialog
        target={ending}
        onClose={() => setEnding(null)}
        onDone={() => { setEnding(null); refresh(); toast({ title: 'Freeze ended' }) }}
        onError={(err) => {
          if (gone(err)) { toast({ title: 'No longer available', description: freezeErrorMessage(err) }); return }
          if ((err as any)?.response?.data?.code === 'freeze_not_active') refresh()
          toast({ title: 'Could not end the freeze', description: freezeErrorMessage(err), variant: 'destructive' })
        }}
      />
    </div>
  )
}

function DecideDialog({ target, onClose, onDone, onError }: {
  target: { request: FreezeRequest; mode: 'APPROVE' | 'REJECT' } | null
  onClose: () => void
  onDone: (message: string) => void
  onError: (err: unknown) => void
}) {
  const [days, setDays] = useState('')
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const request = target?.request
  const remaining = request ? remainingAllowance(request) : null
  const approve = target?.mode === 'APPROVE'
  const daysCheck = approve ? approvedDaysInput(days, remaining) : {}
  const reasonMissing = !approve && !reason.trim()

  const mutation = useMutation({
    mutationFn: () => subscriptionsApi.decideFreezeRequest(request!.id, approve
      ? { decision: 'APPROVE', ...(daysCheck.days !== undefined ? { approvedDays: daysCheck.days } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) }
      : { decision: 'REJECT', reason: reason.trim() }),
    onSuccess: () => { onDone(approve ? 'Freeze approved' : 'Freeze rejected'); reset() },
    onError,
  })
  const reset = () => { setDays(''); setReason(''); setTouched(false) }
  const close = () => { reset(); onClose() }
  const finalDays = daysCheck.days ?? request?.requestedDays
  const endsOn = request && finalDays ? freezeEndDate(request.startDate, finalDays) : null

  return (
    <Dialog open={!!target} onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{approve ? 'Approve freeze' : 'Reject freeze'}</DialogTitle>
          {request && (
            <DialogDescription>
              {freezeMemberName(request)} asked to freeze from {formatDate(request.startDate)} for {request.requestedDays} day{request.requestedDays === 1 ? '' : 's'}.
            </DialogDescription>
          )}
        </DialogHeader>
        {request && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              setTouched(true)
              if (daysCheck.error || reasonMissing) return
              mutation.mutate()
            }}
          >
            {request.reason && <p className="text-sm text-muted-foreground">“{request.reason}”</p>}
            {approve ? (
              <div className="space-y-1">
                <Label htmlFor="freeze-approved-days">Approve for (days) <span className="text-xs text-muted-foreground">(optional, {request.requestedDays} as asked)</span></Label>
                <Input id="freeze-approved-days" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} placeholder={String(request.requestedDays)} />
                <p className="text-xs text-muted-foreground">
                  {remaining !== null ? `${remaining} day${remaining === 1 ? '' : 's'} of the allowance left (${request.usedDays ?? 0} used of ${request.allowanceDays}).` : 'The server checks the allowance.'}
                  {endsOn && ` Freeze ends ${formatDate(endsOn)}.`}
                </p>
                {daysCheck.error && <p role="alert" className="text-xs text-destructive">{daysCheck.error}</p>}
              </div>
            ) : (
              <div className="space-y-1">
                <Label htmlFor="freeze-reject-reason">Reason</Label>
                <Textarea id="freeze-reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Shown to the member" maxLength={500} />
                {touched && reasonMissing && <p role="alert" className="text-xs text-destructive">{REJECT_REASON_REQUIRED}</p>}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>Cancel</Button>
              <Button type="submit" variant={approve ? 'default' : 'destructive'} loading={mutation.isPending}>
                {approve ? 'Approve' : 'Reject'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Ends an approved freeze early (NEW-429). The server works out the new end date from the days used. */
export function EndEarlyDialog({ target, onClose, onDone, onError }: {
  target: Pick<FreezeRequest, 'id' | 'subscriptionId' | 'startDate'> & Partial<FreezeRequest> | null
  onClose: () => void
  onDone: () => void
  onError: (err: unknown) => void
}) {
  const [reason, setReason] = useState('')
  const mutation = useMutation({
    mutationFn: () => subscriptionsApi.endFreezeEarly(target!.subscriptionId, target!.id, reason.trim() || undefined),
    onSuccess: () => { setReason(''); onDone() },
    onError,
  })
  return (
    <Dialog open={!!target} onOpenChange={(open) => { if (!open) { setReason(''); onClose() } }}>
      <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>End freeze early</DialogTitle>
          <DialogDescription>
            Access returns now. The end date moves back to match the days actually frozen.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="freeze-end-reason">Reason <span className="text-xs text-muted-foreground">(optional)</span></Label>
          <Textarea id="freeze-end-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => { setReason(''); onClose() }}>Keep freeze</Button>
          <Button type="button" onClick={() => mutation.mutate()} loading={mutation.isPending}>End freeze</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
