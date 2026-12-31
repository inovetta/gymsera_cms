'use client'

import { useRef, useState } from 'react'
import { useQueries, useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, Mail, Phone, Calendar, Shield, CheckCircle, XCircle, Zap, DollarSign } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { StatusBadge } from '@/components/features/status-badge'
import { DataTable, Column } from '@/components/features/data-table'
import { ConfirmDialog } from '@/components/features/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { usersApi } from '@/lib/api/users'
import { paymentActions, paymentState } from '@/lib/payments/status'
import { subscriptionsApi, staffActionToast } from '@/lib/api/subscriptions'
import { paymentsApi } from '@/lib/api/payments'
import { newIdempotencyKey } from '@/lib/api/idempotency'
import { attendanceApi } from '@/lib/api/attendance'
import { MemberSubscription, AttendanceLog, Payment } from '@/types'
import { formatDate, formatCurrency, getInitials } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'
import { PaymentProofView } from '@/components/features/payment-proof-view'
import { MemberDevicesPanel } from '@/components/features/devices/member-devices-panel'
import { MemberPhotoButton, MEMBER_PHOTO_PERMISSION } from '@/components/features/members/member-photo-button'
import { holdsAtBranch, holdsPermission } from '@/lib/access/menu'
import { useGymAccess } from '@/hooks/use-gym-access'
import { activateErrorMessage, ACTIVATE_WITHOUT_PAYMENT_PERMISSION } from '@/lib/subscriptions/activate'
import { ChargeBreakdown } from '@/components/features/payments/charge-breakdown'
import { VerifyPaymentDialog, hasMembershipBreakdown } from '@/components/features/payments/verify-payment-dialog'
import { quotedFrom, readCharge } from '@/lib/payments/charge'
import { knownPricingError } from '@/lib/pricing/errors'
import { EditGymGenderDialog } from '@/components/features/members/gym-gender'
import { organizationsApi } from '@/lib/api/organizations'
import { MemberServicesTab, PaymentForCell, SellServiceButton } from '@/components/features/services/member-services'
import { AddContactDialog, ClaimState, NoContactBadge } from '@/components/features/members/no-contact'
import { MemberSubscriptionActions } from '@/components/features/members/subscription-actions'
import { currentSubscriptionId, currentSubscriptions } from '@/lib/subscriptions/lifecycle'
import { NO_CONTACT_PROFILE_NOTE } from '@/lib/members/no-contact'
import { httpStatus } from '@/lib/api/request-errors'
import {
  GENDER_FIELD_LABEL,
  GENDER_RECORD_NOTE,
  LINKED_ACCOUNT_NOTE,
  isAccountManaged,
  branchGenderRecord,
  genderLabel,
  liveBranches,
  genderScopeFrom,
  type BranchGenderRecord,
} from '@/lib/members/gym-gender'

