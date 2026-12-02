'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ArrowLeft, Pencil } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { PageHeader } from '@/components/features/page-header'
import { ConfirmDialog } from '@/components/features/confirm-dialog'
import { ErrorState } from '@/components/features/error-state'
import { NoAccess } from '@/components/features/no-access'
import { COMMITTEE_FORM_FIELDS, CommitteeFormDialog } from '@/components/features/committee/committee-form-dialog'
import { MoneyDialog } from '@/components/features/committee/money-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  CommitteeDetail,
  CommitteePayment,
  CommitteePaymentInput,
  CommitteePayoutInput,
  CommitteeRound,
  CommitteeUpdate,
  committeesApi,
} from '@/lib/api/committees'
import { describeRequestError } from '@/lib/api/request-errors'
import { committeeError } from '@/lib/committee/errors'
import {
  ROUND_STATE,
  currencyLabel,
  formatDay,
  frequencyLabel,
  money,
  netText,
  nextDueText,
  progressPercent,
  roundRemainingMinor,
  roundState,
  todayIn,
} from '@/lib/committee/view'
import { toApiAmount, toMinor } from '@/lib/money'
import { useCommitteeAccess } from '@/hooks/use-committee-access'
import { useToast } from '@/hooks/use-toast'

function SummaryCards({ committee }: { committee: CommitteeDetail }) {
  const { summary } = committee
  const overdue = summary.overdueRoundsCount
  const cards = [
    { label: 'Paid so far', value: money(committee, summary.totalPaid) },
    { label: 'Still to pay', value: money(committee, summary.totalRemaining) },
    {
      label: 'Payout received',
      value: summary.payoutReceived === null ? 'Not yet' : money(committee, summary.payoutReceived),
      hint: summary.payoutReceivedDate
        ? [`On ${formatDay(summary.payoutReceivedDate)}`, committee.payoutNote].filter(Boolean).join(' · ')
        : `Expected ${money(committee, summary.expectedPayout)} in round ${committee.payoutTurn}`,
    },
    { label: 'Net position', value: netText(committee), hint: 'Received minus paid' },
    {
      label: 'Next due',
      value: committee.status === 'archived' ? '—' : nextDueText(committee),
      hint: overdue > 0 ? `${overdue} round${overdue === 1 ? '' : 's'} overdue (${money(committee, summary.overdueAmount)})` : undefined,
    },
  ]
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="committee-summary">
      {cards.map((c) => (
        <Card key={c.label}>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
            <p className="mt-1 text-lg font-bold">{c.value}</p>
            {c.hint && <p className="mt-1 text-xs text-muted-foreground">{c.hint}</p>}
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

export default function CommitteeDetailPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { allowed, checking, organizationId } = useCommitteeAccess()
  const [editing, setEditing] = useState(false)
  const [paying, setPaying] = useState<CommitteeRound | null>(null)
  const [fixing, setFixing] = useState<{ round: CommitteeRound; payment: CommitteePayment } | null>(null)
  const [removing, setRemoving] = useState<{ round: CommitteeRound; payment: CommitteePayment } | null>(null)
  const [payout, setPayout] = useState(false)
  const [archiving, setArchiving] = useState(false)

  const query = useQuery({
    queryKey: ['committee', organizationId, id],
    queryFn: () => committeesApi.get(id),
    enabled: allowed && !!id,
  })
  const committee = query.data?.data?.committee

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['committee', organizationId, id] })
    queryClient.invalidateQueries({ queryKey: ['committees'] })
  }
  const done = (title: string, close: () => void) => () => {
    refresh()
    close()
    toast({ title })
  }

  const update = useMutation({
    mutationFn: (body: CommitteeUpdate) => committeesApi.update(id, body),
    onSuccess: done('Committee updated', () => setEditing(false)),
  })
  const pay = useMutation({
    mutationFn: (v: { roundId: string; body: CommitteePaymentInput }) => committeesApi.recordPayment(id, v.roundId, v.body),
    onSuccess: done('Payment recorded', () => setPaying(null)),
  })
  const fix = useMutation({
    mutationFn: (v: { paymentId: string; body: Partial<CommitteePaymentInput> }) => committeesApi.updatePayment(id, v.paymentId, v.body),
    onSuccess: done('Payment updated', () => setFixing(null)),
  })
  const remove = useMutation({
    mutationFn: (paymentId: string) => committeesApi.removePayment(id, paymentId),
    onSuccess: done('Payment removed', () => setRemoving(null)),
    onError: (error) => {
      setRemoving(null)
      refresh()
      toast({ title: 'Error', description: describeRequestError(error, 'The payment could not be removed.'), variant: 'destructive' })
    },
  })
  const receive = useMutation({
    mutationFn: (body: CommitteePayoutInput) => committeesApi.recordPayout(id, body),
    onSuccess: done('Payout recorded', () => setPayout(false)),
  })
  const archive = useMutation({
    mutationFn: () => committeesApi.archive(id),
    onSuccess: () => {
      refresh()
      toast({ title: 'Committee archived' })
      router.push('/gym/committee')
    },
    onError: (error) => {
      setArchiving(false)
      toast({ title: 'Error', description: describeRequestError(error, 'The committee could not be archived.'), variant: 'destructive' })
    },
  })

  const today = todayIn(committee?.timezone)
  const readOnly = committee?.status === 'archived'
  const unit = currencyLabel(committee?.currency)
  // After a refusal the record on screen may be out of date, so closing the dialog reads it again.
  const close = (hide: () => void, failed: boolean) => () => {
    hide()
    if (failed) refresh()
  }
  const saveFix = (payment: CommitteePayment, v: { amount: string; date: string; note: string }) => {
    const body: Partial<CommitteePaymentInput> = {}
    if (toMinor(v.amount) !== toMinor(payment.amount)) body.amount = v.amount
    if (v.date !== payment.paidDate) body.paidDate = v.date
    if (v.note !== (payment.note ?? '')) body.note = v.note || null
    if (Object.keys(body).length === 0) setFixing(null)
    else fix.mutate({ paymentId: payment.id, body })
  }
  const asText = (minor: number | null) => (minor === null || minor <= 0 ? '' : String(toApiAmount(minor)))

  return (
    <>
      <Header title="My Committee" description="Your own money. Not part of your gym's accounts." />
      <div className="space-y-6 p-6 animate-fade-in">
        {checking ? (
          <Skeleton className="h-40 rounded-lg" />
        ) : !allowed ? (
          <NoAccess what="My Committee" needs="My Committee" />
        ) : (
          <>
            <Link href="/gym/committee" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              <ArrowLeft className="h-4 w-4" />
              All committees
            </Link>
            {query.isLoading ? (
              <Skeleton className="h-64 rounded-lg" />
            ) : query.error || !committee ? (
              <ErrorState error={query.error} what="this committee" onRetry={() => query.refetch()} />
            ) : (
              <>
                <PageHeader
                  title={committee.name}
                  description={`${money(committee, committee.roundAmount)} · ${frequencyLabel(committee.frequency)} · ${committee.participants} participants · started ${formatDay(committee.startDate)} · your payout is round ${committee.payoutTurn}`}
                  action={
                    readOnly ? (
                      <Badge variant="secondary">Archived</Badge>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {committee.status === 'completed' && <Badge variant="secondary">Completed</Badge>}
                        <Button onClick={() => { receive.reset(); setPayout(true) }}>
                          {committee.payoutReceivedDate ? 'Change payout' : 'Record payout received'}
                        </Button>
                        <Button variant="outline" onClick={() => { update.reset(); setEditing(true) }}>
                          <Pencil className="mr-2 h-4 w-4" />
                          Edit
                        </Button>
                        <Button variant="outline" onClick={() => setArchiving(true)}>
                          <Archive className="mr-2 h-4 w-4" />
                          Archive
                        </Button>
                      </div>
                    )
                  }
                />
                <SummaryCards committee={committee} />
                <div className="space-y-1">
                  <Progress value={progressPercent(committee)} className="h-2" aria-label="Progress" />
                  <p className="text-sm text-muted-foreground">
                    {committee.summary.paidRounds} of {committee.summary.totalRounds} rounds paid
                  </p>
                </div>
                {committee.notes && <p className="whitespace-pre-wrap text-sm">{committee.notes}</p>}

                <Card>
                  <CardContent className="overflow-x-auto p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Round</TableHead>
                          <TableHead>Due date</TableHead>
                          <TableHead>Amount due</TableHead>
                          <TableHead>Paid</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Note</TableHead>
                          <TableHead><span className="sr-only">Actions</span></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {committee.rounds.map((round) => {
                          const state = roundState(round, today)
                          return (
                            <TableRow key={round.id} data-testid={`round-${round.roundNumber}`}>
                              <TableCell>
                                {round.roundNumber}
                                {round.roundNumber === committee.payoutTurn && (
                                  <Badge variant="outline" className="ml-2">Your payout</Badge>
                                )}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">{formatDay(round.dueDate)}</TableCell>
                              <TableCell className="whitespace-nowrap">{money(committee, round.amountDue)}</TableCell>
                              <TableCell className="whitespace-nowrap">
                                {money(committee, round.amountPaid)}
                                <ul>
                                  {round.payments.map((payment) => {
                                    const which = `${money(committee, payment.amount)} paid on ${formatDay(payment.paidDate)}, round ${round.roundNumber}`
                                    return (
                                      <li key={payment.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                                        <span>{money(committee, payment.amount)} on {formatDay(payment.paidDate)}</span>
                                        {!readOnly && (
                                          <>
                                            <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" aria-label={`Edit payment: ${which}`} onClick={() => { fix.reset(); setFixing({ round, payment }) }}>
                                              Edit
                                            </Button>
                                            <Button size="sm" variant="ghost" className="h-6 px-2 text-xs text-destructive" aria-label={`Remove payment: ${which}`} onClick={() => setRemoving({ round, payment })}>
                                              Remove
                                            </Button>
                                          </>
                                        )}
                                      </li>
                                    )
                                  })}
                                </ul>
                              </TableCell>
                              <TableCell><Badge variant={ROUND_STATE[state].variant}>{ROUND_STATE[state].label}</Badge></TableCell>
                              <TableCell className="max-w-56 text-sm text-muted-foreground">
                                {round.payments.map((p) => p.note).filter(Boolean).join(' · ')}
                              </TableCell>
                              <TableCell className="text-right">
                                {!readOnly && roundRemainingMinor(round) > 0 && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    aria-label={`Record payment for round ${round.roundNumber}`}
                                    onClick={() => { pay.reset(); setPaying(round) }}
                                  >
                                    Record payment
                                  </Button>
                                )}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                <CommitteeFormDialog
                  open={editing}
                  onOpenChange={(open) => (open ? setEditing(true) : close(() => setEditing(false), !!update.error)())}
                  committee={committee}
                  saving={update.isPending}
                  error={committeeError(update.error, 'The changes could not be saved.', COMMITTEE_FORM_FIELDS)}
                  onUpdate={(body) => update.mutate(body)}
                />

                {paying && (
                  <MoneyDialog
                    title="Record payment"
                    description={`Round ${paying.roundNumber}, due ${formatDay(paying.dueDate)}. ${money(committee, paying.amountRemaining)} left. You can pay part of it now.`}
                    amountLabel={`Amount paid (${unit})`}
                    dateLabel="Date paid"
                    dateField="paidDate"
                    confirmLabel="Record payment"
                    initialAmount={asText(roundRemainingMinor(paying))}
                    initialDate={today}
                    maxDate={today}
                    saving={pay.isPending}
                    error={committeeError(pay.error, 'The payment could not be recorded.', ['amount', 'paidDate', 'note'])}
                    onClose={close(() => setPaying(null), !!pay.error)}
                    onSave={(v) => pay.mutate({ roundId: paying.id, body: { amount: v.amount, paidDate: v.date, ...(v.note ? { note: v.note } : {}) } })}
                  />
                )}

                {fixing && (
                  <MoneyDialog
                    title="Edit payment"
                    description={`Round ${fixing.round.roundNumber}, due ${formatDay(fixing.round.dueDate)}. The round is ${money(committee, fixing.round.amountDue)} in total.`}
                    amountLabel={`Amount paid (${unit})`}
                    dateLabel="Date paid"
                    dateField="paidDate"
                    confirmLabel="Save changes"
                    initialAmount={asText(toMinor(fixing.payment.amount))}
                    initialDate={fixing.payment.paidDate}
                    initialNote={fixing.payment.note ?? ''}
                    maxDate={today}
                    saving={fix.isPending}
                    error={committeeError(fix.error, 'The payment could not be changed.', ['amount', 'paidDate', 'note'])}
                    onClose={close(() => setFixing(null), !!fix.error)}
                    onSave={(v) => saveFix(fixing.payment, v)}
                  />
                )}

                {payout && (
                  <MoneyDialog
                    title={committee.payoutReceivedDate ? 'Change payout' : 'Record payout received'}
                    description={`Expected ${money(committee, committee.expectedPayoutAmount)}. Enter what you actually received.`}
                    amountLabel={`Amount received (${unit})`}
                    dateLabel="Date received"
                    dateField="receivedDate"
                    confirmLabel="Save payout"
                    initialAmount={asText(toMinor(committee.payoutReceivedAmount ?? committee.expectedPayoutAmount))}
                    initialDate={committee.payoutReceivedDate ?? today}
                    initialNote={committee.payoutNote ?? ''}
                    maxDate={today}
                    saving={receive.isPending}
                    error={committeeError(receive.error, 'The payout could not be recorded.', ['amount', 'receivedDate', 'note'])}
                    onClose={close(() => setPayout(false), !!receive.error)}
                    onSave={(v) =>
                      receive.mutate({
                        amount: v.amount,
                        receivedDate: v.date,
                        // Without the key the server keeps the old note; null clears it.
                        ...(v.note || committee.payoutNote ? { note: v.note || null } : {}),
                      })
                    }
                  />
                )}

                <ConfirmDialog
                  open={!!removing}
                  onOpenChange={(open) => !open && setRemoving(null)}
                  title="Remove this payment?"
                  description={
                    removing
                      ? `${money(committee, removing.payment.amount)} paid on ${formatDay(removing.payment.paidDate)} for round ${removing.round.roundNumber} will be removed, and the round and totals worked out again.`
                      : ''
                  }
                  confirmLabel="Remove payment"
                  loading={remove.isPending}
                  onConfirm={() => removing && remove.mutate(removing.payment.id)}
                />

                <ConfirmDialog
                  open={archiving}
                  onOpenChange={setArchiving}
                  title="Archive this committee?"
                  description="It leaves your list and its reminders stop. Nothing is deleted; you can see it again with Show archived."
                  confirmLabel="Archive"
                  loading={archive.isPending}
                  onConfirm={() => archive.mutate()}
                />
              </>
            )}
          </>
        )}
      </div>
    </>
  )
}
