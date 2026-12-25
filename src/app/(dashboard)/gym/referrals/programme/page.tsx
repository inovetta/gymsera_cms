'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ReferralsShell, SELECT_CLASS } from '@/components/features/referrals/referrals-shell'
import { ErrorState } from '@/components/features/error-state'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { plansApi } from '@/lib/api/plans'
import { isSellablePlan, planChoiceLabel } from '@/lib/plans/plan-choice'
import { useBranchNames } from '@/hooks/use-branch-names'
import { referralsApi, type ProgrammeBody, type ProgrammeRead, type ReferralDiscountType } from '@/lib/api/referrals'
import { referralErrorMessage } from '@/lib/referrals/errors'
import { optionName, optionsOf } from '@/lib/pricing/options'
import { useReferralAccess } from '@/hooks/use-referral-access'
import { useToast } from '@/hooks/use-toast'

const SOURCE_TEXT: Record<string, string> = {
  BRANCH: 'This branch has its own referral programme.',
  BUSINESS: 'This uses the business-wide programme.',
}

const text = (v: number | string | null | undefined) => (v === null || v === undefined ? '' : String(Number(v)))
const optionalInt = (v: string) => v.trim() === '' || (/^\d+$/.test(v.trim()) && Number(v) >= 1)

function ProgrammeForm({ scopeBranchId, read, optionChoices, saving, error, onSave }: {
  scopeBranchId: string
  read: ProgrammeRead
  optionChoices: { id: string; label: string; inactive?: boolean }[]
  saving: boolean
  error: string | null
  onSave: (body: ProgrammeBody) => void
}) {
  const p = read.programme
  const [enabled, setEnabled] = useState(p?.enabled ?? false)
  const [type, setType] = useState<ReferralDiscountType>(p?.defaultDiscount.type ?? 'PERCENT')
  const [value, setValue] = useState(text(p?.defaultDiscount.value))
  const [max, setMax] = useState(text(p?.defaultDiscount.maxDiscountAmount))
  const [total, setTotal] = useState(text(p?.totalLimit))
  const [yearly, setYearly] = useState(text(p?.yearlyLimit))
  const [days, setDays] = useState(text(p?.invitationValidityDays ?? 14))
  const [picked, setPicked] = useState<string[]>(p?.eligiblePricingOptionIds ?? [])

  const valueOk = value.trim() !== '' && Number(value) > 0 && (type !== 'PERCENT' || Number(value) <= 100)
  const maxOk = max.trim() === '' || Number(max) > 0
  const daysOk = /^\d+$/.test(days.trim()) && Number(days) >= 1 && Number(days) <= 90
  const valid = valueOk && maxOk && daysOk && optionalInt(total) && optionalInt(yearly)

  const submit = () => onSave({
    branchId: scopeBranchId || null,
    enabled,
    defaultDiscount: { type, value: Number(value), maxDiscountAmount: max.trim() === '' ? null : Number(max) },
    totalLimit: total.trim() === '' ? null : Number(total),
    yearlyLimit: yearly.trim() === '' ? null : Number(yearly),
    invitationValidityDays: Number(days),
    eligiblePricingOptionIds: picked,
  })
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  // The server says which programme is in force; a branch showing the business-wide one will get its own on save.
  const inheriting = scopeBranchId !== '' && read.effectiveSource === 'BUSINESS'

  return (
    <Card>
      <CardContent className="space-y-5 p-5">
        <p className="text-sm" data-testid="effective-source">
          {read.effectiveSource ? SOURCE_TEXT[read.effectiveSource] ?? '' : 'Referrals are not set up here yet.'}
          {inheriting && ' Saving here gives this branch its own programme.'}
        </p>
        <div className="flex items-center gap-3">
          <Switch id="programme-enabled" checked={enabled} onCheckedChange={setEnabled} aria-label="Referrals switched on" />
          <Label htmlFor="programme-enabled">Referrals are {enabled ? 'on' : 'off'}</Label>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="programme-type">Friend&apos;s discount</Label>
            <select id="programme-type" className={SELECT_CLASS} value={type} onChange={(e) => setType(e.target.value as ReferralDiscountType)}>
              <option value="PERCENT">Percent</option>
              <option value="FIXED_AMOUNT">Fixed amount</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="programme-value">{type === 'PERCENT' ? 'Percent off *' : 'Amount off *'}</Label>
            <Input id="programme-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="programme-max">Most it can take off</Label>
            <Input id="programme-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} placeholder="No cap" />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="programme-total">Total invitations per partner</Label>
            <Input id="programme-total" inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="No limit" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="programme-yearly">Invitations per partner per year</Label>
            <Input id="programme-yearly" inputMode="numeric" value={yearly} onChange={(e) => setYearly(e.target.value)} placeholder="No limit" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="programme-days">Invitation lasts (days)</Label>
            <Input id="programme-days" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
          </div>
        </div>
        <p className="-mt-3 text-xs text-muted-foreground">Pending invitations count toward the limits as soon as they are sent. A limit cannot be set below what a partner has already used.</p>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Plans the discount applies to</legend>
          <p className="text-xs text-muted-foreground">Tick none to include every active individual plan option. Family options never get a referral discount.</p>
          {optionChoices.length === 0 ? <p className="text-sm text-muted-foreground">No active individual options found.</p> : (
            <ul className="grid gap-1 sm:grid-cols-2">
              {optionChoices.map((o) => (
                <li key={o.id}>
                  {/* An inactive option can be taken off, never added. */}
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-primary" checked={picked.includes(o.id)} disabled={!!o.inactive && !picked.includes(o.id)} onChange={() => toggle(o.id)} />{o.label}</label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        {error && <p role="alert" className="text-sm text-destructive" data-testid="programme-error">{error}</p>}
        <Button disabled={!valid} loading={saving} onClick={submit}>Save programme</Button>
      </CardContent>
    </Card>
  )
}

function ProgrammeBodyView() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const access = useReferralAccess()
  const [scope, setScope] = useState('')

  const read = useQuery({
    queryKey: ['referral-programme', access.organizationId, scope],
    queryFn: () => referralsApi.getProgramme(scope || null),
    enabled: access.view,
    retry: false,
  })
  const branchNames = useBranchNames(access.view && access.manage)
  const plans = useQuery({
    queryKey: ['referral-plan-options', access.organizationId, scope],
    queryFn: () => plansApi.getHostPlans(scope || undefined, undefined, { includeInactive: true }),
    enabled: access.view && access.manage,
  })
  const save = useMutation({
    mutationFn: (body: ProgrammeBody) => referralsApi.putProgramme(body),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['referral-programme'] }); toast({ title: 'Programme saved' }) },
  })
  const { reset } = save
  useEffect(() => { reset() }, [scope, reset])

  // Sellable plans offer their active individual options. An option already ticked on a plan or option that is no
  // longer sellable stays in the list, labelled "(inactive)", so the owner can take it off; it is never offered to add.
  const saved = read.data?.data?.programme?.eligiblePricingOptionIds ?? []
  const allPlans = plans.data?.data?.plans ?? []
  const sellablePlans = allPlans.filter(isSellablePlan)
  const optionChoices = allPlans.flatMap((plan) =>
    optionsOf(plan).filter((o) => o.membershipType === 'INDIVIDUAL').flatMap((o) => {
      const live = isSellablePlan(plan) && o.status === 'ACTIVE'
      if (!live && !saved.includes(o.id)) return []
      const label = `${planChoiceLabel(plan, sellablePlans.includes(plan) ? sellablePlans : [...sellablePlans, plan], { branchNames })} · ${optionName(o)}`
      return [{ id: o.id, label: live ? label : `${label} (inactive)`, inactive: !live }]
    }))
  const data = read.data?.data

  return (
    <div className="space-y-4">
      {access.viewBranches.length > 0 && (
        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="programme-scope">Programme for</Label>
          <select id="programme-scope" className={SELECT_CLASS} value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">Whole business</option>
            {access.viewBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
      )}
      {read.error ? (
        <ErrorState error={read.error} what="the referral programme" onRetry={() => read.refetch()} messageOverride={referralErrorMessage(read.error, 'The programme could not be loaded.')} />
      ) : !data ? (
        <Skeleton className="h-72 rounded-lg" />
      ) : access.manage ? (
        <ProgrammeForm
          key={`${scope}|${data.programme?.id ?? 'none'}|${data.effectiveSource}`}
          scopeBranchId={scope}
          read={data}
          optionChoices={optionChoices}
          saving={save.isPending}
          error={save.error ? referralErrorMessage(save.error, 'The programme could not be saved.') : null}
          onSave={(body) => save.mutate(body)}
        />
      ) : (
        <Card><CardContent className="p-5 text-sm" data-testid="programme-readonly">
          {data.programme
            ? `Referrals are ${data.programme.enabled ? 'on' : 'off'}. You can see the programme but not change it.`
            : 'Referrals are not set up here yet.'}
        </CardContent></Card>
      )}
    </div>
  )
}

export default function ReferralProgrammePage() {
  return (
    <ReferralsShell title="Referral programme" description="The discount a partner's friend gets, and how many friends a partner may invite.">
      <ProgrammeBodyView />
    </ReferralsShell>
  )
}
