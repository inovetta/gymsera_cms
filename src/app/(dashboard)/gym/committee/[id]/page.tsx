'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ArrowLeft, Pencil } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { PageHeader } from '@/components/features/page-header'
import { ConfirmDialog } from '@/components/features/confirm-dialog'
import { ErrorState } from '@/components/features/error-state'
import { NoAccess } from '@/components/features/no-access'
import { CommitteeFormDialog } from '@/components/features/committee/committee-form-dialog'
import { MoneyDialog } from '@/components/features/committee/money-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CommitteeDetail, CommitteeRound, CommitteeUpdate, committeesApi } from '@/lib/api/committees'
import { newIdempotencyKey } from '@/lib/api/idempotency'
import { describeRequestError } from '@/lib/api/request-errors'
import {
  ROUND_STATE,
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
  const cards = [
    { label: 'Paid so far', value: money(committee, summary.totalPaid) },
    { label: 'Still to pay', value: money(committee, summary.totalToPay) },
    {
      label: 'Payout received',
      value: money(committee, summary.payoutReceived),
      hint: committee.payoutReceivedDate
        ? `On ${formatDay(committee.payoutReceivedDate)}`
        : `Expected ${money(committee, committee.expectedPayoutAmount)} in round ${committee.payoutTurn}`,
    },
    { label: 'Net position', value: netText(committee), hint: 'Received minus paid' },
    {
      label: 'Next due',
      value: committee.status === 'ARCHIVED' ? '—' : nextDueText(committee),
      hint: summary.overdueRounds > 0 ? `${summary.overdueRounds} round${summary.overdueRounds === 1 ? '' : 's'} overdue` : undefined,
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
  const [payout, setPayout] = useState(false)
  const [archiving, setArchiving] = useState(false)
  // REL-01: the same payment sent again keeps its key; a changed one gets a new key.
  const attempt = useRef<{ body: string; key: string } | null>(null)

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
    mutationFn: (v: { roundNumber: number; amount: number; date: string; note: string }) => {
      const body = { amount: v.amount, paidDate: v.date, ...(v.note ? { note: v.note } : {}) }
      const signature = JSON.stringify([v.roundNumber, body])
      if (attempt.current?.body !== signature) attempt.current = { body: signature, key: newIdempotencyKey() }
      return committeesApi.recordPayment(id, v.roundNumber, body, attempt.current.key)
    },
    onSuccess: done('Payment recorded', () => {
      attempt.current = null
      setPaying(null)
    }),
  })
  const receive = useMutation({
    mutationFn: (v: { amount: number; date: string }) => committeesApi.recordPayout(id, { amount: v.amount, receivedDate: v.date }),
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
  const readOnly = committee?.status === 'ARCHIVED'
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
                  description={`${money(committee, committee.amountPerRound)} · ${frequencyLabel(committee.frequency)} · ${committee.participants} participants · started ${formatDay(committee.startDate)} · your payout is round ${committee.payoutTurn}`}
                  action={
                    readOnly ? (
                      <Badge variant="secondary">Archived</Badge>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {committee.status === 'COMPLETED' && <Badge variant="secondary">Completed</Badge>}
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
                            <TableRow key={round.roundNumber} data-testid={`round-${round.roundNumber}`}>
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
                                {round.paidDate && <span className="block text-xs text-muted-foreground">{formatDay(round.paidDate)}</span>}
                              </TableCell>
                              <TableCell><Badge variant={ROUND_STATE[state].variant}>{ROUND_STATE[state].label}</Badge></TableCell>
                              <TableCell className="max-w-56 text-sm text-muted-foreground">{round.note}</TableCell>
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
                  onOpenChange={setEditing}
                  committee={committee}
                  saving={update.isPending}
                  error={update.error ? describeRequestError(update.error, 'The changes could not be saved.') : null}
                  onUpdate={(body) => update.mutate(body)}
                />

                {paying && (
                  <MoneyDialog
                    title="Record payment"
                    description={`Round ${paying.roundNumber}, due ${formatDay(paying.dueDate)}. ${money(committee, toApiAmount(roundRemainingMinor(paying)))} left. You can pay part of it now.`}
                    amountLabel="Amount paid (Rs)"
                    dateLabel="Date paid"
                    confirmLabel="Record payment"
                    initialAmount={asText(roundRemainingMinor(paying))}
                    initialDate={today}
                    maxDate={today}
                    withNote
                    saving={pay.isPending}
                    error={pay.error ? describeRequestError(pay.error, 'The payment could not be recorded.') : null}
                    onClose={() => setPaying(null)}
                    onSave={(v) => pay.mutate({ ...v, roundNumber: paying.roundNumber })}
                  />
                )}

                {payout && (
                  <MoneyDialog
                    title="Record payout received"
                    description={`Expected ${money(committee, committee.expectedPayoutAmount)}. Enter what you actually received.`}
                    amountLabel="Amount received (Rs)"
                    dateLabel="Date received"
                    confirmLabel="Save payout"
                    initialAmount={asText(toMinor(committee.payoutReceivedAmount ?? committee.expectedPayoutAmount))}
                    initialDate={committee.payoutReceivedDate?.slice(0, 10) ?? today}
                    maxDate={today}
                    saving={receive.isPending}
                    error={receive.error ? describeRequestError(receive.error, 'The payout could not be recorded.') : null}
                    onClose={() => setPayout(false)}
                    onSave={(v) => receive.mutate(v)}
                  />
                )}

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
