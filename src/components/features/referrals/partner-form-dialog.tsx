'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ScrollDialog, ScrollDialogBody, ScrollDialogDescription, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle } from '@/components/ui/scroll-dialog'
import { MemberPicker } from '@/components/features/devices/member-picker'
import { SELECT_CLASS } from '@/components/features/referrals/referrals-shell'
import { organizationsApi } from '@/lib/api/organizations'
import type { PartnerCreateBody, PartnerUpdateBody, ReferralDiscountType, ReferralPartner } from '@/lib/api/referrals'

type Who = 'member' | 'user'

const blankToNull = (v: string): number | null => (v.trim() === '' ? null : Number(v))
const isPositiveInt = (v: string) => v.trim() === '' || (/^\d+$/.test(v.trim()) && Number(v) >= 1)

/**
 * Add a referral partner, or edit one (NEW-435 §3). Adding picks exactly one of an existing member or an
 * existing user (found by email). The limits are the partner's own: blank means "use the programme's".
 * The server checks every number again and counts what is already used.
 */
export function PartnerFormDialog({ open, onOpenChange, partner, branches, saving, error, onCreate, onUpdate }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Present: edit this partner. Absent: add one. */
  partner?: ReferralPartner
  branches: { id: string; name: string }[]
  saving?: boolean
  error?: string | null
  onCreate: (body: PartnerCreateBody) => void
  onUpdate: (body: PartnerUpdateBody) => void
}) {
  const editing = !!partner
  const [who, setWho] = useState<Who>('member')
  const [memberId, setMemberId] = useState('')
  const [memberName, setMemberName] = useState('')
  const [email, setEmail] = useState('')
  const [userId, setUserId] = useState('')
  const [userName, setUserName] = useState('')
  const [lookupMsg, setLookupMsg] = useState<string | null>(null)
  const [branchId, setBranchId] = useState('')
  const [override, setOverride] = useState(!!partner?.discountOverride)
  const [type, setType] = useState<ReferralDiscountType>(partner?.discountOverride?.type ?? 'PERCENT')
  const [value, setValue] = useState(partner?.discountOverride ? String(Number(partner.discountOverride.value)) : '')
  const [max, setMax] = useState(partner?.discountOverride?.maxDiscountAmount != null ? String(Number(partner.discountOverride.maxDiscountAmount)) : '')
  const [totalLimit, setTotalLimit] = useState(partner?.totalLimit != null ? String(partner.totalLimit) : '')
  const [yearlyLimit, setYearlyLimit] = useState(partner?.yearlyLimit != null ? String(partner.yearlyLimit) : '')
  const [validUntil, setValidUntil] = useState(partner?.validUntil?.slice(0, 10) ?? '')
  const [notes, setNotes] = useState(partner?.notes ?? '')

  const lookup = async () => {
    setLookupMsg(null); setUserId(''); setUserName('')
    try {
      const res = await organizationsApi.searchMember(email.trim())
      const user = res.data?.user
      if (user) { setUserId(user.id); setUserName(user.fullName ?? user.email ?? 'User') } else setLookupMsg('No user with that email was found.')
    } catch {
      setLookupMsg('The user could not be looked up. Try again.')
    }
  }

  const valueOk = !override || (value.trim() !== '' && Number(value) > 0 && (type !== 'PERCENT' || Number(value) <= 100))
  const maxOk = !override || max.trim() === '' || Number(max) > 0
  const chosen = editing || (who === 'member' ? !!memberId : !!userId)
  const valid = chosen && valueOk && maxOk && isPositiveInt(totalLimit) && isPositiveInt(yearlyLimit)

  const submit = () => {
    const discountOverride = override ? { type, value: Number(value), ...(max.trim() !== '' ? { maxDiscountAmount: Number(max) } : {}) } : null
    const shared = { totalLimit: blankToNull(totalLimit), yearlyLimit: blankToNull(yearlyLimit), validUntil: validUntil || null, notes: notes.trim() || null }
    if (editing) onUpdate({ ...shared, discountOverride })
    else onCreate({ ...(who === 'member' ? { memberId } : { userId }), branchId: branchId || null, ...shared, ...(discountOverride ? { discountOverride } : {}) })
  }

  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="lg">
      <ScrollDialogHeader>
        <ScrollDialogTitle>{editing ? 'Edit partner' : 'Add a referral partner'}</ScrollDialogTitle>
        <ScrollDialogDescription>
          {editing ? 'Change this partner’s discount, limits and dates. Limits cannot go below what is already used.' : 'A partner invites friends and, when they join, the friend gets a discount.'}
        </ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-4">
        {!editing && (
          <>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Who is the partner? *</legend>
              <div className="flex gap-4 text-sm">
                <label className="flex items-center gap-2"><input type="radio" name="who" className="accent-primary" checked={who === 'member'} onChange={() => setWho('member')} /> An existing member</label>
                <label className="flex items-center gap-2"><input type="radio" name="who" className="accent-primary" checked={who === 'user'} onChange={() => setWho('user')} /> A user, found by email</label>
              </div>
            </fieldset>
            {who === 'member' ? (
              <>
                <MemberPicker id="partner-member-search" value={memberId} onChange={(id, name) => { setMemberId(id); setMemberName(name) }} />
                {memberId && <p className="text-xs text-muted-foreground" data-testid="partner-chosen">Selected: {memberName}</p>}
              </>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="partner-user-email">User&apos;s email</Label>
                <div className="flex gap-2">
                  <Input id="partner-user-email" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setUserId('') }} />
                  <Button type="button" variant="outline" disabled={!email.trim()} onClick={lookup}>Find</Button>
                </div>
                {lookupMsg && <p role="alert" className="text-sm text-destructive">{lookupMsg}</p>}
                {userId && <p className="text-xs text-muted-foreground" data-testid="partner-chosen">Selected: {userName}</p>}
              </div>
            )}
            {branches.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="partner-branch">Branch</Label>
                <select id="partner-branch" className={SELECT_CLASS} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  <option value="">All branches (business-wide)</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            )}
          </>
        )}

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-primary" checked={override} onChange={(e) => setOverride(e.target.checked)} />
          Give this partner&apos;s friends a different discount than the programme&apos;s
        </label>
        {override && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="partner-type">Discount type</Label>
              <select id="partner-type" className={SELECT_CLASS} value={type} onChange={(e) => setType(e.target.value as ReferralDiscountType)}>
                <option value="PERCENT">Percent</option>
                <option value="FIXED_AMOUNT">Fixed amount</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="partner-value">{type === 'PERCENT' ? 'Percent off *' : 'Amount off *'}</Label>
              <Input id="partner-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="partner-max">Most it can take off</Label>
              <Input id="partner-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} placeholder="No cap" />
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="partner-total">Total invitations allowed</Label>
            <Input id="partner-total" inputMode="numeric" value={totalLimit} onChange={(e) => setTotalLimit(e.target.value)} placeholder="Programme default" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="partner-yearly">Invitations allowed per year</Label>
            <Input id="partner-yearly" inputMode="numeric" value={yearlyLimit} onChange={(e) => setYearlyLimit(e.target.value)} placeholder="Programme default" />
          </div>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">Pending invitations count toward these limits, along with those that are joining or joined.</p>
        <div className="space-y-1.5">
          <Label htmlFor="partner-until">Valid until</Label>
          <Input id="partner-until" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="partner-notes">Private notes</Label>
          <Textarea id="partner-notes" rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {error && <p role="alert" className="text-sm text-destructive" data-testid="partner-form-error">{error}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button type="button" loading={saving} disabled={!valid} onClick={submit}>{editing ? 'Save changes' : 'Add partner'}</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
