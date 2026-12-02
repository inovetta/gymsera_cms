'use client'

import { useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Search, CheckCircle, XCircle, DollarSign, Zap, Ban, Loader2 } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { PageHeader } from '@/components/features/page-header'
import { DataTable, Column } from '@/components/features/data-table'
import { StatusBadge } from '@/components/features/status-badge'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Card, CardContent } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { subscriptionsApi, staffActionToast } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { newIdempotencyKey } from '@/lib/api/idempotency'
import { MemberSubscription, Payment, Invoice } from '@/types'
import { formatDate, formatCurrency, getInitials } from '@/lib/utils'
import { useDebounce } from '@/hooks/use-debounce'
import { useGymAccess } from '@/hooks/use-gym-access'
import { activateErrorMessage, ACTIVATE_WITHOUT_PAYMENT_PERMISSION } from '@/lib/subscriptions/activate'
import { holdsAtBranch } from '@/lib/access/menu'
import { ChargeBreakdown } from '@/components/features/payments/charge-breakdown'
import { readCharge, WAIVE_JOINING_FEE_PERMISSION } from '@/lib/payments/charge'
import { StartDateField, useBranchTimezone } from '@/components/features/payments/start-date-field'
import { SET_START_DATE_PERMISSION, startDateError } from '@/lib/subscriptions/start-date'
import { useToast } from '@/hooks/use-toast'
import { pendingPlanChange, startsOnApproval } from '@/lib/subscriptions/dates'
import { PaymentProofView } from '@/components/features/payment-proof-view'
import { CancelSubscriptionDialog } from '@/components/features/refunds/cancel-subscription-dialog'
import { RefundPolicyDialog } from '@/components/features/refunds/refund-policy-dialog'

