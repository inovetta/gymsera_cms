'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Search, Users, UserPlus, Loader2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Header } from '@/components/layout/header'
import { PageHeader } from '@/components/features/page-header'
import { DataTable, Column } from '@/components/features/data-table'
import { StatusBadge } from '@/components/features/status-badge'
import { MembershipStatusBadge, MEMBERSHIP_STATUS_OPTIONS, formatPlanDay } from '@/components/features/membership-status-badge'
import { Input } from '@/components/ui/input'
import Link from 'next/link'
import { Button, buttonVariants } from '@/components/ui/button'
import { useFamilyAccess } from '@/hooks/use-family-access'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { organizationsApi } from '@/lib/api/organizations'
import { plansApi } from '@/lib/api/plans'
import { useBranchNames } from '@/hooks/use-branch-names'
import { isSellablePlan, planChoiceLabel } from '@/lib/plans/plan-choice'
import { OrganizationMember, MembershipDisplayStatus, User } from '@/types'
import { formatDate, getInitials } from '@/lib/utils'
import { useDebounce } from '@/hooks/use-debounce'
import { useToast } from '@/hooks/use-toast'
import { useGymAccess } from '@/hooks/use-gym-access'
import { holdsAtBranch } from '@/lib/access/menu'
import { NO_CONTACT_TICK_HELP, NO_CONTACT_TICK_LABEL, duplicatesFrom, noContactBody, scopeErrorMessage, type DuplicateHit } from '@/lib/members/no-contact'
import { enrollToast } from '@/lib/members/enroll-toast'
import { addsWithoutVerify, enrollCollectionFields } from '@/lib/members/enroll-collection'
import { RequestCollectedDialog } from '@/components/features/payments/request-collected-dialog'
import { COLLECTION_METHODS } from '@/components/features/payments/record-collection-dialog'
import { ChargeBreakdown } from '@/components/features/payments/charge-breakdown'
import { StaffQuotePanel, type QuoteSelection } from '@/components/features/pricing/staff-quote-panel'
import { DISCOUNT_APPLY_PERMISSION } from '@/components/features/pricing/concession-dialog'
import { activeOptions } from '@/lib/pricing/options'
import { isRequoteError, knownPricingError } from '@/lib/pricing/errors'
import { REFERRALS_ATTACH } from '@/lib/api/referrals'
import { WAIVE_JOINING_FEE_PERMISSION } from '@/lib/payments/charge'
import { GenderSummaryCards, GymGenderSelect } from '@/components/features/members/gym-gender'
import {
  GENDER_FILTER_OPTIONS,
  genderFilterOptionsForScope,
  genderScopeFrom,
  isGymGender,
  genderAccessFrom,
  genderErrorMessage,
  genderForCreate,
  genderLabel,
  isAccountManaged,
  type GenderFilter,
  type GymGenderChoice,
} from '@/lib/members/gym-gender'
import { MemberEmailLine } from '@/components/features/members/no-contact'
import { Textarea } from '@/components/ui/textarea'
import { quoteIsStale } from '@/lib/members/quote-match'
import { enrollIdentity, identityKey } from '@/lib/members/enroll-identity'
import {
  ENROLL_MAX_DAYS_BACK, MAX_START_DAYS_AHEAD, START_REASON_MAX, branchToday, earliestEnrollStart, isBackdatedStart, latestEnrollStart, startReasonProblem, tooFarStart, tooOldStart,
} from '@/lib/subscriptions/start-date'
import { enrollStartDateError, reasonError } from '@/lib/subscriptions/allowed-actions'
import { SET_START_DATE_PERMISSION } from '@/lib/subscriptions/start-date'

const enrollSchema = z.object({
  // NEW-424: the email is checked on submit (not needed for a member with no mobile / no email).
  email: z.string().optional(),
  fullName: z.string().optional(),
  phone: z.string().optional(),
  planId: z.string().min(1, 'Please select a plan'),
  branchId: z.string().min(1, 'Please select a branch'),
  startDate: z.string().optional(),
  dateOfBirth: z.string().optional(),
})

type EnrollForm = z.infer<typeof enrollSchema>

// NEW-423: a member is someone activated at least once, so the server's list has nobody "Pending"
// (a first request is under Subscriptions → New Member Requests).
const FILTER_OPTIONS = MEMBERSHIP_STATUS_OPTIONS.filter((o) => o.value !== 'PENDING')

