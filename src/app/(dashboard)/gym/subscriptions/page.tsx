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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { isOpenPayment, paymentActions, paymentState } from '@/lib/payments/status'
import { CollectionMode, RecordCollectionDialog } from '@/components/features/payments/record-collection-dialog'
import { ActivateWithoutPaymentDialog } from '@/components/features/payments/activate-without-payment-dialog'
import { AUDIENCE_LABEL } from '@/lib/pricing/options'
import { knownPricingError } from '@/lib/pricing/errors'
import { LifecycleQuoteDialog, type LifecycleKind } from '@/components/features/pricing/lifecycle-quote-dialog'
import { lifecycleAllowed } from '@/lib/subscriptions/lifecycle'
import { ACTION_LABELS, actionErrorMessage, isAllowed, readAllowedActions, reasonError, waiveBlockedOnline } from '@/lib/subscriptions/allowed-actions'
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
import { quotedFrom, readCharge, WAIVE_JOINING_FEE_PERMISSION } from '@/lib/payments/charge'
import { StartDateField, useBranchTimezone } from '@/components/features/payments/start-date-field'
import { SET_START_DATE_PERMISSION, startDateError } from '@/lib/subscriptions/start-date'
import { useToast } from '@/hooks/use-toast'
import { pendingPlanChange, startsOnApproval } from '@/lib/subscriptions/dates'
import { PaymentProofView } from '@/components/features/payment-proof-view'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { CancelSubscriptionDialog } from '@/components/features/refunds/cancel-subscription-dialog'
import { RefundPolicyDialog } from '@/components/features/refunds/refund-policy-dialog'
import { GymGenderSelect } from '@/components/features/members/gym-gender'
import {
  GENDER_FIELD_LABEL,
  genderAccessFrom,
  genderErrorMessage,
  genderForCreate,
  genderLabel,
  hasGenderField,
  genderScopeFrom,
  toChoice,
  type GymGenderChoice,
} from '@/lib/members/gym-gender'
import { MemberEmailLine } from '@/components/features/members/no-contact'
import { FreezeRequestsPanel, EndEarlyDialog, FREEZE_QUEUE_KEY } from '@/components/features/subscriptions/freeze-requests-panel'
import { StaffFreezeDialog } from '@/components/features/subscriptions/staff-freeze-dialog'
import { FREEZE_STATUS_LABEL, endableFreezes, freezeErrorMessage, readFreezeAllowance, readFreezeHistory, rowMayReviewFreezes } from '@/lib/subscriptions/freeze'