const recordPaymentSchema = z.object({
  method: z.enum(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET']),
  notes: z.string().optional(),
})
type RecordPaymentForm = z.infer<typeof recordPaymentSchema>

const freezeSchema = z.object({
  freezeFrom: z.string().min(1, 'Required'),
  freezeTo: z.string().min(1, 'Required'),
})
type FreezeForm = z.infer<typeof freezeSchema>

export default function SubscriptionsPage() {
  const { toast } = useToast()
  const queryClient = useQueryClient()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [page, setPage] = useState(1)

  const [selectedSub, setSelectedSub] = useState<MemberSubscription | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [recordPaymentOpen, setRecordPaymentOpen] = useState(false)
  const [freezeOpen, setFreezeOpen] = useState(false)
  // NEW-253: Cancel confirms first and may return the payment; the gym's refund policy.
  const [cancelOpen, setCancelOpen] = useState(false)
  const [policyOpen, setPolicyOpen] = useState(false)

  const debouncedSearch = useDebounce(search, 400)
  const { organization } = useGymAccess()
  // NEW-407: the payment the joining fee is waived on; another payment starts with it off.
  const [waiveForPayment, setWaiveForPayment] = useState<string | null>(null)
  // NEW-408: the chosen start date belongs to the subscription it was typed on.
  const [startChoice, setStartChoice] = useState<{ id: string; date: string } | null>(null)

  const { data, isLoading, error: listError, refetch } = useQuery({
    queryKey: ['staff-subscriptions', statusFilter, page],
    queryFn: () => subscriptionsApi.getStaffSubscriptions({
      status: statusFilter !== 'all' ? statusFilter : undefined,
      page,
      limit: 20,
    }),
  })

  const { data: detailData, isLoading: detailLoading } = useQuery({
    queryKey: ['subscription-detail', selectedSub?.id],
    queryFn: () => subscriptionsApi.getStaffSubscription(selectedSub!.id),
    enabled: !!selectedSub?.id && detailOpen,
  })

  const recordPaymentForm = useForm<RecordPaymentForm>({
    resolver: zodResolver(recordPaymentSchema),
    defaultValues: { method: 'CASH', notes: '' },
  })

  const freezeForm = useForm<FreezeForm>({
    resolver: zodResolver(freezeSchema),
    defaultValues: { freezeFrom: '', freezeTo: '' },
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['staff-subscriptions'] })
    queryClient.invalidateQueries({ queryKey: ['subscription-detail', selectedSub?.id] })
  }

  const activateMutation = useMutation({
    mutationFn: (id: string) => subscriptionsApi.activateSubscription(id),
    onSuccess: () => { invalidate(); toast({ title: 'Subscription activated' }) },
    onError: (err) => toast({ title: 'Error', description: activateErrorMessage(err), variant: 'destructive' }),
  })

  const verifyMutation = useMutation({
    mutationFn: ({ id, action, startDate }: { id: string; action: 'verify' | 'reject'; startDate?: string }) =>
      paymentsApi.verifyOrRejectPayment(id, {
        action,
        ...(startDate ? { startDate } : {}),
        ...(action === 'verify' && waiveForPayment === id ? { waiveJoiningFee: true } : {}),
      }),
    onSuccess: (_, vars) => {
      invalidate()
      toast({ title: vars.action === 'verify' ? 'Payment verified — subscription activated' : 'Payment rejected' })
    },
    onError: (err: any) => toast({ title: 'Error', description: err?.response?.data?.message ?? 'Failed', variant: 'destructive' }),
  })

  // POST /payments needs an Idempotency-Key. Same key for a retry of this request; a new one once it succeeded.
  const recordKey = useRef(newIdempotencyKey())
  const recordPaymentMutation = useMutation({
    mutationFn: async (values: RecordPaymentForm) => {
      const sub = detailData?.data?.subscription ?? selectedSub!
      // NEW-407: the amount is the server's (a returning member pays no joining fee), not a sum made here.
      const charge = readCharge(
        (await subscriptionsApi.previewSubscription({ planId: sub.membershipPlanId, branchId: sub.branchId, userId: sub.userId })).data
      )
      if (!charge) throw new Error('The amount could not be worked out')
      const totalAmount = charge.total
      return paymentsApi.recordPayment({
        userId: sub.userId,
        paymentFor: 'MEMBERSHIP',
        referenceEntityId: sub.id,
        method: values.method,
        amount: totalAmount,
        notes: values.notes || undefined,
      }, recordKey.current)
    },
    onSuccess: () => {
      recordKey.current = newIdempotencyKey()
      invalidate()
      setRecordPaymentOpen(false)
      recordPaymentForm.reset()
      toast({ title: 'Payment recorded' })
    },
    onError: (err: any) => toast({ title: 'Error', description: err?.response?.data?.message ?? 'Failed', variant: 'destructive' }),
  })

  const freezeMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: FreezeForm }) =>
      subscriptionsApi.freezeSubscription(id, payload),
    onSuccess: (res) => {
      invalidate()
      setFreezeOpen(false)
      freezeForm.reset()
      toast(staffActionToast(res?.data, 'Subscription frozen'))
    },
    onError: (err: any) => toast({ title: 'Error', description: err?.response?.data?.message ?? 'Failed', variant: 'destructive' }),
  })

  const detail = detailData?.data
  const latestPayment: Payment | null = detail?.payments?.[0] ?? null
  const invoice: Invoice | null = detail?.invoice ?? null
  // A9 N2: only a payment approval takes a start date, and only for the member's own request.
  const maySetStart = !!detail && latestPayment?.status === 'PENDING' && startsOnApproval(detail.subscription) &&
    holdsAtBranch(organization, detail.subscription.branchId, SET_START_DATE_PERMISSION)
  const timeZone = useBranchTimezone(detail?.subscription.branchId, maySetStart)
  const startDate = maySetStart && startChoice && startChoice.id === detail?.subscription.id ? startChoice.date : ''
  const startInvalid = !!startDateError(startDate, new Date(), timeZone)

  const paymentBadge = (p: Payment | null | undefined) => {
    if (!p) return <Badge variant="outline" className="text-xs">No Payment</Badge>
    const variant = p.status === 'COMPLETED' ? 'success' : p.status === 'FAILED' ? 'destructive' : 'warning'
    return <Badge variant={variant as any} className="text-xs">{p.status}</Badge>
  }

  const allSubscriptions = data?.data?.subscriptions ?? []
  const pagination = data?.pagination
  const totalPages = pagination?.totalPages ?? 1

  const columns: Column<MemberSubscription>[] = [
    {
      key: 'member',
      header: 'Member',
      cell: (row) => {
        const u = (row as any).user
        return (
          <div className="flex items-center gap-2">
            <Avatar className="h-8 w-8">
              <AvatarImage src={u?.profileImageUrl} />
              <AvatarFallback className="text-xs bg-primary/10 text-primary">{getInitials(u?.fullName ?? 'U')}</AvatarFallback>
            </Avatar>
            <div>
              <p className="text-sm font-medium leading-none">{u?.fullName ?? '—'}</p>
              <p className="text-xs text-muted-foreground">{u?.email ?? row.userId.slice(0, 8) + '…'}</p>
            </div>
          </div>
        )
      },
    },
    {
      key: 'plan',
      header: 'Plan',
      cell: (row) => <span className="text-sm font-medium">{(row as any).plan?.name ?? '—'}</span>,
    },
    {
      key: 'branch',
      header: 'Branch',
      cell: (row) => <span className="text-sm">{row.branch?.branchName ?? '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'payment',
      header: 'Payment',
      cell: (row) => paymentBadge((row as any).latestPayment),
    },
    {
      key: 'dates',
      header: 'Period',
      // BUG-31: a member's request starts on the day it is approved; its row dates are only an estimate.
      cell: (row) => {
        const change = pendingPlanChange(row)
        return (
          <div className="text-xs text-muted-foreground">
            <span className="whitespace-nowrap">
              {startsOnApproval(row) ? 'Starts when approved' : `${formatDate(row.startDate)} → ${formatDate(row.endDate)}`}
            </span>
            {change && (
              <p className="whitespace-nowrap">
                {change.planName ? `Changes to ${change.planName} on ${formatDate(change.date)}` : `Plan changes on ${formatDate(change.date)}`}
              </p>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <>
      <Header title="Subscriptions" description="Manage all member subscriptions" />
      <div className="p-6 animate-fade-in">
        <PageHeader
          title="Subscriptions"
          description={`${pagination?.total ?? 0} total subscriptions`}
          action={<Button variant="outline" size="sm" onClick={() => setPolicyOpen(true)}>Refund policy</Button>}
        />

        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1) }}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="PENDING">Pending Payment</SelectItem>
              <SelectItem value="ACTIVE">Active</SelectItem>
              <SelectItem value="FROZEN">Frozen</SelectItem>
              <SelectItem value="EXPIRED">Expired</SelectItem>
              <SelectItem value="CANCELLED">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          columns={columns}
          data={allSubscriptions}
          loading={isLoading}
          error={listError}
          errorWhat="the subscription list"
          onRetry={() => refetch()}
          emptyTitle="No subscriptions found"
          emptyDescription="No subscriptions match the selected filters"
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
          onRowClick={(sub) => { setSelectedSub(sub); setDetailOpen(true) }}
        />
      </div>

      {/* Subscription Detail Dialog */}
      <Dialog open={detailOpen} onOpenChange={(open) => { setDetailOpen(open); if (!open) { setWaiveForPayment(null); setStartChoice(null) } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Subscription Detail</DialogTitle>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : detail ? (
            <div className="space-y-5">
              {/* Member + Subscription info */}
              <div className="flex items-start gap-4">
                <Avatar className="h-12 w-12">
                  <AvatarImage src={(detail.subscription as any).user?.profileImageUrl} />
                  <AvatarFallback className="bg-primary/10 text-primary font-semibold">
                    {getInitials((detail.subscription as any).user?.fullName ?? 'U')}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold">{(detail.subscription as any).user?.fullName ?? '—'}</p>
                  <p className="text-sm text-muted-foreground">{(detail.subscription as any).user?.email}</p>
                  <p className="text-xs text-muted-foreground">{(detail.subscription as any).user?.phone}</p>
                </div>
                <StatusBadge status={detail.subscription.status} />
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-muted-foreground text-xs">Plan</p>
                  <p className="font-medium">{(detail.subscription as any).plan?.name ?? '—'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground text-xs">Branch</p>
                  <p className="font-medium">{detail.subscription.branch?.branchName ?? '—'}</p>
                </div>
                {startsOnApproval(detail.subscription) ? (
                  <div>
                    <p className="text-muted-foreground text-xs">Dates</p>
                    <p className="font-medium">Starts when approved</p>
                  </div>
                ) : (
                  <>
                    <div>
                      <p className="text-muted-foreground text-xs">Start Date</p>
                      <p className="font-medium">{formatDate(detail.subscription.startDate)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground text-xs">End Date</p>
                      <p className="font-medium">{formatDate(detail.subscription.endDate)}</p>
                    </div>
                  </>
                )}
                {(() => {
                  // The list row carries the pending plan's name; the detail has the date.
                  const change = pendingPlanChange({ ...selectedSub, ...detail.subscription })
                  return change ? (
                    <div>
                      <p className="text-muted-foreground text-xs">Scheduled change</p>
                      <p className="font-medium">
                        {change.planName ? `${change.planName} from ${formatDate(change.date)}` : `From ${formatDate(change.date)}`}
                      </p>
                    </div>
                  ) : null
                })()}
                <div>
                  <p className="text-muted-foreground text-xs">Channel</p>
                  <p className="font-medium capitalize">{detail.subscription.sourceChannel?.toLowerCase() ?? '—'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground text-xs">QR Code</p>
                  <p className="font-mono text-xs truncate">{detail.subscription.qrCode ?? '—'}</p>
                </div>
              </div>

              <Separator />

              {/* Invoice */}
              {invoice && (
                <Card>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold">Invoice {invoice.invoiceNo}</p>
                      <StatusBadge status={invoice.status} />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <p className="text-muted-foreground">Subtotal</p>
                        <p className="font-medium">{formatCurrency(invoice.subtotal)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Total</p>
                        <p className="font-semibold">{formatCurrency(invoice.totalAmount)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Due</p>
                        <p className="font-medium">{invoice.dueDate ? formatDate(invoice.dueDate) : '—'}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Payment */}
              {latestPayment && (
                <Card>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold">Payment</p>
                      <StatusBadge status={latestPayment.status} />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <p className="text-muted-foreground">Method</p>
                        <Badge variant="outline" className="text-xs mt-0.5">{latestPayment.method}</Badge>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Amount</p>
                        <p className="font-semibold">{formatCurrency(latestPayment.amount)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Date</p>
                        <p className="font-medium">{formatDate(latestPayment.createdAt)}</p>
                      </div>
                    </div>
                    {(latestPayment.proofUrl || latestPayment.proofMissing) && (
                      <PaymentProofView
                        proofUrl={latestPayment.proofUrl}
                        proofMissing={latestPayment.proofMissing}
                        label="View payment proof"
                      />
                    )}
                    {latestPayment.rejectedReason && (
                      <p className="text-xs text-destructive">Rejected: {latestPayment.rejectedReason}</p>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* NEW-407: what this approval is for */}
              {latestPayment?.status === 'PENDING' && (
                <ChargeBreakdown
                  planId={detail.subscription.membershipPlanId}
                  branchId={detail.subscription.branchId}
                  userId={detail.subscription.userId}
                  currency={latestPayment.currency}
                  recordedAmount={latestPayment.amount}
                  mayWaive={holdsAtBranch(organization, detail.subscription.branchId, WAIVE_JOINING_FEE_PERMISSION)}
                  waive={waiveForPayment === latestPayment.id}
                  onWaiveChange={(on) => setWaiveForPayment(on ? latestPayment.id : null)}
                />
              )}

              {maySetStart && (
                <StartDateField timeZone={timeZone} value={startDate} onChange={(date) => setStartChoice({ id: detail.subscription.id, date })} />
              )}

              {/* Actions */}
              <div className="flex flex-wrap gap-2 pt-1">
                {/* Pending payment: verify or reject */}
                {latestPayment?.status === 'PENDING' && (
                  <>
                    <Button
                      size="sm"
                      disabled={startInvalid}
                      onClick={() => verifyMutation.mutate({ id: latestPayment.id, action: 'verify', startDate: startDate || undefined })}
                      loading={verifyMutation.isPending && (verifyMutation.variables as any)?.action === 'verify'}
                    >
                      <CheckCircle className="h-4 w-4 mr-1" />
                      Verify Payment
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => verifyMutation.mutate({ id: latestPayment.id, action: 'reject' })}
                      loading={verifyMutation.isPending && (verifyMutation.variables as any)?.action === 'reject'}
                    >
                      <XCircle className="h-4 w-4 mr-1" />
                      Reject Payment
                    </Button>
                  </>
                )}

                {/* Record cash payment (for PENDING subscriptions without a verified payment) */}
                {detail.subscription.status === 'PENDING' && (
                  <Button size="sm" variant="outline" onClick={() => setRecordPaymentOpen(true)}>
                    <DollarSign className="h-4 w-4 mr-1" />
                    Record Cash Payment
                  </Button>
                )}

                {/* Manual activate (bypass payment) */}
                {detail.subscription.status === 'PENDING' &&
                  holdsAtBranch(organization, detail.subscription.branchId, ACTIVATE_WITHOUT_PAYMENT_PERMISSION) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => activateMutation.mutate(detail.subscription.id)}
                    loading={activateMutation.isPending}
                  >
                    <Zap className="h-4 w-4 mr-1" />
                    Activate (No Payment)
                  </Button>
                )}

                {/* Freeze */}
                {detail.subscription.status === 'ACTIVE' && (
                  <Button size="sm" variant="outline" onClick={() => setFreezeOpen(true)}>
                    Freeze
                  </Button>
                )}

                {/* Cancel */}
                {['PENDING', 'ACTIVE', 'FROZEN'].includes(detail.subscription.status) && (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setCancelOpen(true)}
                  >
                    <Ban className="h-4 w-4 mr-1" />
                    Cancel
                  </Button>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Record Payment Dialog */}
      <Dialog open={recordPaymentOpen} onOpenChange={setRecordPaymentOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Record Cash Payment</DialogTitle>
          </DialogHeader>
          <Form {...recordPaymentForm}>
            <form onSubmit={recordPaymentForm.handleSubmit((v) => recordPaymentMutation.mutate(v))} className="space-y-4">
              {recordPaymentOpen && detail && (
                <ChargeBreakdown
                  planId={detail.subscription.membershipPlanId}
                  branchId={detail.subscription.branchId}
                  userId={detail.subscription.userId}
                  currency={(detail.subscription as any).plan?.currency}
                />
              )}
              <FormField
                control={recordPaymentForm.control}
                name="method"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment Method</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="CASH">Cash</SelectItem>
                        <SelectItem value="BANK_TRANSFER">Bank Transfer</SelectItem>
                        <SelectItem value="CARD">Card</SelectItem>
                        <SelectItem value="WALLET">Wallet</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={recordPaymentForm.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Notes <span className="text-muted-foreground text-xs">(optional)</span></FormLabel>
                    <FormControl>
                      <Input placeholder="Transaction reference, etc." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setRecordPaymentOpen(false)}>Cancel</Button>
                <Button type="submit" loading={recordPaymentMutation.isPending}>Record Payment</Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <CancelSubscriptionDialog
        subscriptionId={detail?.subscription.id ?? null}
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        onDone={() => invalidate()}
      />
      <RefundPolicyDialog open={policyOpen} onOpenChange={setPolicyOpen} />

      {/* Freeze Dialog */}
      <Dialog open={freezeOpen} onOpenChange={setFreezeOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Freeze Subscription</DialogTitle>
          </DialogHeader>
          <Form {...freezeForm}>
            <form
              onSubmit={freezeForm.handleSubmit((v) =>
                freezeMutation.mutate({ id: detail?.subscription.id ?? '', payload: v })
              )}
              className="space-y-4"
            >
              <div className="grid grid-cols-2 gap-3">
                <FormField
                  control={freezeForm.control}
                  name="freezeFrom"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>From</FormLabel>
                      <FormControl><Input type="date" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={freezeForm.control}
                  name="freezeTo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>To</FormLabel>
                      <FormControl><Input type="date" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setFreezeOpen(false)}>Cancel</Button>
                <Button type="submit" loading={freezeMutation.isPending}>Freeze</Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </>
  )
}
