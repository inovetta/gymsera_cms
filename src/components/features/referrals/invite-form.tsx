'use client'

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { referralsApi } from '@/lib/api/referrals'
import { referralErrorMessage } from '@/lib/referrals/errors'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * NEW-435: invite a friend by EMAIL ONLY. There is no phone, OTP or SMS here (owner decision R-146);
 * a friend known only by mobile number is handled at the desk. The reply never contains the address
 * and this form clears it as soon as the invitation is sent, so it is never shown back.
 */
export function InviteForm({ partnerId, branchId, onSent }: { partnerId: string; branchId?: string | null; onSent: () => void }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const send = useMutation({
    mutationFn: (address: string) => referralsApi.invite(partnerId, address, branchId),
    onSuccess: () => { setEmail(''); setSent(true); onSent() },
  })
  const valid = EMAIL.test(email.trim())
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => { e.preventDefault(); if (valid) { setSent(false); send.mutate(email.trim()) } }}
      data-testid="invite-form"
    >
      <Label htmlFor="invite-email">Invite a friend by email</Label>
      <div className="flex gap-2">
        <Input id="invite-email" type="email" autoComplete="off" value={email} onChange={(e) => { setEmail(e.target.value); setSent(false) }} placeholder="friend@example.com" />
        <Button type="submit" loading={send.isPending} disabled={!valid}>Send invitation</Button>
      </div>
      <p className="text-xs text-muted-foreground">The friend can use it once they have verified this email address. Friends known only by mobile number are added at the front desk.</p>
      {sent && <p role="status" className="text-sm text-green-700" data-testid="invite-sent">Invitation sent.</p>}
      {send.error && <p role="alert" className="text-sm text-destructive" data-testid="invite-error">{referralErrorMessage(send.error, 'The invitation could not be sent.')}</p>}
    </form>
  )
}
