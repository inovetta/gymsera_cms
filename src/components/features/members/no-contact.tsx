'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { usersApi } from '@/lib/api/users'
import {
  NO_CONTACT_LABEL,
  claimIssueErrorMessage,
  claimStateLabel,
  type ClaimDelivery,
  type ClaimIssued,
} from '@/lib/members/no-contact'

/** NEW-424: the badge shown wherever a no-contact member's email would be. */
export function NoContactBadge({ className }: { className?: string }) {
  return (
    <Badge variant="outline" className={className ?? 'text-xs'} data-testid="no-contact-badge">
      {NO_CONTACT_LABEL}
    </Badge>
  )
}

/** The email line of a person: the address, or the badge for a no-contact member, or nothing. */
export function MemberEmailLine({ person, className = 'text-xs text-muted-foreground' }: {
  person?: { email?: string | null; noContact?: boolean } | null
  className?: string
}) {
  if (!person) return null
  if (person.noContact === true) return <p className={className}><NoContactBadge /></p>
  return person.email ? <p className={className}>{person.email}</p> : null
}

/** Staff-facing state of a claim, when the server reports one. */
export function ClaimState({ person }: { person: unknown }) {
  const label = claimStateLabel(person)
  if (!label) return null
  return <p className="text-xs text-muted-foreground" data-testid="contact-claim-state">{label}</p>
}

/**
 * "Add contact and give access": staff enter the real email and choose how the member gets the code.
 * The member then signs in to an account with that email and enters it in the app. A printed code is
 * held in this component only until the dialog closes: never stored, logged or shown again.
 */
export function AddContactDialog({ userId, memberName, open, onClose }: {
  userId: string
  memberName: string
  open: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [delivery, setDelivery] = useState<ClaimDelivery>('EMAIL')
  const [issued, setIssued] = useState<ClaimIssued | null>(null)
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setEmail('')
    setDelivery('EMAIL')
    setIssued(null)
    setError(null)
    onClose()
  }

  const issue = useMutation({
    mutationFn: () => usersApi.addMemberContact(userId, { email: email.trim(), delivery }),
    onSuccess: (res) => {
      setError(null)
      setIssued(res.data ?? {})
      queryClient.invalidateQueries({ queryKey: ['user', userId] })
      queryClient.invalidateQueries({ queryKey: ['gym-members'] })
    },
    onError: (err) => setError(claimIssueErrorMessage(err)),
  })

  const print = () => {
    document.body.classList.add('printing-receipt')
    window.print()
    document.body.classList.remove('printing-receipt')
  }

  const emailOk = /^\S+@\S+\.\S+$/.test(email.trim())

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add contact and give access</DialogTitle>
          <DialogDescription>
            {memberName} keeps their history, package and fingerprint. They sign in to an account with this email and enter the code to take over the membership.
          </DialogDescription>
        </DialogHeader>

        {!issued && (
          <div className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="claim-email" className="text-sm font-medium">Real email address *</label>
              <Input id="claim-email" type="email" autoComplete="off" placeholder="member@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">How does the member get the code?</legend>
              <label className="flex items-start gap-2 text-sm">
                <input type="radio" name="claim-delivery" checked={delivery === 'EMAIL'} onChange={() => setDelivery('EMAIL')} />
                <span>Send the code to the email</span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input type="radio" name="claim-delivery" checked={delivery === 'PRINTED'} onChange={() => setDelivery('PRINTED')} />
                <span>Print a one-time code for the member to enter in the app</span>
              </label>
            </fieldset>
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          </div>
        )}

        {issued && issued.delivery !== 'PRINTED' && (
          <p className="text-sm" role="status" data-testid="claim-sent">
            The code was sent to the email address. It works for 15 minutes.
          </p>
        )}

        {issued && issued.delivery === 'PRINTED' && issued.claimCode && (
          <div data-receipt data-testid="claim-print" className="space-y-2 text-center">
            <p className="text-sm font-medium">Claim code for {memberName}</p>
            <p className="font-mono text-3xl tracking-widest" data-testid="claim-code">{issued.claimCode}</p>
            <p className="text-xs text-muted-foreground">
              Sign in to the GymsEra app with {email.trim()} and enter this code. It works once, for 15 minutes. Staff cannot see it again.
            </p>
          </div>
        )}

        {issued && issued.delivery === 'PRINTED' && !issued.claimCode && (
          <p className="text-sm text-destructive" role="alert">The code was created but not returned. Close this and create a new one.</p>
        )}

        <DialogFooter>
          {!issued && (
            <>
              <Button variant="outline" onClick={close}>Cancel</Button>
              <Button onClick={() => issue.mutate()} disabled={!emailOk || issue.isPending}>
                {delivery === 'PRINTED' ? 'Create printed code' : 'Send code'}
              </Button>
            </>
          )}
          {issued && (
            <>
              {issued.delivery === 'PRINTED' && issued.claimCode && <Button variant="outline" onClick={print}>Print</Button>}
              <Button onClick={close}>Done</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
