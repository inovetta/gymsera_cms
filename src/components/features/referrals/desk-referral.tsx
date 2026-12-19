'use client'

import { useQuery } from '@tanstack/react-query'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SELECT_CLASS } from '@/components/features/referrals/referrals-shell'
import { referralsApi } from '@/lib/api/referrals'
import { REFERRAL_REASON_MAX, REFERRAL_REASON_MIN, validReason } from '@/lib/referrals/errors'
import { partnerLabel } from '@/lib/referrals/view'

/** What staff entered: both fields travel together to POST /host/subscriptions/quote, or neither does. */
export interface DeskReferral { partnerId: string; reason: string }

/** The two fields are sent only when a partner is picked AND the reason is long enough. */
export const deskReferralBody = (value: { partnerId: string; reason: string }): { referralPartnerId: string; referralReason: string } | null =>
  value.partnerId && validReason(value.reason) ? { referralPartnerId: value.partnerId, referralReason: value.reason.trim() } : null

/**
 * NEW-435 desk attach: a Referral partner picker and a required Reason, shown by the caller only to
 * staff who hold `referrals.attach` at the branch. Mobile-number referrals are handled here, at the
 * desk: there is no phone invitation anywhere else. The partner list is the server's (active partners
 * the person may see); a branch outside their scope simply answers 404 and the picker stays empty.
 */
export function DeskReferralFields({ branchId, organizationId, value, onChange, error }: {
  branchId: string
  organizationId: string | null
  value: { partnerId: string; reason: string }
  onChange: (next: { partnerId: string; reason: string }) => void
  error?: string | null
}) {
  const partners = useQuery({
    queryKey: ['referral-desk-partners', organizationId, branchId],
    queryFn: () => referralsApi.listPartners({ branchId, status: 'ACTIVE', limit: 100 }),
    retry: false,
  })
  const list = partners.data?.data?.partners ?? []
  const short = value.partnerId !== '' && value.reason.trim().length < REFERRAL_REASON_MIN

  return (
    <div className="space-y-2 rounded-md border p-3" data-testid="desk-referral">
      <div className="space-y-1.5">
        <Label htmlFor="desk-referral-partner">Referral partner</Label>
        <select
          id="desk-referral-partner"
          className={SELECT_CLASS}
          value={value.partnerId}
          onChange={(e) => onChange({ partnerId: e.target.value, reason: e.target.value ? value.reason : '' })}
        >
          <option value="">No referral partner</option>
          {list.map((p) => <option key={p.id} value={p.id}>{partnerLabel(p)}</option>)}
        </select>
        {partners.isError && <p role="alert" className="text-xs text-destructive">The partners could not be loaded. You can still add the member without a referral.</p>}
      </div>
      {value.partnerId && (
        <div className="space-y-1.5">
          <Label htmlFor="desk-referral-reason">Reason for the referral *</Label>
          <Textarea id="desk-referral-reason" rows={2} maxLength={REFERRAL_REASON_MAX} value={value.reason} onChange={(e) => onChange({ ...value, reason: e.target.value })} aria-describedby="desk-referral-hint" />
          <p id="desk-referral-hint" className={`text-xs ${short ? 'text-destructive' : 'text-muted-foreground'}`}>
            At least {REFERRAL_REASON_MIN} characters, for example how the friend was referred. It is kept in the audit trail, not shown to the member. The discount is worked out by the server; it appears in the price below.
          </p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive" data-testid="desk-referral-error">{error}</p>}
    </div>
  )
}
