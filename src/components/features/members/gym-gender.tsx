'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { organizationsApi } from '@/lib/api/organizations'
import { describeRequestError } from '@/lib/api/request-errors'
import { useToast } from '@/hooks/use-toast'
import {
  GENDER_FIELD_LABEL,
  GENDER_RECORD_NOTE,
  GENDER_SUMMARY_NOTE,
  LINKED_ACCOUNT_NOTE,
  NOT_SET_LABEL,
  genderErrorMessage,
  genderForEdit,
  genderLabel,
  toChoice,
  type GenderSummary,
  type GymGenderChoice,
  genderOptionsForScope,
  type GenderScope,
} from '@/lib/members/gym-gender'

/** NEW-426: Gender (Not set / Male / Female), with the note that it is the gym's own record. */
export function GymGenderSelect({
  id,
  value,
  onChange,
  disabled,
  scope,
}: {
  id: string
  value: GymGenderChoice
  onChange: (value: GymGenderChoice) => void
  disabled?: boolean
  scope?: GenderScope
}) {
  return (
    <div className="space-y-1" data-testid="gym-gender-field">
      <label htmlFor={id} className="text-sm font-medium">
        {GENDER_FIELD_LABEL} <span className="text-muted-foreground text-xs">(optional)</span>
      </label>
      <select
        id={id}
        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as GymGenderChoice)}
      >
        <option value="">{NOT_SET_LABEL}</option>
        {genderOptionsForScope(scope).map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <p className="text-xs text-muted-foreground">{GENDER_RECORD_NOTE}</p>
    </div>
  )
}

/** The server's counts. Never worked out from the rows on screen. */
export function GenderSummaryCards({ summary, scope = 'BOTH' }: { summary: GenderSummary; scope?: GenderScope }) {
  const cards = [
    ...(scope !== 'FEMALE_ONLY' ? [{ key: 'male', label: 'Male', value: summary.male }] : []),
    ...(scope !== 'MALE_ONLY' ? [{ key: 'female', label: 'Female', value: summary.female }] : []),
    { key: 'not-set', label: NOT_SET_LABEL, value: summary.notSet },
    { key: 'total', label: 'Total', value: summary.total },
  ]
  return (
    <div className="mb-6 space-y-2" data-testid="gender-summary">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map((c) => (
          <Card key={c.key}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{c.label}</p>
              <p className="text-2xl font-semibold" data-testid={`gender-count-${c.key}`}>{c.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{GENDER_SUMMARY_NOTE}</p>
    </div>
  )
}

interface EditTarget {
  userId: string
  branchId: string
  branchName?: string | null
  memberName?: string | null
  current: unknown
  scope?: GenderScope
  /** The API's `genderManagedByAccount`, only when exactly true. */
  accountManaged?: boolean
}

/** Set, change or clear the gym's record for one member at one branch. */
export function EditGymGenderDialog({ target, onClose }: { target: EditTarget | null; onClose: () => void }) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Edit gender</DialogTitle>
          <DialogDescription>
            {target?.memberName ? `${target.memberName}` : 'This member'}
            {target?.branchName ? ` at ${target.branchName}` : ''}. Now: {genderLabel(target?.current)}.
          </DialogDescription>
        </DialogHeader>
        {target?.accountManaged === true && <p className="text-xs text-muted-foreground" data-testid="linked-account-note">{LINKED_ACCOUNT_NOTE}</p>}
        {target && <EditBody key={`${target.userId}|${target.branchId}`} target={target} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function EditBody({ target, onClose }: { target: EditTarget; onClose: () => void }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [choice, setChoice] = useState<GymGenderChoice>(toChoice(target.current))
  const [error, setError] = useState<string | null>(null)
  const unchanged = choice === toChoice(target.current)

  const save = useMutation({
    mutationFn: () => organizationsApi.updateMemberGender(target.userId, target.branchId, genderForEdit(choice).gymGender),
    onSuccess: () => {
      for (const key of ['gym-members', 'gym-member-gender-summary', 'member-gender-at', 'user-subscriptions', 'staff-subscriptions', 'subscription-detail']) {
        queryClient.invalidateQueries({ queryKey: [key] })
      }
      toast({ title: choice ? `Gender set to ${genderLabel(choice)}` : 'Gender cleared' })
      onClose()
    },
    onError: (err) => setError(genderErrorMessage(err, { genderOnly: true }) ?? describeRequestError(err, 'The gender could not be saved. Try again.')),
  })

  return (
    <div className="space-y-4">
      <GymGenderSelect id="edit-gym-gender" value={choice} scope={target.scope} onChange={(v) => { setChoice(v); setError(null) }} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="button" disabled={unchanged} loading={save.isPending} onClick={() => save.mutate()}>
          Save
        </Button>
      </DialogFooter>
    </div>
  )
}