const recordPaymentSchema = z.object({
  method: z.enum(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET']),
  notes: z.string().optional(),
})
type RecordPaymentForm = z.infer<typeof recordPaymentSchema>

export default function SubscriptionsPage() {
  const { toast } = useToast()
  const queryClient = useQueryClient()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  // NEW-432: what was bought. Sent only when chosen, so an older server sees no new parameter.
  const [audienceFilter, setAudienceFilter] = useState<string>('all')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  // NEW-420: members' own first-time requests are their own list; the server splits them.
  const [view, setView] = useState<'regular' | 'new_member_requests' | 'freeze_requests'>('regular')
  const freezeView = view === 'freeze_requests'
  const requestsView = view === 'new_member_requests'
  // NEW-429: ending a freeze early from the detail.
  const [endingFreeze, setEndingFreeze] = useState<{ id: string; subscriptionId: string } | null>(null)
  // The payment the collection dialog was opened for. Held while it is open, so a refusal stays on
  // screen even after the reloaded detail no longer offers a collection.
  const [collectPayment, setCollectPayment] = useState<Payment | null>(null)
  // NEW-425: which button opened the collection dialog.
  const [collectMode, setCollectMode] = useState<CollectionMode | undefined>(undefined)
  const [activateOpen, setActivateOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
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
  const subscriptionBranches = (organization?.branches ?? []).filter((b) => holdsAtBranch(organization, b.id, 'subscriptions.view'))
  const scopedSubscriptionBranchId = !organization?.isOwner && subscriptionBranches.length === 1 ? subscriptionBranches[0].id : undefined
  // NEW-407: the payment the joining fee is waived on; another payment starts with it off.
  const [waiveForPayment, setWaiveForPayment] = useState<string | null>(null)
  // The reason for that waiver (10 to 500 characters); the server refuses a waiver without it.
  const [waiveReason, setWaiveReason] = useState('')
  // NEW-408: the chosen start date belongs to the subscription it was typed on.
  const [startChoice, setStartChoice] = useState<{ id: string; date: string } | null>(null)
  // NEW-426: the gender the reviewer chose, for the request it was chosen on.
  const [genderChoice, setGenderChoice] = useState<{ id: string; value: GymGenderChoice } | null>(null)

  const { data, isLoading, error: listError, refetch } = useQuery({
    queryKey: ['staff-subscriptions', requestsView ? 'new_member_requests' : 'regular', statusFilter, audienceFilter, typeFilter, page, scopedSubscriptionBranchId ?? 'all'],
    queryFn: () => subscriptionsApi.getStaffSubscriptions({
      view: requestsView ? 'new_member_requests' : 'regular',
      // The requests tab always shows every status.
      status: !requestsView && statusFilter !== 'all' ? statusFilter : undefined,
      ...(scopedSubscriptionBranchId ? { branchId: scopedSubscriptionBranchId } : {}),
      ...(!requestsView && audienceFilter !== 'all' ? { audience: audienceFilter as 'EVERYONE' | 'WOMEN' | 'MEN' } : {}),
      ...(!requestsView && typeFilter !== 'all' ? { membershipType: typeFilter as 'INDIVIDUAL' | 'FAMILY' } : {}),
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

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['staff-subscriptions'] })
    queryClient.invalidateQueries({ queryKey: ['subscription-detail', selectedSub?.id] })
    queryClient.invalidateQueries({ queryKey: ['gym-members'] })
    queryClient.invalidateQueries({ queryKey: ['ledger'] })
  }

  const activateMutation = useMutation({
    // The call is unchanged when no gender was chosen.
    mutationFn: (id: string) => (approvalExtras.gymGender ? subscriptionsApi.activateSubscription(id, approvalExtras) : subscriptionsApi.activateSubscription(id)),
    onSuccess: () => { invalidate(); toast({ title: 'Subscription activated' }) },
    onError: (err) => toast({ title: 'Error', description: (approvalExtras.gymGender ? genderErrorMessage(err) : null) ?? activateErrorMessage(err), variant: 'destructive' }),
  })

  const verifyMutation = useMutation({
    mutationFn: ({ id, action, startDate, rejectedReason }: { id: string; action: 'verify' | 'reject'; startDate?: string; rejectedReason?: string }) =>
      paymentsApi.verifyOrRejectPayment(id, {
        action,
        ...(rejectedReason ? { rejectedReason } : {}),
        ...(startDate ? { startDate } : {}),
        ...(action === 'verify' && waiveForPayment === id ? { waiveJoiningFee: true, reason: waiveReason.trim() } : {}),
        ...(action === 'verify' ? approvalExtras : {}),
      }),
    onSuccess: (_, vars) => {
      invalidate()
      setRejectOpen(false)
      setRejectReason('')
      toast({ title: vars.action === 'verify' ? 'Payment verified — subscription activated' : 'Payment rejected' })
    },
    onError: (err: any, vars) => toast({
      title: 'Error',
      description: (vars.action === 'verify' && approvalExtras.gymGender ? genderErrorMessage(err) : null) ?? actionErrorMessage(err) ?? err?.response?.data?.message ?? 'Failed',
      variant: 'destructive',
    }),
  })

  // POST /payments needs an Idempotency-Key. Same key for a retry of this request; a new one once it succeeded.
  const recordKey = useRef(newIdempotencyKey())
  const recordPaymentMutation = useMutation({
    mutationFn: async (values: RecordPaymentForm) => {
      const sub = detailData?.data?.subscription ?? selectedSub!
      // NEW-407: the amount is the server's (a returning member pays no joining fee), not a sum made here.
      // NEW-432: an option-priced pending payment is recorded at its frozen quoted total.
      const frozen = quotedFrom(sub, detailData?.data?.payments?.[0])
      const charge = frozen ? null : readCharge(
        (await subscriptionsApi.previewSubscription({ planId: sub.membershipPlanId, branchId: sub.branchId, userId: sub.userId })).data
      )
      if (!frozen && !charge) throw new Error('The amount could not be worked out')
      const totalAmount = frozen ? Number(frozen.total) : charge!.total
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
    onError: (err: any) => toast({ title: 'Error', description: knownPricingError(err) ?? err?.response?.data?.message ?? 'Failed', variant: 'destructive' }),
  })

  const detail = detailData?.data
  const latestPayment: Payment | null = detail?.payments?.[0] ?? null
  const invoice: Invoice | null = detail?.invoice ?? null
  // A9 N2: only a payment approval takes a start date, and only for the member's own request.
  const openPayment = latestPayment && isOpenPayment(latestPayment.status) ? latestPayment : null
  // NEW-423: the server's flags say what is still possible; permissions say who may do it.
  const actions = paymentActions(latestPayment)
  const holds = (key: string) => !!detail && holdsAtBranch(organization, detail.subscription.branchId, key)
  // NEW-425: a server that sends allowedActions decides every button for this person; an older
  // server keeps the checks below.
  const allowed = readAllowedActions(detail)
  const mayRecordCollection = allowed
    ? !!openPayment && isAllowed(allowed, 'recordCollection')
    : actions.record && holds('payments.record')
  const mayCollectAndVerify = !!allowed && !!openPayment && isAllowed(allowed, 'collectAndVerify')
  const mayVerify = allowed ? isAllowed(allowed, 'verify') : actions.verify && holds('payments.verify')
  // NEW-423 hotfix: rejecting asks for payments.verify, as verifying does.
  const mayReject = allowed ? isAllowed(allowed, 'reject') : actions.reject && holds('payments.verify')
  const mayActivate = allowed
    ? isAllowed(allowed, 'activateWithoutPayment')
    : detail?.subscription.status === 'PENDING' && holds(ACTIVATE_WITHOUT_PAYMENT_PERMISSION)
  const [quoteKind, setQuoteKind] = useState<LifecycleKind | null>(null)
  // The staff detail sends no renew / changePlan / upgrade key: without it, permission and status decide (see lifecycle.ts).
  const lifecycleKinds = detail ? (['renew', 'changePlan', 'upgrade'] as const).filter((k) => lifecycleAllowed(k, allowed, detail.subscription, holds)) : []
  const mayCancel = allowed
    ? isAllowed(allowed, 'cancel')
    : !!detail && ['PENDING', 'ACTIVE', 'FROZEN'].includes(detail.subscription.status)
  // NEW-429: freezing, reviewing and ending a freeze share one permission, which the server reports as
  // `freezeReview`. An older server sends none, and the button stays as it was.
  const freezeHistory = readFreezeHistory(detail)
  const mayFreeze = allowed?.freezeReview ? isAllowed(allowed, 'freezeReview') : true
  const mayEndFreeze = isAllowed(allowed, 'freezeReview')
  const endableIds = new Set(endableFreezes(freezeHistory).map((f) => f.id))
  const freezeTimeZone = useBranchTimezone(detail?.subscription.branchId, freezeOpen)
  const freezeAllowance = readFreezeAllowance(detail)
  const mayWaiveOnVerify = allowed ? isAllowed(allowed, 'waiveJoiningFee') : holds(WAIVE_JOINING_FEE_PERMISSION)
  // With allowedActions the start date is chosen in the collect and activate dialogs, not here.
  const maySetStart = !allowed && !!detail && mayVerify && startsOnApproval(detail.subscription) &&
    holdsAtBranch(organization, detail.subscription.branchId, SET_START_DATE_PERMISSION)
  // NEW-426: the reviewer may set the gym's record of the member's gender while approving a new
  // member request; it travels with whichever call approves it. Only the server's flags for this
  // request (`allowedActions.canViewGender` / `canEditGender`) decide; an older server sends none,
  // and then nothing new is shown or sent.
  const genderAccess = genderAccessFrom(detail)
  const genderScope = genderScopeFrom(detail)
  const isNewMemberRequest = !!detail && (detail.subscription.newMemberRequest === true || (requestsView && detail.subscription.newMemberRequest == null))
  const maySetGender = isNewMemberRequest && genderAccess.manage &&
    detail?.subscription.status === 'PENDING' && (mayVerify || mayCollectAndVerify || mayActivate)
  const genderValue: GymGenderChoice = detail && genderChoice?.id === detail.subscription.id
    ? genderChoice.value
    : toChoice(detail?.subscription.gymGender)
  const approvalExtras = genderForCreate(genderValue, maySetGender)
  const openCollect = (mode?: CollectionMode) => { setCollectMode(mode); setCollectPayment(openPayment) }
  const timeZone = useBranchTimezone(detail?.subscription.branchId, maySetStart)
  const startDate = maySetStart && startChoice && startChoice.id === detail?.subscription.id ? startChoice.date : ''
  const startInvalid = !!startDateError(startDate, new Date(), timeZone)

  const paymentBadge = (p: Payment | null | undefined) => {
    if (!p) return <Badge variant="outline" className="text-xs">No Payment</Badge>
    const state = paymentState(p)
    return <Badge variant={state.tone} className="text-xs">{state.label}</Badge>
  }

  const allSubscriptions = data?.data?.subscriptions ?? []
  // NEW-429: each row of the list carries `allowedActions.freezeReview` for its branch. Once a row has
  // allowed it, the tab stays for this visit, so it does not vanish on another page or filter.
  const [freezeTabSeen, setFreezeTabSeen] = useState(false)
  if (!freezeTabSeen && allSubscriptions.some(rowMayReviewFreezes)) setFreezeTabSeen(true)
  const showFreezeTab = freezeTabSeen
  const freezeCount = useQuery({
    queryKey: [FREEZE_QUEUE_KEY, 'count', scopedSubscriptionBranchId ?? 'all'],
    queryFn: () => subscriptionsApi.getFreezeRequests({ status: 'PENDING', ...(scopedSubscriptionBranchId ? { branchId: scopedSubscriptionBranchId } : {}) }),
    enabled: showFreezeTab,
    retry: false,
  })
  const pendingFreezes = freezeCount.data?.data?.requests?.length ?? 0
  const pagination = data?.pagination
  const totalPages = pagination?.totalPages ?? 1
  const pendingRequests = data?.meta?.pendingNewMemberRequests ?? 0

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
              <MemberEmailLine person={u} />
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
          description={`${pagination?.total ?? 0} ${requestsView ? 'new member requests' : 'total subscriptions'}`}
          action={<Button variant="outline" size="sm" onClick={() => setPolicyOpen(true)}>Refund policy</Button>}
        />

        <Tabs value={view} onValueChange={(v) => { setView(v as typeof view); setPage(1) }} className="mb-4">
          <TabsList>
            <TabsTrigger value="regular">Subscriptions</TabsTrigger>
            <TabsTrigger value="new_member_requests">
              New Member Requests
              {pendingRequests > 0 && (
                <Badge className="ml-2 text-xs" data-testid="pending-requests-badge">{pendingRequests}</Badge>
              )}
            </TabsTrigger>
            {showFreezeTab && (
              <TabsTrigger value="freeze_requests" data-testid="freeze-requests-tab">
                Freeze requests
                {pendingFreezes > 0 && <Badge className="ml-2 text-xs" data-testid="pending-freezes-badge">{pendingFreezes}</Badge>}
              </TabsTrigger>
            )}
          </TabsList>
        </Tabs>

        {freezeView && showFreezeTab && (
          <FreezeRequestsPanel
            branches={subscriptionBranches.map((b) => ({ id: b.id, name: b.name }))}
            pinnedBranchId={scopedSubscriptionBranchId}
          />
        )}

        {!requestsView && !freezeView && (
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
          <Select value={audienceFilter} onValueChange={(v) => { setAudienceFilter(v); setPage(1) }}>
            <SelectTrigger className="w-44" aria-label="Filter by audience"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All audiences</SelectItem>
              {['EVERYONE', 'WOMEN', 'MEN'].map((a) => <SelectItem key={a} value={a}>{AUDIENCE_LABEL[a as 'EVERYONE' | 'WOMEN' | 'MEN']}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v); setPage(1) }}>
            <SelectTrigger className="w-44" aria-label="Filter by membership type"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="INDIVIDUAL">Individual</SelectItem>
              <SelectItem value="FAMILY">Family</SelectItem>
            </SelectContent>
          </Select>
        </div>
        )}

        {!freezeView && (
        <DataTable
          columns={columns}
          data={allSubscriptions}
          loading={isLoading}
          error={listError}
          errorWhat="the subscription list"
          onRetry={() => refetch()}
          emptyTitle={requestsView ? 'No new member requests' : 'No subscriptions found'}
          emptyDescription={requestsView ? 'Requests from people who are not members yet appear here' : 'No subscriptions match the selected filters'}
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
          onRowClick={(sub) => { setSelectedSub(sub); setDetailOpen(true) }}
        />
        )}
      </div>

      {/* Subscription Detail Dialog */}
      <Dialog open={detailOpen} onOpenChange={(open) => { setDetailOpen(open); if (!open) { setWaiveForPayment(null); setWaiveReason(''); setStartChoice(null) } }}>
        <DialogContent className="max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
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
                  <MemberEmailLine person={(detail.subscription as any).user} className="text-sm text-muted-foreground" />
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
                {genderAccess.view && hasGenderField(detail.subscription) && !maySetGender && (
                  <div>
                    <p className="text-muted-foreground text-xs">{GENDER_FIELD_LABEL} (gym record)</p>
                    <p className="font-medium" data-testid="subscription-gender">{genderLabel(detail.subscription.gymGender)}</p>
                  </div>
                )}
                <div>
                  <p className="text-muted-foreground text-xs">Channel</p>
                  <p className="font-medium capitalize">{detail.subscription.sourceChannel?.toLowerCase() ?? '—'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground text-xs">QR Code</p>
                  <p className="font-mono text-xs truncate">{detail.subscription.qrCode ?? '—'}</p>
                </div>
              </div>

              {/* NEW-429: the freezes of this membership, when the server sends them */}
              {freezeHistory.length > 0 && (
                <div data-testid="freeze-history" className="space-y-2">
                  <p className="text-sm font-semibold">Freezes</p>
                  {freezeHistory.map((f) => (
                    <div key={f.id} className="flex items-center justify-between gap-3 text-sm border rounded-md px-3 py-2">
                      <div className="min-w-0">
                        <p className="font-medium">{formatDate(f.startDate)} → {formatDate(f.endDate)} · {f.actualDays ?? f.approvedDays ?? f.requestedDays} day{(f.actualDays ?? f.approvedDays ?? f.requestedDays) === 1 ? '' : 's'}</p>
                        {f.reason && <p className="text-xs text-muted-foreground truncate">{f.reason}</p>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge variant="outline" className="text-xs">{FREEZE_STATUS_LABEL[f.status] ?? f.status}</Badge>
                        {endableIds.has(f.id) && mayEndFreeze && (
                          <Button size="sm" variant="outline" onClick={() => setEndingFreeze({ id: f.id, subscriptionId: detail.subscription.id })}>End early</Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <Separator />

              {/* Invoice */}
              {invoice && (
                <Card>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold">Invoice {invoice.invoiceNo}</p>
                      <StatusBadge status={invoice.status} />
                    </div>
                    {/* NEW-432: the invoice's own lines when the server sent them. */}
                    {invoice.lines && invoice.lines.length > 0 && (
                      <div data-testid="invoice-lines-detail">
                        <PriceLines lines={invoice.lines} taxLine={invoice.taxLine} currency={invoice.currency} testIdPrefix="invoice-line" />
                      </div>
                    )}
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
                      <Badge variant={paymentState(latestPayment).tone}>{paymentState(latestPayment).label}</Badge>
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
                        <p className="font-medium">{latestPayment.createdAt ? formatDate(latestPayment.createdAt) : '—'}</p>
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
              {openPayment && (allowed ? mayVerify : actions.verify) && (
                <ChargeBreakdown
                  planId={detail.subscription.membershipPlanId}
                  branchId={detail.subscription.branchId}
                  userId={detail.subscription.userId}
                  currency={openPayment.currency}
                  recordedAmount={openPayment.amount}
                  quoted={quotedFrom(detail.subscription, openPayment)}
                  mayWaive={mayWaiveOnVerify}
                  waive={waiveForPayment === openPayment.id}
                  onWaiveChange={(on) => { setWaiveForPayment(on ? openPayment.id : null); if (!on) setWaiveReason('') }}
                  onlineNote={waiveBlockedOnline(allowed)}
                  reason={waiveReason}
                  onReasonChange={setWaiveReason}
                />
              )}

              {maySetGender && (
                <GymGenderSelect
                  id="request-gym-gender"
                  value={genderValue}
                  scope={genderScope}
                  onChange={(value) => setGenderChoice({ id: detail.subscription.id, value })}
                />
              )}

              {maySetStart && (
                <StartDateField timeZone={timeZone} value={startDate} onChange={(date) => setStartChoice({ id: detail.subscription.id, date })} />
              )}

              {/* NEW-432: quote, confirm and apply, shown only where the server allows them. */}
              {lifecycleKinds.length > 0 && (
                <div className="flex flex-wrap gap-2" data-testid="lifecycle-quotes">
                  {lifecycleKinds.includes('renew') && <Button size="sm" variant="outline" onClick={() => setQuoteKind('renew')}>Renew</Button>}
                  {lifecycleKinds.includes('changePlan') && <Button size="sm" variant="outline" onClick={() => setQuoteKind('changePlan')}>Change plan</Button>}
                  {lifecycleKinds.includes('upgrade') && <Button size="sm" variant="outline" onClick={() => setQuoteKind('upgrade')}>Upgrade</Button>}
                </div>
              )}
              {quoteKind && (
                <LifecycleQuoteDialog
                  open
                  onOpenChange={(o) => !o && setQuoteKind(null)}
                  kind={quoteKind}
                  subscriptionId={detail.subscription.id}
                  branchId={detail.subscription.branchId}
                  memberUserId={detail.subscription.userId}
                  currentPlanId={detail.subscription.membershipPlanId}
                  currency={latestPayment?.currency}
                />
              )}

              {/* Actions */}
              <div className="flex flex-wrap gap-2 pt-1">
                {mayRecordCollection && (
                  <Button size="sm" variant={mayCollectAndVerify ? 'outline' : 'default'} onClick={() => openCollect(allowed ? 'record' : undefined)}>
                    <DollarSign className="h-4 w-4 mr-1" />
                    {ACTION_LABELS.recordCollection}
                  </Button>
                )}
                {mayCollectAndVerify && (
                  <Button size="sm" onClick={() => openCollect('collectAndVerify')}>
                    <CheckCircle className="h-4 w-4 mr-1" />
                    {ACTION_LABELS.collectAndVerify}
                  </Button>
                )}

                {/* Open payment (not collected, or collected and awaiting verification): verify or reject */}
                {openPayment && mayVerify && (
                    <Button
                      size="sm"
                      disabled={startInvalid || (waiveForPayment === openPayment.id && !!reasonError(waiveReason))}
                      onClick={() => verifyMutation.mutate({ id: openPayment.id, action: 'verify', startDate: startDate || undefined })}
                      loading={verifyMutation.isPending && (verifyMutation.variables as any)?.action === 'verify'}
                    >
                      <CheckCircle className="h-4 w-4 mr-1" />
                      Verify Payment
                    </Button>
                )}
                {openPayment && mayReject && (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => { setRejectReason(''); setRejectOpen(true) }}
                    >
                      <XCircle className="h-4 w-4 mr-1" />
                      Reject Payment
                    </Button>
                )}

                {/* Record cash payment: only when no payment is open, or the money would be entered twice. */}
                {detail.subscription.status === 'PENDING' && !openPayment && (
                  <Button size="sm" variant="outline" onClick={() => setRecordPaymentOpen(true)}>
                    <DollarSign className="h-4 w-4 mr-1" />
                    Record Cash Payment
                  </Button>
                )}

                {/* Manual activate (bypass payment) */}
                {mayActivate && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => (allowed ? setActivateOpen(true) : activateMutation.mutate(detail.subscription.id))}
                    loading={activateMutation.isPending}
                  >
                    <Zap className="h-4 w-4 mr-1" />
                    {allowed ? ACTION_LABELS.activateWithoutPayment : 'Activate (No Payment)'}
                  </Button>
                )}

                {/* Freeze */}
                {detail.subscription.status === 'ACTIVE' && mayFreeze && (
                  <Button size="sm" variant="outline" onClick={() => setFreezeOpen(true)}>
                    Freeze
                  </Button>
                )}

                {/* Cancel */}
                {mayCancel && (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setCancelOpen(true)}
                  >
                    <Ban className="h-4 w-4 mr-1" />
                    {allowed ? ACTION_LABELS.cancel : 'Cancel'}
                  </Button>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <RecordCollectionDialog
        payment={collectPayment}
        branchId={detail?.subscription.branchId}
        memberName={(detail?.subscription as any)?.user?.fullName}
        mode={collectMode}
        approvalExtras={approvalExtras}
        onClose={() => setCollectPayment(null)}
      />

      <ActivateWithoutPaymentDialog
        subscriptionId={activateOpen && allowed && mayActivate ? detail?.subscription.id ?? null : null}
        actions={allowed}
        memberName={(detail?.subscription as any)?.user?.fullName}
        approvalExtras={approvalExtras}
        onClose={() => setActivateOpen(false)}
      />

      {/* NEW-420: a rejection needs a reason */}
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reject payment</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="sub-reject-reason">Reason *</Label>
            <Textarea id="sub-reject-reason" rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRejectOpen(false)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={!rejectReason.trim()}
              loading={verifyMutation.isPending}
              onClick={() => openPayment && verifyMutation.mutate({ id: openPayment.id, action: 'reject', rejectedReason: rejectReason.trim() })}
            >
              Reject payment
            </Button>
          </DialogFooter>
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
                  quoted={quotedFrom(detail.subscription, detail.payments?.[0])}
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

      {/* NEW-429: staff freeze with {startDate, days, reason?}; the reason is optional */}
      <StaffFreezeDialog
        open={freezeOpen}
        onOpenChange={setFreezeOpen}
        subscriptionId={detail?.subscription.id ?? ''}
        allowance={freezeAllowance}
        timeZone={freezeTimeZone}
        onDone={() => { invalidate(); queryClient.invalidateQueries({ queryKey: [FREEZE_QUEUE_KEY] }) }}
      />
      <EndEarlyDialog
        target={endingFreeze}
        onClose={() => setEndingFreeze(null)}
        onDone={() => { setEndingFreeze(null); invalidate(); queryClient.invalidateQueries({ queryKey: [FREEZE_QUEUE_KEY] }); toast({ title: 'Freeze ended' }) }}
        onError={(err) => {
          if (['freeze_not_active', 'freeze_request_decided'].includes(String((err as any)?.response?.data?.code))) { invalidate(); setEndingFreeze(null) }
          toast({ title: 'Could not end the freeze', description: freezeErrorMessage(err), variant: 'destructive' })
        }}
      />
    </>
  )
}