const recordPaymentSchema = z.object({
  method: z.enum(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET']),
  notes: z.string().optional(),
})
type RecordPaymentForm = z.infer<typeof recordPaymentSchema>

export default function MemberDetailPage() {
  const params = useParams()
  const router = useRouter()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const userId = params.id as string
  const { organization } = useGymAccess()
  const subscriptionBranches = (organization?.branches ?? []).filter((b) => holdsAtBranch(organization, b.id, 'subscriptions.view'))
  const scopedSubscriptionBranchId = !organization?.isOwner && subscriptionBranches.length === 1 ? subscriptionBranches[0].id : undefined
  const attendanceBranches = (organization?.branches ?? []).filter((b) => holdsAtBranch(organization, b.id, 'checkins.view'))
  const scopedAttendanceBranchId = !organization?.isOwner && attendanceBranches.length === 1 ? attendanceBranches[0].id : undefined
  // ZKTeco spec §10.4: the Devices tab for people who may see access devices.
  const mayViewDevices = holdsPermission(organization, 'devices.view', 'branch')
  const mayViewServices = holdsPermission(organization, 'services.view', 'branch')

  const [suspendDialog, setSuspendDialog] = useState(false)
  const [activateDialog, setActivateDialog] = useState(false)
  const [recordPaymentOpen, setRecordPaymentOpen] = useState(false)
  const [actionSub, setActionSub] = useState<MemberSubscription | null>(null)
  const [verifyTarget, setVerifyTarget] = useState<Payment | null>(null)
  // NEW-426: the branch record whose gender is being edited.
  const [genderEdit, setGenderEdit] = useState<BranchGenderRecord | null>(null)

  const recordPaymentForm = useForm<RecordPaymentForm>({
    resolver: zodResolver(recordPaymentSchema),
    defaultValues: { method: 'CASH', notes: '' },
  })

  const { data: userData, isLoading, error: userError, refetch: refetchUser } = useQuery({
    queryKey: ['user', userId],
    queryFn: () => usersApi.getUser(userId),
  })

  const { data: subscriptionsData, isLoading: subsLoading, error: subsLoadingError, refetch: refetch_subsLoading } = useQuery({
    queryKey: ['user-subscriptions', userId, scopedSubscriptionBranchId ?? 'all'],
    queryFn: () => subscriptionsApi.getStaffSubscriptions({ userId, limit: 20, ...(scopedSubscriptionBranchId ? { branchId: scopedSubscriptionBranchId } : {}) }),
  })

  const { data: attendanceData, isLoading: attendanceLoading, error: attendanceLoadingError, refetch: refetch_attendanceLoading } = useQuery({
    queryKey: ['user-attendance', userId, scopedAttendanceBranchId ?? 'all'],
    queryFn: () => attendanceApi.getAttendance({ userId, limit: 10, ...(scopedAttendanceBranchId ? { branchId: scopedAttendanceBranchId } : {}) }),
  })

  // NEW-423b: GET /payments needs a branch from everyone but the owner (400 otherwise), so a team
  // member asks once per branch where they may view payments, and the rows are merged.
  const paymentBranchIds = organization?.isOwner
    ? []
    : (organization?.branches ?? []).filter((b) => holdsAtBranch(organization, b.id, 'payments.view')).map((b) => b.id)
  const mayViewPayments = !!organization?.isOwner || paymentBranchIds.length > 0

  const { data: paymentsData, isLoading: paymentsLoading, error: paymentsLoadingError, refetch: refetch_paymentsLoading } = useQuery({
    queryKey: ['user-payments', userId, organization?.isOwner ? 'all' : paymentBranchIds.join(',')],
    queryFn: async () => {
      if (organization?.isOwner) return (await paymentsApi.getPayments({ userId, limit: 10 })).data?.payments ?? []
      const pages = await Promise.all(paymentBranchIds.map((branchId) => paymentsApi.getPayments({ userId, branchId, limit: 10 })))
      return pages
        .flatMap((page) => page.data?.payments ?? [])
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, 10)
    },
    enabled: !!organization && mayViewPayments,
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['user-subscriptions', userId] })
    queryClient.invalidateQueries({ queryKey: ['user-payments', userId] })
  }

  const statusMutation = useMutation({
    mutationFn: (status: string) => usersApi.updateUserStatus(userId, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user', userId] })
      setSuspendDialog(false)
      setActivateDialog(false)
      toast({ title: 'Member status updated' })
    },
    onError: () => toast({ title: 'Error', description: 'Failed to update status', variant: 'destructive' }),
  })

  const activateSubMutation = useMutation({
    mutationFn: (id: string) => subscriptionsApi.activateSubscription(id),
    onSuccess: () => { invalidate(); toast({ title: 'Subscription activated' }) },
    onError: (err) => toast({ title: 'Error', description: activateErrorMessage(err), variant: 'destructive' }),
  })

  const cancelSubMutation = useMutation({
    mutationFn: (id: string) => subscriptionsApi.cancelSubscription(id),
    onSuccess: (res) => { invalidate(); toast(staffActionToast(res?.data, 'Subscription cancelled')) },
    onError: (err: any) => toast({ title: 'Error', description: err?.response?.data?.message ?? 'Failed', variant: 'destructive' }),
  })

  const verifyPaymentMutation = useMutation({
    mutationFn: ({ id, ...payload }: { id: string; action: 'verify' | 'reject'; waiveJoiningFee?: boolean; startDate?: string }) =>
      paymentsApi.verifyOrRejectPayment(id, payload),
    onSuccess: (_, vars) => {
      invalidate()
      setVerifyTarget(null)
      toast({ title: vars.action === 'verify' ? 'Payment verified — subscription activated' : 'Payment rejected' })
    },
    onError: (err: any) => toast({ title: 'Error', description: knownPricingError(err, { accountManaged: isAccountManaged(user) }) ?? err?.response?.data?.message ?? 'Failed', variant: 'destructive' }),
  })

  // POST /payments needs an Idempotency-Key. Same key for a retry of this request; a new one once it succeeded.
  const recordKey = useRef(newIdempotencyKey())
  const recordPaymentMutation = useMutation({
    mutationFn: async (values: RecordPaymentForm) => {
      // NEW-407: the amount is the server's (a returning member pays no joining fee), not a sum made here.
      // NEW-432: an option-priced pending payment is recorded at its frozen quoted total.
      const frozen = quotedFrom(actionSub)
      const charge = frozen ? null : readCharge(
        (await subscriptionsApi.previewSubscription({ planId: actionSub!.membershipPlanId, branchId: actionSub!.branchId, userId })).data
      )
      if (!frozen && !charge) throw new Error('The amount could not be worked out')
      const totalAmount = frozen ? Number(frozen.total) : charge!.total
      return paymentsApi.recordPayment({
        userId,
        paymentFor: 'MEMBERSHIP',
        referenceEntityId: actionSub!.id,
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
    onError: (err: any) => toast({ title: 'Error', description: knownPricingError(err, { accountManaged: isAccountManaged(user) }) ?? err?.response?.data?.message ?? 'Failed', variant: 'destructive' }),
  })

  const user = userData?.data?.user
  const [addContactOpen, setAddContactOpen] = useState(false)
  // NEW-426: the gym's record at each branch where the member has a live membership, read from that
  // branch's member list row, which carries the value and this person's flags for that branch.
  const genderBranches = liveBranches((subscriptionsData?.data?.subscriptions ?? []) as MemberSubscription[])
  const lookFor = user?.email || user?.fullName || ''
  const genderLookups = useQueries({
    queries: genderBranches.map((b) => ({
      queryKey: ['member-gender-at', userId, b.branchId],
      queryFn: () => organizationsApi.getMembers({ branchId: b.branchId, q: lookFor, limit: 20 }),
      enabled: !!lookFor,
    })),
  })
  const genderRecords = genderBranches
    .map((b, i) => {
      const row = genderLookups[i]?.data?.data?.members?.find((m) => m.id === userId)
      const record = branchGenderRecord(b, row)
      return record ? { ...record, scope: genderScopeFrom(row) } : null
    })
    .filter((r): r is NonNullable<typeof r> => !!r && r.access.view)
  // Renew, change plan and upgrade go on the newest live membership of each branch; the gym's gender record there filters the plans.
  const serverCurrent: Record<string, string | undefined> = {}
  genderBranches.forEach((b, i) => {
    const id = currentSubscriptionId(genderLookups[i]?.data?.data?.members?.find((m) => m.id === userId)?.currentSubscription)
    if (id) serverCurrent[b.branchId] = id
  })
  const currentIds = currentSubscriptions((subscriptionsData?.data?.subscriptions ?? []) as MemberSubscription[], serverCurrent)
  const genderAt = (branchId: string) => genderRecords.find((r) => r.branchId === branchId)?.gymGender
  // A9 N3: the photo route is per branch and needs a subscription of this member there.
  const photoBranchId = ((subscriptionsData?.data?.subscriptions ?? []) as MemberSubscription[])
    .find((s) => holdsAtBranch(organization, s.branchId, MEMBER_PHOTO_PERMISSION))?.branchId

  // NEW-407: a membership payment is approved from a dialog that shows its breakdown. A row from
  // the subscriptions list carries only part of the payment, so the missing fields are filled in.
  const approve = (payment: Payment, sub?: MemberSubscription) => {
    const full: Payment = sub
      ? { ...payment, paymentFor: 'MEMBERSHIP', referenceEntityId: sub.id, userId, branchId: sub.branchId }
      : payment
    if (hasMembershipBreakdown(full)) setVerifyTarget(full)
    else verifyPaymentMutation.mutate({ id: full.id, action: 'verify' })
  }

  const subsColumns: Column<MemberSubscription>[] = [
    { key: 'plan', header: 'Plan', cell: (row) => <span className="font-medium text-sm">{(row as any).plan?.name ?? row.membershipPlan?.name ?? '—'}</span> },
    { key: 'branch', header: 'Branch', cell: (row) => <span className="text-sm">{row.branch?.branchName ?? '—'}</span> },
    { key: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
    {
      key: 'payment',
      header: 'Payment',
      cell: (row) => {
        const p = (row as any).latestPayment as Payment | null
        if (!p) return <Badge variant="outline" className="text-xs">—</Badge>
        const state = paymentState(p)
        return <Badge variant={state.tone} className="text-xs">{state.label}</Badge>
      },
    },
    { key: 'start', header: 'Start', cell: (row) => <span className="text-sm">{formatDate(row.startDate)}</span> },
    { key: 'end', header: 'Expires', cell: (row) => <span className="text-sm">{formatDate(row.endDate)}</span> },
    {
      key: 'actions',
      header: '',
      cell: (row) => {
        const latestPayment = (row as any).latestPayment as Payment | null
        // NEW-423: the server's flags say what is still possible; payments.verify says who may do it.
        const actions = paymentActions(latestPayment)
        const mayDecide = holdsAtBranch(organization, row.branchId, 'payments.verify')
        return (
          <div className="flex flex-wrap gap-1 justify-end" onClick={(e) => e.stopPropagation()}>
            {latestPayment && mayDecide && (
              <>
                {actions.verify && <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-success hover:text-success"
                  onClick={() => approve(latestPayment, row)}
                >
                  <CheckCircle className="h-3.5 w-3.5 mr-1" />
                  Verify
                </Button>}
                {actions.reject && <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                  onClick={() => verifyPaymentMutation.mutate({ id: latestPayment.id, action: 'reject' })}
                >
                  <XCircle className="h-3.5 w-3.5 mr-1" />
                  Reject
                </Button>}
              </>
            )}
            {currentIds.has(row.id) && (
              <MemberSubscriptionActions subscription={row} memberName={user?.fullName} memberGender={genderAt(row.branchId)} accountManaged={isAccountManaged(user)} />
            )}
            {row.status === 'PENDING' && !latestPayment && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onClick={() => { setActionSub(row); setRecordPaymentOpen(true) }}
              >
                <DollarSign className="h-3.5 w-3.5 mr-1" />
                Pay
              </Button>
            )}
            {row.status === 'PENDING' && holdsAtBranch(organization, row.branchId, ACTIVATE_WITHOUT_PAYMENT_PERMISSION) && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs text-primary hover:text-primary"
                onClick={() => activateSubMutation.mutate(row.id)}
              >
                <Zap className="h-3.5 w-3.5 mr-1" />
                Activate
              </Button>
            )}
          </div>
        )
      },
    },
  ]

  const attendanceColumns: Column<AttendanceLog>[] = [
    { key: 'checkIn', header: 'Check In', cell: (row) => <span className="text-sm">{formatDate(row.checkInAt, 'MMM dd, yyyy HH:mm')}</span> },
    { key: 'checkOut', header: 'Check Out', cell: (row) => <span className="text-sm">{row.checkOutAt ? formatDate(row.checkOutAt, 'MMM dd, yyyy HH:mm') : '—'}</span> },
    { key: 'branch', header: 'Branch', cell: (row) => <span className="text-sm">{row.branch?.branchName ?? '—'}</span> },
  ]

  const paymentsColumns: Column<Payment>[] = [
    { key: 'for', header: 'For', cell: (row) => <PaymentForCell payment={row} /> },
    { key: 'amount', header: 'Amount', cell: (row) => <span className="text-sm font-semibold">{formatCurrency(row.amount)}</span> },
    { key: 'method', header: 'Method', cell: (row) => <Badge variant="outline" className="text-xs">{row.method}</Badge> },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => {
        const state = paymentState(row)
        return <Badge variant={state.tone} className="text-xs">{state.label}</Badge>
      },
    },
    {
      key: 'proof',
      header: 'Proof',
      cell: (row) => <PaymentProofView proofUrl={row.proofUrl} proofMissing={row.proofMissing} />,
    },
    {
      key: 'actions',
      header: '',
      cell: (row) => {
        const actions = paymentActions(row)
        const mayDecide = !!row.branchId && holdsAtBranch(organization, row.branchId, 'payments.verify')
        if (!mayDecide || (!actions.verify && !actions.reject)) return null
        return (
          <div className="flex gap-1">
            {actions.verify && (
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-success hover:text-success"
                onClick={(e) => { e.stopPropagation(); approve(row) }}>
                Verify
              </Button>
            )}
            {actions.reject && (
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                onClick={(e) => { e.stopPropagation(); verifyPaymentMutation.mutate({ id: row.id, action: 'reject' }) }}>
                Reject
              </Button>
            )}
          </div>
        )
      },
    },
    { key: 'date', header: 'Date', cell: (row) => <span className="text-sm">{formatDate(row.createdAt)}</span> },
  ]

  if (isLoading) {
    return (
      <>
        <Header title="Member Detail" />
        <div className="p-6 space-y-6">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-32 rounded-lg" />
        </div>
      </>
    )
  }

  if (userError) {
    return (
      <>
        <Header title="Member Detail" />
        <div className="p-6">
          <ErrorState error={userError} what="this member" onRetry={() => refetchUser()} messageOverride={httpStatus(userError) === 404 ? 'Member not found' : undefined} />
        </div>
      </>
    )
  }

  if (!user) return null

  return (
    <>
      <Header title={user.fullName} />
      <div className="p-6 animate-fade-in space-y-6">
        <Button variant="ghost" onClick={() => router.back()} className="-ml-2">
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Members
        </Button>

        {/* Member Header */}
        <Card>
          <CardContent className="p-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
              <div className="flex flex-col items-center gap-2">
                <Avatar className="h-20 w-20">
                  <AvatarImage src={user.profileImageUrl ?? undefined} alt={user.fullName} />
                  <AvatarFallback className="bg-primary/10 text-primary text-2xl font-bold">
                    {getInitials(user.fullName)}
                  </AvatarFallback>
                </Avatar>
                {photoBranchId && <MemberPhotoButton userId={userId} branchId={photoBranchId} hasPhoto={!!user.profileImageUrl} />}
              </div>
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-3 mb-2">
                  <h2 className="text-2xl font-bold">{user.fullName}</h2>
                  <StatusBadge status={user.status} />
                  {user.isVerified && <Badge variant="success" className="text-xs">Verified</Badge>}
                  {user.noContact === true && <NoContactBadge />}
                </div>
                <div className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-3">
                  {user.noContact === true ? (
                    <div className="flex items-center gap-2" data-testid="member-no-contact">
                      <Mail className="h-4 w-4" />
                      <NoContactBadge />
                    </div>
                  ) : user.email && (
                    <div className="flex items-center gap-2">
                      <Mail className="h-4 w-4" />
                      <span>{user.email}</span>
                    </div>
                  )}
                  {user.phone && (
                    <div className="flex items-center gap-2">
                      <Phone className="h-4 w-4" />
                      <span>{user.phone}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4" />
                    <span>Joined {formatDate(user.memberSince)}</span>
                  </div>
                </div>
                {user.noContact === true && (
                  <div className="mt-2 space-y-1">
                    <p className="text-xs text-muted-foreground">{NO_CONTACT_PROFILE_NOTE}</p>
                    <ClaimState person={user} />
                  </div>
                )}
              </div>
              <div className="flex gap-2 shrink-0">
                <SellServiceButton memberId={userId} memberName={user.fullName ?? undefined} />
                {user.noContact === true && (
                  <Button variant="outline" onClick={() => setAddContactOpen(true)}>
                    <Mail className="h-4 w-4 mr-2" />
                    Add contact and give access
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline">
                      <Shield className="h-4 w-4 mr-2" />
                      Actions
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {user.status !== 'ACTIVE' && (
                      <DropdownMenuItem onClick={() => setActivateDialog(true)}>Activate Account</DropdownMenuItem>
                    )}
                    {user.status === 'ACTIVE' && (
                      <DropdownMenuItem className="text-destructive" onClick={() => setSuspendDialog(true)}>
                        Suspend Account
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* NEW-426: the gym's own record, not the member's profile */}
        {genderRecords.length > 0 && (
          <Card data-testid="member-gym-record">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Gym record</CardTitle>
              <p className="text-xs text-muted-foreground">{GENDER_RECORD_NOTE}</p>
              {isAccountManaged(user) && <p className="text-xs text-muted-foreground" data-testid="linked-account-note">{LINKED_ACCOUNT_NOTE}</p>}
            </CardHeader>
            <CardContent className="space-y-2">
              {genderRecords.map((r) => (
                <div key={r.branchId} className="flex items-center justify-between gap-3 text-sm">
                  <div>
                    <span className="text-muted-foreground">{GENDER_FIELD_LABEL}</span>
                    {genderRecords.length > 1 && r.branchName && <span className="text-muted-foreground"> · {r.branchName}</span>}
                    <span className={`ml-3 font-medium ${r.gymGender ? '' : 'text-muted-foreground'}`} data-testid="member-detail-gender">
                      {genderLabel(r.gymGender)}
                    </span>
                  </div>
                  {r.access.manage && (
                    <Button size="sm" variant="outline" onClick={() => setGenderEdit(r)}>Edit gender</Button>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Tabs */}
        <Tabs defaultValue="subscriptions">
          <TabsList>
            <TabsTrigger value="subscriptions">Subscriptions</TabsTrigger>
            <TabsTrigger value="payments">Payments</TabsTrigger>
            <TabsTrigger value="attendance">Attendance</TabsTrigger>
            {mayViewServices && <TabsTrigger value="services">Services</TabsTrigger>}
            {mayViewDevices && <TabsTrigger value="devices">Devices</TabsTrigger>}
          </TabsList>

          <TabsContent value="subscriptions" className="mt-4">
            <Card>
              <CardHeader><CardTitle className="text-base">Subscriptions</CardTitle></CardHeader>
              <CardContent>
                <DataTable
                  columns={subsColumns}
                  data={(subscriptionsData?.data?.subscriptions ?? []) as MemberSubscription[]}
                  loading={subsLoading}
                  error={subsLoadingError}
                  errorWhat="the member subscriptions"
                  onRetry={() => refetch_subsLoading()}
                  emptyTitle="No subscriptions"
                  emptyDescription="This member has no subscription history"
                />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="payments" className="mt-4">
            <Card>
              <CardHeader><CardTitle className="text-base">Payment History</CardTitle></CardHeader>
              <CardContent>
                <DataTable
                  columns={paymentsColumns}
                  data={(paymentsData ?? []) as Payment[]}
                  loading={paymentsLoading}
                  error={paymentsLoadingError}
                  errorWhat="the payments"
                  onRetry={() => refetch_paymentsLoading()}
                  emptyTitle="No payments"
                  emptyDescription={
                    organization && !mayViewPayments
                      ? 'You do not have permission to view payments.'
                      : 'This member has no payment history'
                  }
                />
              </CardContent>
            </Card>
          </TabsContent>

          {mayViewServices && <TabsContent value="services" className="mt-4"><MemberServicesTab memberId={userId} /></TabsContent>}

          <TabsContent value="attendance" className="mt-4">
            <Card>
              <CardHeader><CardTitle className="text-base">Attendance History</CardTitle></CardHeader>
              <CardContent>
                <DataTable
                  columns={attendanceColumns}
                  data={(attendanceData?.data?.logs ?? []) as AttendanceLog[]}
                  loading={attendanceLoading}
                  error={attendanceLoadingError}
                  errorWhat="the attendance records"
                  onRetry={() => refetch_attendanceLoading()}
                  emptyTitle="No attendance records"
                  emptyDescription="No check-in history found"
                />
              </CardContent>
            </Card>
          </TabsContent>

          {mayViewDevices && (
            <TabsContent value="devices" className="mt-4">
              <MemberDevicesPanel memberId={userId} />
            </TabsContent>
          )}
        </Tabs>

        <ConfirmDialog
          open={suspendDialog}
          onOpenChange={setSuspendDialog}
          title="Suspend Account"
          description="Are you sure you want to suspend this member? They will not be able to access the gym."
          confirmLabel="Suspend"
          onConfirm={() => statusMutation.mutate('SUSPENDED')}
          loading={statusMutation.isPending}
        />
        <ConfirmDialog
          open={activateDialog}
          onOpenChange={setActivateDialog}
          title="Activate Account"
          description="Activate this member's account?"
          confirmLabel="Activate"
          variant="default"
          onConfirm={() => statusMutation.mutate('ACTIVE')}
          loading={statusMutation.isPending}
        />

        <VerifyPaymentDialog
          payment={verifyTarget}
          onClose={() => setVerifyTarget(null)}
          loading={verifyPaymentMutation.isPending}
          onConfirm={(p, choices) => verifyPaymentMutation.mutate({ id: p.id, action: 'verify', ...choices })}
        />

        {/* Record Payment Dialog */}
        <Dialog open={recordPaymentOpen} onOpenChange={setRecordPaymentOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Record Payment</DialogTitle>
            </DialogHeader>
            <Form {...recordPaymentForm}>
              <form onSubmit={recordPaymentForm.handleSubmit((v) => recordPaymentMutation.mutate(v))} className="space-y-4">
                {recordPaymentOpen && actionSub && (
                  <ChargeBreakdown
                    planId={actionSub.membershipPlanId}
                    branchId={actionSub.branchId}
                    userId={userId}
                    currency={(actionSub as any).plan?.currency}
                    quoted={quotedFrom(actionSub)}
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
                          <SelectTrigger><SelectValue /></SelectTrigger>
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
                      <FormControl><Input placeholder="Transaction reference, etc." {...field} /></FormControl>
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
      </div>
      <AddContactDialog userId={userId} memberName={user.fullName} open={addContactOpen} onClose={() => setAddContactOpen(false)} />
      <EditGymGenderDialog
        target={genderEdit ? { userId, branchId: genderEdit.branchId, branchName: genderEdit.branchName, memberName: user.fullName, current: genderEdit.gymGender, scope: genderEdit.scope, accountManaged: isAccountManaged(user) } : null}
        onClose={() => setGenderEdit(null)}
      />
    </>
  )
}