export default function MembersPage() {
  const router = useRouter()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  // NEW-244: the plan status (Active, Expiring soon, Expired, On hold), the app's values.
  const [statusFilter, setStatusFilter] = useState<'all' | MembershipDisplayStatus>('all')
  const [page, setPage] = useState(1)
  const [enrollOpen, setEnrollOpen] = useState(false)
  const [lookupEmail, setLookupEmail] = useState('')
  const [foundUser, setFoundUser] = useState<User | null | undefined>(undefined)
  const [lookingUp, setLookingUp] = useState(false)
  // NEW-424: a member with no mobile / no email, and the duplicate warning shown before saving.
  const [noContact, setNoContact] = useState(false)
  const [dupes, setDupes] = useState<DuplicateHit[] | null>(null)

  const debouncedSearch = useDebounce(search, 400)
  const { organization } = useGymAccess()
  // NEW-434: reception sells a family plan from here with members.create (the sidebar item needs family.view).
  const canSellFamily = useFamilyAccess().createBranches.length > 0
  // NEW-407: the waiver belongs to the plan, branch and person it was switched on for.
  const [waiveFor, setWaiveFor] = useState<string | null>(null)
  // NEW-423b: an Add Member sent for approval, whose money may already be in hand.
  const [collectFor, setCollectFor] = useState<{ requestId: string; name: string } | null>(null)
  // NEW-423b: how the money was received, asked of someone who adds directly but may not verify.
  const [receivedBy, setReceivedBy] = useState('CASH')
  // NEW-426: the gym's own record of the member's gender (optional, empty by default).
  const [genderFilter, setGenderFilter] = useState<GenderFilter>('all')
  const [enrollGender, setEnrollGender] = useState<GymGenderChoice>('')
  // NEW-432: the option and server quote chosen in the quote panel (null until the server has priced it).
  const [quoteSel, setQuoteSel] = useState<QuoteSelection | null>(null)
  // The reason for a start date before the branch's today. The server reads one `reason` field for it and for a waiver.
  // The panel's waiver dialog edits this same value; `waiverOn` only changes the box's label.
  const [startReason, setStartReason] = useState('')
  const [waiverOn, setWaiverOn] = useState(false)
  // A price is being asked for; and whether one was ever shown (then a missing one means it is being replaced).
  const [quotePending, setQuotePending] = useState(false)
  const quoteSeen = useRef(false)

  // The list sends contact details only for a named branch (to anyone but the owner). Someone who
  // works at one branch sees the same people either way, so that branch is named.
  const viewBranches = organization?.isOwner ? [] : (organization?.branches ?? []).filter((b) => holdsAtBranch(organization, b.id, 'members.view'))
  const onlyBranchId = viewBranches.length === 1 && organization?.branches.length === 1 ? viewBranches[0].id : undefined

  const { data, isLoading, error: listError, refetch } = useQuery({
    queryKey: ['gym-members', debouncedSearch, statusFilter, genderFilter, page, onlyBranchId ?? 'all'],
    queryFn: () => organizationsApi.getMembers({
      ...(onlyBranchId ? { branchId: onlyBranchId } : {}),
      q: debouncedSearch || undefined,
      membershipStatus: statusFilter !== 'all' ? statusFilter : undefined,
      gymGender: genderFilter,
      page,
      limit: 20,
    }),
  })

  // NEW-426: what the server says this person may do with the gender record here
  // (`callerCapabilities`); an older server sends nothing and the page stays as it was.
  const listAccess = genderAccessFrom(data?.data)
  // Keep the scope lookup on the complete API envelope: the live server places
  // callerCapabilities beside members inside data, while older responses may
  // omit the field entirely.
  const listScope = genderScopeFrom(data)
  useEffect(() => {
    if (!genderFilterOptionsForScope(listScope).some((option) => option.value === genderFilter)) {
      setGenderFilter('all')
      setPage(1)
    }
  }, [genderFilter, listScope])
  // The counts are the server's, asked for only when it says this person may see them.
  const { data: genderSummary } = useQuery({
    queryKey: ['gym-member-gender-summary', onlyBranchId ?? 'all'],
    queryFn: () => organizationsApi.getMemberGenderSummary(onlyBranchId),
    enabled: !!organization && listAccess.view,
  })

  const { data: branchesData } = useQuery({
    queryKey: ['branches'],
    queryFn: () => organizationsApi.getBranches(),
  })

  const branchNames = useBranchNames()
  const { data: plansData } = useQuery({
    queryKey: ['host-plans'],
    queryFn: () => plansApi.getHostPlans(),
    enabled: enrollOpen,
  })

  const form = useForm<EnrollForm>({
    resolver: zodResolver(enrollSchema),
    defaultValues: { email: '', fullName: '', phone: '', planId: '', branchId: '', startDate: '', dateOfBirth: '' },
  })

  const enrollMutation = useMutation({
    mutationFn: (values: EnrollForm) => {
      // Who the member is comes from ONE helper, shared with the price quote: the server binds the quote to it.
      const who = enrollIdentity({ fullName: values.fullName, phone: values.phone, email: values.email, noContact })
      // A start date other than today is for people who hold subscriptions.set_start_date at this branch.
      const chosenStart = chosenStartDate(values)
      const backdated = isBackdatedStart(chosenStart, branchTimeZone)
      return organizationsApi.enrollMember({
      ...noContactBody(noContact, who.email ?? ''),
      fullName: who.fullName,
      ...(noContact && values.dateOfBirth ? { dateOfBirth: values.dateOfBirth } : {}),
      phone: who.phone,
      planId: values.planId,
      branchId: values.branchId,
      startDate: chosenStart || undefined,
      ...genderForCreate(enrollGender, mayManageGenderAt(values.branchId)),
      // On the quote path the server's quote is the price. `reason` is one field on the server: the reason for
      // a start date before the branch's today when there is one (it covers a waiver too), else the waiver's.
      ...(quoteSel ? {
        pricingOptionId: quoteSel.pricingOptionId, membershipType: quoteSel.membershipType, quoteId: quoteSel.quoteId,
        ...(quoteSel.waiverReason ? { waiveJoiningFee: true } : {}),
      }
        : legacyWaive(values.planId, values.branchId) ? { waiveJoiningFee: true } : {}),
      // The quote and this call carry the very same text: the one the price was worked out with.
      ...(quoteSel ? (quoteSel.reason ? { reason: quoteSel.reason } : {}) : backdated || legacyWaive(values.planId, values.branchId) ? { reason: startReason.trim() } : {}),
      // Without these the server records an added member's money as Verified.
      ...enrollCollectionFields(organization, values.branchId, receivedBy),
      })
    },
    onSuccess: (res, values) => {
      queryClient.invalidateQueries({ queryKey: ['gym-members'] })
      toast(enrollToast(res.data))
      const sent = res.data as { status?: string; approvalRequestId?: string }
      if (sent.status === 'PENDING' && sent.approvalRequestId && holdsAtBranch(organization, values.branchId, 'payments.record')) {
        setCollectFor({ requestId: sent.approvalRequestId, name: values.fullName || values.email || 'New member' })
      }
      setEnrollOpen(false)
      resetEnrollDialog()
    },
    onError: (err: any, values) => {
      const sentGender = !!genderForCreate(enrollGender, mayManageGenderAt(values.branchId)).gymGender
      // A stale, used or mismatched quote: ask the server for a new one and let staff confirm the new amount.
      if (isRequoteError(err)) queryClient.invalidateQueries({ queryKey: ['staff-quote'] })
      toast({
        title: 'Enrollment failed',
        description: scopeErrorMessage(err) ?? enrollStartDateError(err) ?? knownPricingError(err, { accountManaged: isAccountManaged(foundUser) }) ?? (sentGender ? genderErrorMessage(err) : null) ?? err?.response?.data?.message ?? 'An error occurred',
        variant: 'destructive',
      })
    },
  })

  const chargeKey = (planId: string, branchId: string) => `${planId}|${branchId}|${foundUser?.id ?? ''}`
  /** A waiver on the path with no staff quote (a plan without pricing options). The server needs its reason (the one `startReason`). */
  const legacyWaive = (planId: string, branchId: string) => quoteOptions.length === 0 && waiveFor === chargeKey(planId, branchId)

  const resetEnrollDialog = () => {
    form.reset()
    setWaiveFor(null)
    setReceivedBy('CASH')
    setEnrollGender('')
    setQuoteSel(null)
    setStartReason('')
    setWaiverOn(false)
    setQuotePending(false)
    quoteSeen.current = false
    setLookupEmail('')
    setFoundUser(undefined)
    setNoContact(false)
    setDupes(null)
  }

  const tickNoContact = (on: boolean) => {
    setNoContact(on)
    setDupes(null)
    form.setValue('email', '')
    setLookupEmail('')
    // No account can exist without an email: the form opens as a new member.
    setFoundUser(on ? null : undefined)
  }

  // NEW-424: warns, never blocks. A server without the route answers 404 and nothing is shown.
  const submitEnroll = async (values: EnrollForm, confirmed = false) => {
    if (noContact) {
      if (!values.fullName?.trim()) { form.setError('fullName', { message: 'Name is required' }); return }
    } else if (!z.string().email().safeParse(values.email).success) {
      form.setError('email', { message: 'Valid email required' }); return
    }
    if (noContact && !confirmed) {
      try {
        const hits = duplicatesFrom(await organizationsApi.checkDuplicateMember(values.branchId, { fullName: values.fullName!.trim(), dateOfBirth: values.dateOfBirth || undefined }))
        if (hits.length) { setDupes(hits); return }
      } catch { /* a failed check never blocks adding the member */ }
    }
    if (tooFarStart(chosenStartDate(values), branchTimeZone)) {
      form.setError('startDate', { message: `The start date can be at most ${MAX_START_DAYS_AHEAD} days ahead.` }); return
    }
    if (tooOldStart(chosenStartDate(values), branchTimeZone)) {
      form.setError('startDate', { message: `The start date can be at most ${ENROLL_MAX_DAYS_BACK} days back.` }); return
    }
    if (isBackdatedStart(chosenStartDate(values), branchTimeZone) && startReasonProblem(startReason)) return
    if (legacyWaive(values.planId, values.branchId) && reasonError(startReason)) {
      toast({ title: 'Reason needed', description: 'Say why the joining fee is waived: a reason of at least 10 characters.', variant: 'destructive' })
      return
    }
    if (identityPending || quoteStale || (!quoteSel && quotePending && quoteSeen.current)) {
      toast({ title: 'Updating the price', description: 'The price is being worked out again for the details you entered. Wait a moment, then add the member.', variant: 'destructive' })
      return
    }
    if (quoteOptions.length > 0 && !quoteSel) {
      toast({ title: 'Price not ready', description: 'Wait for the price to show, then add the member.', variant: 'destructive' })
      return
    }
    setDupes(null)
    enrollMutation.mutate(values)
  }

  const handleLookup = async () => {
    const email = lookupEmail.trim()
    if (!email) return
    setLookingUp(true)
    try {
      const res = await organizationsApi.searchMember(email)
      const user = res.data?.user ?? null
      setFoundUser(user)
      form.setValue('email', email)
      if (user) {
        form.setValue('fullName', user.fullName ?? '')
        form.setValue('phone', user.phone ?? '')
      }
    } catch {
      setFoundUser(null)
      form.setValue('email', email)
    } finally {
      setLookingUp(false)
    }
  }

  const activePlans = (plansData?.data?.plans ?? []).filter(isSellablePlan)
  const branches = branchesData?.data?.branches ?? []
  const planId = form.watch('planId')
  // NEW-432: every plan with an ACTIVE individual option is sold through the server's quote (one option
  // is preselected). Only a server or plan without options keeps the NEW-407 breakdown.
  // The quote is asked for once the name settles, not on every keystroke.
  const quoteName = useDebounce(form.watch('fullName'), 600)
  // The quote is bound to name, phone and email together, so all three settle before it is asked for again.
  const quotePhone = useDebounce(form.watch('phone'), 600)
  const quoteEmail = useDebounce(form.watch('email'), 600)
  const liveIdentity = enrollIdentity({ fullName: form.watch('fullName'), phone: form.watch('phone'), email: form.watch('email'), noContact })
  const quotedIdentity = enrollIdentity({ fullName: quoteName, phone: quotePhone, email: quoteEmail, noContact })
  const quoteOptions = activeOptions(activePlans.find((p) => p.id === planId) ?? { pricingOptions: [] }).filter((o) => o.membershipType === 'INDIVIDUAL')
  // Priced by the quote: wait until it has been asked about the details now on screen (it is bound to them).
  const identityPending = quoteOptions.length > 0 && !foundUser && identityKey(liveIdentity) !== identityKey(quotedIdentity)
  const branchId = form.watch('branchId')
  // The branch's own clock decides what "today" is (Asia/Karachi when the branch has no zone), never UTC.
  const branchTimeZone = branches.find((b) => b.id === branchId)?.timezone || undefined
  // Backdating is allowed only where the person holds subscriptions.set_start_date (the server enforces it too).
  const maySetStartDate = !!branchId && holdsAtBranch(organization, branchId, SET_START_DATE_PERMISSION)
  const chosenStartDate = (values: { startDate?: string; branchId: string }) =>
    values.branchId && holdsAtBranch(organization, values.branchId, SET_START_DATE_PERMISSION) ? (values.startDate ?? '') : ''
  const startDateValue = maySetStartDate ? (form.watch('startDate') ?? '') : ''
  // A date that is too far back is refused first; its reason box waits until the date is one the server takes.
  const backdated = isBackdatedStart(startDateValue, branchTimeZone) && !tooOldStart(startDateValue, branchTimeZone)
  // What the quote must have been worked out with: the date chosen and (when one is needed) the one reason.
  const pastStart = backdated
  const startBlocked = tooOldStart(startDateValue, branchTimeZone) || tooFarStart(startDateValue, branchTimeZone)
  const quoteStartDate = startBlocked ? '' : startDateValue
  // Enroll may send only the quote that was made for exactly what is on screen: the date, the reason (none and
  // empty are the same), the waiver. Who the member is is checked by `identityPending`.
  const shownReason = backdated || waiverOn ? startReason.trim() : ''
  const quoteStale = quoteIsStale(quoteSel, { startDate: quoteStartDate, reason: shownReason, waiver: waiverOn })
  // Changing to a branch where the person may not set dates puts the date back to today and drops its reason.
  useEffect(() => {
    if (!maySetStartDate) {
      if (form.getValues('startDate')) form.setValue('startDate', '')
      setStartReason('')
    }
  }, [maySetStartDate, branchId, form])

  // NEW-426: Add Member asks the server for this person's gender flags at the chosen branch.
  const { data: enrollCaps } = useQuery({
    queryKey: ['gym-member-gender-caps', branchId],
    queryFn: () => organizationsApi.getMembers({ branchId, limit: 1 }),
    enabled: enrollOpen && !!branchId,
  })
  const enrollAccess = genderAccessFrom(enrollCaps?.data)
  const enrollScope = genderScopeFrom(enrollCaps)
  const mayManageGenderAt = (id: string) => !!id && id === branchId && enrollAccess.manage

  const members = data?.data?.members ?? []
  // NEW-426: shown only where this server sends the field or the counts; an older server shows nothing new.

  // Without members.pii.view the server sends no phone numbers: no empty column for them.
  const showPhone = members.some((m) => !!m.phone)
  // A member number is shown only where the server sends one; the CMS never makes one up.
  const showNumber = members.some((m) => m.memberNumber != null && m.memberNumber !== '')

  const allColumns: Column<OrganizationMember>[] = [
    {
      key: 'name',
      header: 'Member',
      cell: (row) => (
        <div className="flex items-center gap-3">
          <Avatar className="h-9 w-9">
            <AvatarImage src={row.profileImageUrl} />
            <AvatarFallback className="bg-primary/10 text-primary text-sm font-medium">
              {getInitials(row.fullName)}
            </AvatarFallback>
          </Avatar>
          <div>
            <p className="font-medium text-sm">{row.fullName}</p>
            <MemberEmailLine person={row} />
          </div>
        </div>
      ),
    },
    {
      key: 'memberNumber',
      header: 'Member no.',
      cell: (row) => <span className="text-sm text-muted-foreground" data-testid="member-number">{row.memberNumber ?? '—'}</span>,
    },
    {
      key: 'phone',
      header: 'Phone',
      cell: (row) => <span className="text-sm text-muted-foreground">{row.phone || '—'}</span>,
    },
    {
      key: 'plan',
      header: 'Plan',
      cell: (row) => {
        const day = formatPlanDay(row.endDate)
        return (
          <div>
            <p className="text-sm">{row.planName || '—'}</p>
            {day && (
              <p className="text-xs text-muted-foreground">
                {row.membershipStatus === 'EXPIRED' ? 'Ended' : 'Ends'} {day}
                {row.branchName ? ` · ${row.branchName}` : ''}
              </p>
            )}
          </div>
        )
      },
    },
    {
      // NEW-244: the plan status, as the app shows it. Was the account status (users.status).
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <MembershipStatusBadge status={row.membershipStatus} subscriptionStatus={row.subscriptionStatus} endDate={row.endDate} />
      ),
    },
    {
      key: 'account',
      header: 'Account',
      cell: (row) => (
        <span data-testid="account-status" title="The member's GymsEra account (sign-in), not the plan">
          <StatusBadge status={row.status} />
        </span>
      ),
    },
    {
      key: 'verified',
      header: 'Verified',
      cell: (row) => (
        <span data-testid="member-verified" className={`text-xs font-medium ${row.isVerified ? 'text-success' : 'text-muted-foreground'}`}>
          {row.isVerified === undefined ? '—' : row.isVerified ? 'Yes' : 'No'}
        </span>
      ),
    },
    {
      key: 'gender',
      header: 'Gender',
      cell: (row) => (
        <span data-testid="member-gender" className={`text-sm ${row.gymGender ? '' : 'text-muted-foreground'}`}>
          {/* A row from a branch where this person may not see it says nothing about it. */}
          {row.canViewGender === false ? '—' : genderLabel(row.gymGender)}
        </span>
      ),
    },
    {
      key: 'joined',
      header: 'Joined',
      cell: (row) => <span className="text-sm text-muted-foreground">{formatDate(row.createdAt)}</span>,
    },
  ]

  const columns = allColumns.filter((c) => (c.key !== 'phone' || showPhone) && (c.key !== 'memberNumber' || showNumber) && (c.key !== 'gender' || listAccess.view))
  const pagination = data?.pagination
  const totalPages = pagination?.totalPages ?? 1

  return (
    <>
      <Header title="Members" description="Manage your gym members" />
      <div className="p-6 animate-fade-in">
        <PageHeader
          title="Members"
          description={`${pagination?.total ?? 0} total members`}
          action={
            <div className="flex gap-2">
              {canSellFamily && (
                <Link href="/gym/family/sell" className={buttonVariants({ variant: 'outline' })} data-testid="sell-family-plan">
                  <Users className="h-4 w-4 mr-2" />
                  Sell family plan
                </Link>
              )}
              <Button onClick={() => { resetEnrollDialog(); setEnrollOpen(true) }}>
                <UserPlus className="h-4 w-4 mr-2" />
                Add Member
              </Button>
            </div>
          }
        />

        {listAccess.view && genderSummary && <GenderSummaryCards summary={genderSummary} scope={listScope} />}

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by name, phone or email"
              aria-label="Search members by name, phone or email"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1) }}
              className="pl-9"
            />
          </div>
          <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v as 'all' | MembershipDisplayStatus); setPage(1) }}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              {FILTER_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {(listAccess.view || genderFilter !== 'all') && (
            <Select value={genderFilter} onValueChange={(v) => { setGenderFilter(v as GenderFilter); setPage(1) }}>
              <SelectTrigger className="w-40" aria-label="Gender filter" data-testid="gender-filter">
                <SelectValue placeholder="All genders" />
              </SelectTrigger>
              <SelectContent>
                {genderFilterOptionsForScope(listScope).map((o) => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <DataTable
          columns={columns}
          data={members}
          loading={isLoading}
          error={listError}
          errorWhat="the member list"
          onRetry={() => refetch()}
          emptyTitle="No members found"
          emptyDescription={
            search
              ? `No members matching "${search}"`
              : statusFilter !== 'all'
                ? `No members with the status ${MEMBERSHIP_STATUS_OPTIONS.find((o) => o.value === statusFilter)?.label ?? ''}`
                : genderFilter !== 'all'
                  ? `No members with the gender ${GENDER_FILTER_OPTIONS.find((o) => o.value === genderFilter)?.label ?? ''}`
                  : 'No members have registered yet'
          }
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
          onRowClick={(member) => router.push(`/gym/members/${member.id}`)}
        />
      </div>

      <RequestCollectedDialog request={collectFor} onClose={() => setCollectFor(null)} />

      {/* Enroll Member Dialog */}
      <Dialog open={enrollOpen} onOpenChange={(open) => { setEnrollOpen(open); if (!open) resetEnrollDialog() }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Enroll Member</DialogTitle>
          </DialogHeader>

          <label className="flex items-start gap-2 rounded-md border px-3 py-2 text-sm">
            <input type="checkbox" checked={noContact} onChange={(e) => tickNoContact(e.target.checked)} data-testid="no-contact-tick" className="mt-1" />
            <span>
              <span className="font-medium">{NO_CONTACT_TICK_LABEL}</span>
              <span className="block text-xs text-muted-foreground">{NO_CONTACT_TICK_HELP}</span>
            </span>
          </label>

          {/* Email lookup */}
          {!noContact && <div className="space-y-2">
            <label className="text-sm font-medium">Member Email *</label>
            <div className="flex gap-2">
              <Input
                type="email"
                placeholder="member@example.com"
                value={lookupEmail}
                onChange={(e) => setLookupEmail(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLookup()}
              />
              <Button type="button" variant="outline" onClick={handleLookup} disabled={!lookupEmail.trim() || lookingUp}>
                {lookingUp ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Lookup'}
              </Button>
            </div>
            {foundUser === null && (
              <p className="text-xs text-muted-foreground">No existing account found — a new one will be created.</p>
            )}
            {foundUser && (
              <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2">
                <Avatar className="h-7 w-7">
                  <AvatarImage src={foundUser.profileImageUrl} />
                  <AvatarFallback className="text-xs bg-primary/10 text-primary">{getInitials(foundUser.fullName)}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm font-medium">{foundUser.fullName}</p>
                  <p className="text-xs text-muted-foreground">{foundUser.email}</p>
                </div>
                <StatusBadge status={foundUser.status} />
              </div>
            )}
          </div>}

          {/* Rest of the form — only show after lookup */}
          {foundUser !== undefined && (
            <Form {...form}>
              <form onSubmit={form.handleSubmit((v) => submitEnroll(v))} className="space-y-4">
                {/* Hidden email field */}
                <input type="hidden" {...form.register('email')} />

                {/* Show name/phone only if new user */}
                {foundUser === null && (
                  <>
                  <div className="grid grid-cols-2 gap-3">
                    <FormField
                      control={form.control}
                      name="fullName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Full Name{noContact ? ' *' : ''}</FormLabel>
                          <FormControl>
                            <Input placeholder="John Doe" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="phone"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Phone</FormLabel>
                          <FormControl>
                            <Input placeholder="+92 300 0000000" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  {noContact && (
                    <FormField
                      control={form.control}
                      name="dateOfBirth"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Date of birth (helps spot duplicates)</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                  </>
                )}

                {dupes && (
                  <div role="alert" data-testid="duplicate-warning" className="rounded-md border border-warning/50 bg-warning/10 p-3 text-sm space-y-2">
                    <p className="font-medium">A member with this name{form.getValues('dateOfBirth') ? ' and date of birth' : ''} may already be at this branch.</p>
                    <ul className="list-disc pl-5 text-xs text-muted-foreground">
                      {dupes.slice(0, 3).map((d, i) => <li key={d.id ?? i}>{d.fullName ?? 'Member'}{d.memberCode ? ` · ${d.memberCode}` : ''}</li>)}
                    </ul>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => setDupes(null)}>Go back</Button>
                      <Button type="button" size="sm" onClick={() => submitEnroll(form.getValues(), true)} disabled={enrollMutation.isPending}>Add anyway</Button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    control={form.control}
                    name="planId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Membership Plan *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select plan" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {activePlans.map((p) => (
                              <SelectItem key={p.id} value={p.id}>{planChoiceLabel(p, activePlans, { branchNames })}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="branchId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Branch *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select branch" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {branches.map((b) => (
                              <SelectItem key={b.id} value={b.id}>{b.branchName}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {maySetStartDate ? (
                <FormField
                  control={form.control}
                  name="startDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Start Date <span className="text-muted-foreground text-xs">(optional — left empty it starts today)</span></FormLabel>
                      <FormControl>
                        <Input type="date" min={earliestEnrollStart(branchTimeZone)} max={latestEnrollStart(branchTimeZone)} {...field} />
                      </FormControl>
                      <p className="text-xs text-muted-foreground" data-testid="start-date-hint">
                        {branchId ? `Today at this branch: ${formatDate(branchToday(branchTimeZone))}. ` : ''}You can go back up to {ENROLL_MAX_DAYS_BACK} days; an earlier date needs a reason.
                      </p>
                      {tooOldStart(startDateValue, branchTimeZone) && (
                        <p role="alert" className="text-xs text-destructive" data-testid="start-too-old">The start date can be at most {ENROLL_MAX_DAYS_BACK} days back. The earliest is {formatDate(earliestEnrollStart(branchTimeZone))}.</p>
                      )}
                      {tooFarStart(startDateValue, branchTimeZone) && (
                        <p role="alert" className="text-xs text-destructive" data-testid="start-too-far">The start date can be at most {MAX_START_DAYS_AHEAD} days ahead. The latest is {formatDate(latestEnrollStart(branchTimeZone))}.</p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                ) : (
                  branchId ? (
                    <p className="text-xs text-muted-foreground" data-testid="start-today-note">
                      This membership starts today ({formatDate(branchToday(branchTimeZone))}). Choosing another start date needs the permission to set start dates.
                    </p>
                  ) : null
                )}

                {backdated && (
                  <div className="space-y-1.5" data-testid="start-reason">
                    <label htmlFor="enroll-start-reason" className="text-sm font-medium">
                      {waiverOn ? 'Reason for the earlier start date and the waived joining fee *' : 'Reason for the earlier start date *'}
                    </label>
                    <Textarea id="enroll-start-reason" rows={2} maxLength={START_REASON_MAX} value={startReason} onChange={(e) => setStartReason(e.target.value)} />
                    <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                      <span>{startReasonProblem(startReason) ?? ''}</span>
                      <span data-testid="start-reason-count">{startReason.length}/{START_REASON_MAX}</span>
                    </div>
                  </div>
                )}

                {mayManageGenderAt(branchId) && (
                  <GymGenderSelect id="enroll-gym-gender" value={enrollGender} scope={enrollScope} onChange={setEnrollGender} />
                )}

                {planId && branchId && quoteOptions.length > 0 && (
                  <StaffQuotePanel
                    key={`${planId}|${branchId}|${foundUser?.id ?? 'new'}`}
                    planId={planId}
                    branchId={branchId}
                    options={quoteOptions}
                    currency={activePlans.find((p) => p.id === planId)?.currency}
                    memberId={foundUser?.id}
                    accountManaged={isAccountManaged(foundUser)}
                    newMember={foundUser ? undefined : { ...quotedIdentity, fullName: quotedIdentity.fullName ?? '', gymGender: isGymGender(enrollGender) && mayManageGenderAt(branchId) ? enrollGender : null }}
                    mayConcede={holdsAtBranch(organization, branchId, DISCOUNT_APPLY_PERMISSION)}
                    mayWaive={holdsAtBranch(organization, branchId, WAIVE_JOINING_FEE_PERMISSION)}
                    mayAttachReferral={holdsAtBranch(organization, branchId, REFERRALS_ATTACH)}
                    organizationId={organization?.organizationId ?? null}
                    startDate={quoteStartDate}
                    pastStart={pastStart}
                    startBlocked={startBlocked}
                    reason={startReason}
                    onReasonChange={setStartReason}
                    onWaiverChange={setWaiverOn}
                    onPendingChange={setQuotePending}
                    onChange={(sel) => { if (sel) quoteSeen.current = true; setQuoteSel(sel) }}
                  />
                )}

                {planId && branchId && quoteOptions.length === 0 && (
                  <ChargeBreakdown
                    planId={planId}
                    branchId={branchId}
                    userId={foundUser?.id}
                    currency={activePlans.find((p) => p.id === planId)?.currency}
                    mayWaive={holdsAtBranch(organization, branchId, WAIVE_JOINING_FEE_PERMISSION)}
                    waive={waiveFor === chargeKey(planId, branchId)}
                    onWaiveChange={(on) => setWaiveFor(on ? chargeKey(planId, branchId) : null)}
                    reason={startReason}
                    onReasonChange={backdated ? undefined : setStartReason}
                  />
                )}

                {addsWithoutVerify(organization, branchId) && (
                  <div className="space-y-2">
                    <label htmlFor="enroll-method" className="text-sm font-medium">Payment method received</label>
                    <select
                      id="enroll-method"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      value={receivedBy}
                      onChange={(e) => setReceivedBy(e.target.value)}
                    >
                      {COLLECTION_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                    <p className="text-xs text-muted-foreground">
                      The money is recorded as collected. It is Awaiting verification until someone with approval rights verifies it.
                    </p>
                  </div>
                )}

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setEnrollOpen(false)}>Cancel</Button>
                  <Button type="submit" loading={enrollMutation.isPending} disabled={(backdated && !!startReasonProblem(startReason)) || (legacyWaive(planId, branchId) && !!reasonError(startReason)) || tooOldStart(startDateValue, branchTimeZone) || tooFarStart(startDateValue, branchTimeZone)}>
                    <Users className="h-4 w-4 mr-2" />
                    Enroll Member
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
