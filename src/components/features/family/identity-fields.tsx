'use client'

import { MemberPicker } from '@/components/features/devices/member-picker'
import { SELECT_CLASS } from '@/components/features/family/select-class'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { ContactlessMember, DeskConsent, Identity, Relationship } from '@/lib/api/family'
import { RELATIONSHIPS } from '@/lib/family/view'

export const NOTE_MIN = 10

export interface IdentityState {
  identity: Identity
  userId: string
  userName: string
  fullName: string
  dateOfBirth: string
  gender: '' | 'MALE' | 'FEMALE'
  consent: boolean
  note: string
  relationship: '' | Relationship
}
export const emptyIdentity = (): IdentityState => ({ identity: 'EXISTING_USER', userId: '', userName: '', fullName: '', dateOfBirth: '', gender: '', consent: false, note: '', relationship: '' })

export const identityValid = (s: IdentityState): boolean =>
  !!s.relationship && (s.identity === 'EXISTING_USER' ? !!s.userId : s.fullName.trim().length >= 2 && s.consent && s.note.trim().length >= NOTE_MIN)

/** The contract's identity body: an existing account by id, or a contactless person with NO phone or email and desk consent. */
export function identityBody(s: IdentityState): { identityType: Identity; userId?: string; contactlessMember?: ContactlessMember; deskConsent?: DeskConsent } {
  if (s.identity === 'EXISTING_USER') return { identityType: 'EXISTING_USER', userId: s.userId }
  return {
    identityType: 'CONTACTLESS',
    contactlessMember: { fullName: s.fullName.trim(), ...(s.dateOfBirth ? { dateOfBirth: s.dateOfBirth } : {}), ...(s.gender ? { gender: s.gender } : {}), noContact: true },
    deskConsent: { confirmed: true, note: s.note.trim() },
  }
}

/** Who is being added or brought in: an existing member, or a person with no contact details (needs desk consent). */
export function IdentityFields({ idPrefix, value, onChange }: { idPrefix: string; value: IdentityState; onChange: (s: IdentityState) => void }) {
  const set = (patch: Partial<IdentityState>) => onChange({ ...value, ...patch })
  return (
    <div className="space-y-3">
      <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-type`}>Who</Label>
        <select id={`${idPrefix}-type`} className={SELECT_CLASS} value={value.identity} onChange={(e) => set({ identity: e.target.value as Identity })}>
          <option value="EXISTING_USER">An existing member</option>
          <option value="CONTACTLESS">Someone with no phone or email (at the desk)</option>
        </select></div>
      {value.identity === 'EXISTING_USER' ? (
        <MemberPicker id={`${idPrefix}-member`} value={value.userId} onChange={(id, name) => set({ userId: id, userName: name })} />
      ) : (
        <div className="space-y-3">
          <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-name`}>Full name *</Label><Input id={`${idPrefix}-name`} value={value.fullName} onChange={(e) => set({ fullName: e.target.value })} /></div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-dob`}>Date of birth</Label><Input id={`${idPrefix}-dob`} type="date" value={value.dateOfBirth} onChange={(e) => set({ dateOfBirth: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-gender`}>Gender</Label>
              <select id={`${idPrefix}-gender`} className={SELECT_CLASS} value={value.gender} onChange={(e) => set({ gender: e.target.value as IdentityState['gender'] })}>
                <option value="">Not recorded</option><option value="MALE">Male</option><option value="FEMALE">Female</option>
              </select></div>
          </div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={value.consent} onChange={(e) => set({ consent: e.target.checked })} />
            <span>This person is here at the desk and agrees to be added without a phone or email.</span></label>
          <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-note`}>Consent note * (at least {NOTE_MIN} characters)</Label><Textarea id={`${idPrefix}-note`} rows={2} value={value.note} onChange={(e) => set({ note: e.target.value })} /></div>
        </div>
      )}
      <div className="space-y-1.5"><Label htmlFor={`${idPrefix}-rel`}>Relationship *</Label>
        <select id={`${idPrefix}-rel`} className={SELECT_CLASS} value={value.relationship} onChange={(e) => set({ relationship: e.target.value as IdentityState['relationship'] })}>
          <option value="">Choose</option>
          {RELATIONSHIPS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select></div>
    </div>
  )
}
