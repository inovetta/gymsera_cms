'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { ChangeFlow } from '@/components/features/family/change-flow'
import { IdentityFields, emptyIdentity, identityBody, identityValid } from '@/components/features/family/identity-fields'
import { FamilyQuoteView } from '@/components/features/family/quote-view'
import { SELECT_CLASS } from '@/components/features/family/select-class'
import { ReasonDialog } from '@/components/features/pricing/reason-dialog'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ScrollDialog, ScrollDialogBody, ScrollDialogDescription, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle } from '@/components/ui/scroll-dialog'
import { outcomeOf, type ActionOutcome } from '@/lib/family/outcome'
import { newIdempotencyKey } from '@/lib/api/idempotency'
import { MEMBER_CODE } from '@/components/features/family/identity-fields'
import { familyApi, type FamilyMemberRow, type FamilyQuote, type CompleteDeskIdentityResult, type FamilySummary, type Relationship } from '@/lib/api/family'
import { serverCode } from '@/lib/api/request-errors'
import { actionsApi, routeFor } from '@/lib/pricing/approval-tier'
import { familyErrorMessage, isFamilyRequote } from '@/lib/family/errors'
import { REASON_MIN } from '@/lib/family/view'
import { useFamilyOptions } from '@/hooks/use-family-options'
import { formatCurrency } from '@/lib/utils'

export type Outcome = ActionOutcome

/** Places that can take a new person now: an accepted invitation (existing account) or desk consent (no contact details). */
const READY_STATE = { EXISTING_USER: 'ACCEPTED', CONTACTLESS: 'DESK_CONSENTED' } as const
const GONE = new Set(['REMOVED', 'REPLACED', 'DECLINED', 'EXPIRED'])

/** Add to an ACTIVE family (c51fa82): pick the ready place, price it, then apply (direct) or send for approval (request), as the quote says. */
export function AddMemberDialog({ family, members, onClose, onDone }: { family: FamilySummary; members: FamilyMemberRow[]; onClose: () => void; onDone: (o: Outcome) => void }) {
  const [who, setWho] = useState(emptyIdentity())
  const [slot, setSlot] = useState('')
  const ready = members.filter((m) => m.state === READY_STATE[who.identity] && m.slotNumber)
  const slotNumber = Number(slot || ready[0]?.slotNumber || 0)
  const body = () => {
    const { identityType, email, contactlessMember, deskConsent } = identityBody(who)
    return { identityType, slotNumber, relationship: who.relationship as Relationship, ...(email ? { email } : {}), ...(contactlessMember ? { contactlessMember } : {}), ...(deskConsent ? { deskConsent } : {}) }
  }
  return (
    <ChangeFlow title="Add a member" description="The price for the rest of the term is worked out first. Nothing is added until you confirm."
      inputsValid={identityValid(who) && slotNumber >= 2} confirmLabel="Add to family" onClose={onClose} onDone={onDone}
      fetchPreview={async () => (await familyApi.addQuote(family.id, body())).data}
      apply={(p, key) => {
        const quoteId = p.quoteId as string
        // The quote's own answer decides: apply goes straight in, request goes for approval.
        if (p.allowedActions?.apply?.allowed === false && p.allowedActions?.request?.allowed) return familyApi.requestAdd(family.branchId, quoteId, key)
        return familyApi.add(family.id, { quoteId, idempotencyKey: key })
      }}>
      <IdentityFields idPrefix="add" value={who} onChange={(next) => { if (next.identity !== who.identity) setSlot(''); setWho(next) }} />
      <div className="space-y-1.5"><Label htmlFor="add-slot">Place *</Label>
        <Input id="add-slot" type="number" min={2} value={slot || (ready[0]?.slotNumber ?? '')} onChange={(e) => setSlot(e.target.value)} />
        <p className="text-xs text-muted-foreground" data-testid="add-slot-hint">
          {ready.length > 0 ? `Ready to add: place ${ready.map((m) => m.slotNumber).join(', ')}.` : who.identity === 'EXISTING_USER'
            ? 'No place has an accepted invitation yet. The person accepts the invitation first.'
            : 'No place has desk consent yet. Prepare a desk member first.'}
        </p></div>
    </ChangeFlow>
  )
}

/** Reception prepares a place for someone with no phone or email (c51fa82): desk consent is recorded now, the price comes when they are added. */
export function PrepareDeskMemberDialog({ family, members, onClose, onDone, onStale }: { family: FamilySummary; members: FamilyMemberRow[]; onClose: () => void; onDone: (o: Outcome) => void; onStale?: () => void }) {
  const [who, setWho] = useState({ ...emptyIdentity(), identity: 'CONTACTLESS' as const })
  const used = new Set(members.filter((m) => !GONE.has(m.state)).map((m) => m.slotNumber))
  let firstFree = 2
  while (used.has(firstFree)) firstFree += 1
  const [slot, setSlot] = useState('')
  const slotNumber = Number(slot || firstFree)
  const tiers = useQuery({ queryKey: ['family-tier', family.branchId], queryFn: () => actionsApi.available(family.branchId), staleTime: 60_000, retry: false })
  const direct = tiers.data?.data?.actions?.find((a) => a.actionKey === 'members.create')?.tier === 'DIRECT'
  const attempt = useRef<string | null>(null)
  const prepare = useMutation({
    mutationFn: async (): Promise<Outcome> => {
      const { contactlessMember, deskConsent } = identityBody(who)
      const body = { slotNumber, relationship: who.relationship as Relationship, contactlessMember: contactlessMember!, deskConsent: deskConsent! }
      // The direct route has no idempotency key: a repeat answers 409 family_slot_occupied. The request tier does take one.
      if (direct) { await familyApi.contactless(family.id, body); return { pending: false } }
      attempt.current = attempt.current ?? newIdempotencyKey()
      return outcomeOf(await familyApi.requestContactless(family.branchId, family.id, body, attempt.current))
    },
    onSuccess: (o) => { attempt.current = null; onDone(o) },
    // Already taken (a repeat, or someone else): nothing was created, so reload the roster and say so.
    onError: (err) => { if (serverCode(err) === 'family_slot_occupied') onStale?.() },
  })
  return (
    <ScrollDialog open onOpenChange={(o) => !o && onClose()} size="md">
      <ScrollDialogHeader><ScrollDialogTitle>Prepare a desk member</ScrollDialogTitle>
        <ScrollDialogDescription>For someone with no phone or email who is here at the desk. This saves their consent and holds the place; they are added, and priced, in the next step.</ScrollDialogDescription></ScrollDialogHeader>
      <ScrollDialogBody className="space-y-3">
        <IdentityFields idPrefix="prepare" value={who} onChange={(next) => setWho({ ...next, identity: 'CONTACTLESS' })} hideIdentityType />
        <div className="space-y-1.5"><Label htmlFor="prepare-slot">Place *</Label>
          <Input id="prepare-slot" type="number" min={2} value={slot || firstFree} onChange={(e) => setSlot(e.target.value)} /></div>
        {prepare.error && <p role="alert" className="text-sm text-destructive" data-testid="prepare-error">{familyErrorMessage(prepare.error, 'The place could not be prepared.')}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button loading={prepare.isPending} disabled={!identityValid(who) || slotNumber < 2 || tiers.isLoading} onClick={() => prepare.mutate()}>Save consent</Button></ScrollDialogFooter>
    </ScrollDialog>
  )
}

export function RemoveMemberDialog({ family, member, onClose, onDone }: { family: FamilySummary; member: FamilyMemberRow; onClose: () => void; onDone: (o: Outcome) => void }) {
  return (
    <ChangeFlow title={`Remove ${member.displayName ?? 'this member'}`} description="Only this person's membership is cancelled. The family payment stays; no refund is made here."
      inputsValid autoPreview needsReason confirmLabel="Remove from family" onClose={onClose} onDone={onDone}
      fetchPreview={async () => (await familyApi.removePreview(family.id, member.familyMemberId)).data}
      apply={(_p, key, reason) => familyApi.remove(family.id, member.familyMemberId, { reason, idempotencyKey: key })} />
  )
}

export function ReplaceMemberDialog({ family, member, onClose, onDone }: { family: FamilySummary; member: FamilyMemberRow; onClose: () => void; onDone: (o: Outcome) => void }) {
  const [who, setWho] = useState(emptyIdentity())
  return (
    <ChangeFlow title={`Replace ${member.displayName ?? 'this member'}`} description="The new person gets a membership for the rest of the term. The old one stays active until the payment, if any, is verified."
      inputsValid={identityValid(who, true)} needsReason confirmLabel="Replace" onClose={onClose} onDone={onDone}
      fetchPreview={async () => (await familyApi.replacePreview(family.id, member.familyMemberId, { replacement: identityBody(who, true), relationship: who.relationship as Relationship })).data}
      apply={(p, key, reason) => {
        const quoteId = p.quoteId as string
        if (p.allowedActions?.apply?.allowed === false && p.allowedActions?.request?.allowed) return familyApi.requestReplace(family.branchId, quoteId, reason, key)
        return familyApi.replace(family.id, member.familyMemberId, { quoteId, reason, idempotencyKey: key })
      }}>
      <IdentityFields idPrefix="replace" value={who} onChange={setWho} byCode />
    </ChangeFlow>
  )
}

export function FreezeDialog({ family, member, onClose, onDone }: { family: FamilySummary; member: FamilyMemberRow; onClose: () => void; onDone: (o: Outcome) => void }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const tiers = useQuery({ queryKey: ['family-tier', family.branchId], queryFn: () => actionsApi.available(family.branchId), staleTime: 60_000, retry: false })
  const direct = tiers.data?.data?.actions?.find((a) => a.actionKey === 'subscriptions.pause')?.tier === 'DIRECT'
  const attempt = useRef<string | null>(null)
  const freeze = useMutation({
    mutationFn: () => {
      const body = { freezeFrom: from, freezeTo: to, reason: reason.trim() }
      if (direct) return familyApi.freeze(family.id, member.familyMemberId, body)
      attempt.current = attempt.current ?? newIdempotencyKey()
      return familyApi.requestFreeze(family.branchId, { subscriptionId: member.memberSubscriptionId as string, familySubscriptionId: family.id, familyMemberId: member.familyMemberId, ...body }, attempt.current)
    },
    onSuccess: (res) => { attempt.current = null; onDone(outcomeOf(res)) },
  })
  const ok = !!from && !!to && to >= from && reason.trim().length >= REASON_MIN && !tiers.isLoading && (direct || !!member.memberSubscriptionId)
  return (
    <ScrollDialog open onOpenChange={(o) => !o && onClose()} size="sm">
      <ScrollDialogHeader><ScrollDialogTitle>Freeze {member.displayName ?? 'this member'}</ScrollDialogTitle>
        <ScrollDialogDescription>Only this person&apos;s membership is frozen. Their freeze allowance and the approval rules are the usual ones.</ScrollDialogDescription></ScrollDialogHeader>
      <ScrollDialogBody className="space-y-3">
        <div className="space-y-1.5"><Label htmlFor="freeze-from">From *</Label><Input id="freeze-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="freeze-to">To *</Label><Input id="freeze-to" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="freeze-reason">Reason * (at least {REASON_MIN} characters)</Label><Textarea id="freeze-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        {freeze.error && <p role="alert" className="text-sm text-destructive" data-testid="freeze-error">{familyErrorMessage(freeze.error, 'The freeze could not be made.')}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={freeze.isPending} disabled={!ok} onClick={() => freeze.mutate()}>Freeze</Button></ScrollDialogFooter>
    </ScrollDialog>
  )
}

/** The card to print for one person. Everything on it comes from the server. There is no QR: check-in codes are short-lived and single-use, so they are never printed. */
export function PrintCardDialog({ family, member, onClose }: { family: FamilySummary; member: FamilyMemberRow; onClose: () => void }) {
  const card = useQuery({ queryKey: ['family-card', family.id, member.familyMemberId], queryFn: () => familyApi.printCard(family.id, member.familyMemberId), retry: false, gcTime: 0, staleTime: 0 })
  const c = card.data?.data
  return (
    <ScrollDialog open onOpenChange={(o) => !o && onClose()} size="sm">
      <ScrollDialogHeader><ScrollDialogTitle>Membership card</ScrollDialogTitle><ScrollDialogDescription>One card for one person. It only opens the door for them.</ScrollDialogDescription></ScrollDialogHeader>
      <ScrollDialogBody className="space-y-3">
        {card.isLoading && <p className="text-sm text-muted-foreground">Loading the card…</p>}
        {card.error && <p role="alert" className="text-sm text-destructive" data-testid="card-error">{familyErrorMessage(card.error, 'The card could not be loaded.')}</p>}
        {c && (
          <div className="rounded-md border p-4 text-center print:border-0" data-testid="print-card">
            <p className="text-lg font-semibold" data-testid="card-name">{c.memberName}</p>
            <p className="text-sm text-muted-foreground">{c.planName}{c.branchName ? ` · ${c.branchName}` : ''}</p>
            {c.deskCode && <p className="my-4 font-mono text-2xl tracking-widest" data-testid="card-desk-code">{c.deskCode}</p>}
            {c.validUntil && <p className="text-xs text-muted-foreground">Valid until {c.validUntil}</p>}
          </div>
        )}
      </ScrollDialogBody>
      <ScrollDialogFooter><Button variant="outline" onClick={onClose}>Close</Button><Button disabled={!c} onClick={() => window.print()}><Printer className="mr-1 h-4 w-4" />Print</Button></ScrollDialogFooter>
    </ScrollDialog>
  )
}

/** Renew: quote for the whole family, one total, then apply (direct tier) or send for approval (request tier). */
export function RenewDialog({ family, onClose, onDone }: { family: FamilySummary; onClose: () => void; onDone: (o: Outcome) => void }) {
  const { options } = useFamilyOptions(family.branchId)
  const tiers = useQuery({ queryKey: ['family-tier', family.branchId], queryFn: () => actionsApi.available(family.branchId), staleTime: 60_000, retry: false })
  const [optionId, setOptionId] = useState(family.pricingOptionId ?? '')
  const [quote, setQuote] = useState<FamilyQuote | null>(null)
  const attempt = useRef<{ quote: string; key: string } | null>(null)
  const route = routeFor('renew', tiers.data?.data)
  const quoteIt = useMutation({ mutationFn: () => familyApi.renewQuote(family.id, optionId), onSuccess: (r) => setQuote(r.data ?? null), onError: () => setQuote(null) })
  const confirm = useMutation({
    mutationFn: async () => {
      const q = quote as FamilyQuote
      if (!attempt.current || attempt.current.quote !== q.quoteId) attempt.current = { quote: q.quoteId, key: newIdempotencyKey() }
      const key = attempt.current.key
      if (route === 'direct') return familyApi.renew(family.id, { quoteId: q.quoteId, idempotencyKey: key })
      return familyApi.requestRenew(family.branchId, { subscriptionId: family.primarySubscriptionId as string, familySubscriptionId: family.id, quoteId: q.quoteId }, key)
    },
    onSuccess: (res) => { attempt.current = null; onDone(outcomeOf(res)) },
    onError: (err) => { if (isFamilyRequote(err)) { attempt.current = null; quoteIt.mutate() } },
  })
  const cannotRequest = route === 'approval' && !family.primarySubscriptionId
  return (
    <ScrollDialog open onOpenChange={(o) => !o && onClose()} size="md">
      <ScrollDialogHeader><ScrollDialogTitle>Renew the family</ScrollDialogTitle><ScrollDialogDescription>One price for the whole family, one payment.</ScrollDialogDescription></ScrollDialogHeader>
      <ScrollDialogBody className="space-y-4">
        {!quote && (
          <div className="space-y-1.5"><Label htmlFor="renew-option">Pricing option *</Label>
            <select id="renew-option" className={SELECT_CLASS} value={optionId} onChange={(e) => setOptionId(e.target.value)}>
              <option value="">Choose an option</option>
              {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select></div>
        )}
        {quote && <FamilyQuoteView quote={quote} />}
        {quote && route === 'approval' && <p className="text-sm text-muted-foreground" data-testid="approval-note">Your role sends this for approval. Nothing changes until someone approves it.</p>}
        {quoteIt.error && <p role="alert" className="text-sm text-destructive" data-testid="renew-quote-error">{familyErrorMessage(quoteIt.error, 'The price could not be worked out.')}</p>}
        {confirm.error && <p role="alert" className="text-sm text-destructive" data-testid="renew-error">{familyErrorMessage(confirm.error, 'The renewal could not be made.')}</p>}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        {quote ? <Button loading={confirm.isPending} disabled={route === 'off' || cannotRequest} onClick={() => confirm.mutate()}>{route === 'approval' ? 'Send for approval' : 'Renew'}</Button>
          : <Button loading={quoteIt.isPending} disabled={!optionId} onClick={() => quoteIt.mutate()}>Show price</Button>}
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}

export function CancelFamilyDialog({ family, onClose, onDone }: { family: FamilySummary; onClose: () => void; onDone: (o: Outcome) => void }) {
  const cancel = useMutation({ mutationFn: (reason: string) => familyApi.cancel(family.id, { reason }), onSuccess: (res) => { onDone(outcomeOf(res)) } })
  return (
    <ReasonDialog open onOpenChange={(o) => !o && onClose()} title="Cancel this family?"
      description="The payer's membership and every member's membership stop. Money already collected is kept and no refund is made automatically: check the refund quote and refund from Payments."
      confirmLabel="Cancel family" pending={cancel.isPending} minLength={REASON_MIN}
      error={cancel.error ? familyErrorMessage(cancel.error, 'The family could not be cancelled.') : null}
      onConfirm={(reason) => cancel.mutate(reason)} />
  )
}

export function RefundQuoteDialog({ family, onClose }: { family: FamilySummary; onClose: () => void }) {
  const q = useQuery({ queryKey: ['family-refund-quote', family.id], queryFn: () => familyApi.refundQuote(family.id), retry: false })
  const r = q.data?.data
  const money = (v: number | string | undefined) => (v === undefined ? '—' : formatCurrency(Number(v), r?.currency))
  return (
    <ScrollDialog open onOpenChange={(o) => !o && onClose()} size="sm">
      <ScrollDialogHeader><ScrollDialogTitle>Refund quote</ScrollDialogTitle><ScrollDialogDescription>For the family&apos;s one payment. The refund itself is made from Payments.</ScrollDialogDescription></ScrollDialogHeader>
      <ScrollDialogBody className="space-y-2 text-sm">
        {q.isLoading && <p className="text-muted-foreground">Loading…</p>}
        {q.error && <p role="alert" className="text-destructive" data-testid="refund-error">{familyErrorMessage(q.error, 'The refund quote could not be loaded.')}</p>}
        {r && (
          <dl className="space-y-1" data-testid="refund-quote">
            <div className="flex justify-between"><dt>Refund allowed</dt><dd>{r.eligible ? 'Yes' : 'No'}</dd></div>
            {!r.eligible && r.reason && <p className="text-muted-foreground" data-testid="refund-reason">{r.reason}</p>}
            <div className="flex justify-between"><dt>Paid</dt><dd>{money(r.paymentAmount)}</dd></div>
            <div className="flex justify-between"><dt>Still refundable</dt><dd>{money(r.remainingRefundable)}</dd></div>
            <div className="flex justify-between"><dt>Suggested by policy</dt><dd data-testid="refund-suggested">{money(r.suggestedAmount)}</dd></div>
            {r.windowEndsAt && <div className="flex justify-between"><dt>Window ends</dt><dd>{r.windowEndsAt}</dd></div>}
          </dl>
        )}
      </ScrollDialogBody>
      <ScrollDialogFooter><Button variant="outline" onClick={onClose}>Close</Button>
        {r?.paymentId && <Link href="/gym/payments" className={buttonVariants()}>Go to Payments</Link>}</ScrollDialogFooter>
    </ScrollDialog>
  )
}

/** What staff confirm before a desk member is linked. Only its version is sent; the server stores the hash of that version. */
export const DESK_CONSENT_TEXT_VERSION = 'family-desk-consent-v1'

/** Link a prepared desk place to the person's contactless identity by the code printed on their card (ec1c03c). */
export function CompleteDeskIdentityDialog({ family, member, onClose, onDone }: { family: FamilySummary; member: FamilyMemberRow; onClose: () => void; onDone: (o: Outcome) => void }) {
  const [code, setCode] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [evidence, setEvidence] = useState('')
  const [fingerprint, setFingerprint] = useState(false)
  const [done, setDone] = useState<CompleteDeskIdentityResult | null>(null)
  const complete = useMutation({
    mutationFn: async () => (await familyApi.completeDeskIdentity(family.id, member.familyMemberId, {
      identity: { memberCode: code.trim() },
      deskConsent: { method: 'IN_PERSON', scope: 'FAMILY_MEMBERSHIP', textVersion: DESK_CONSENT_TEXT_VERSION, ...(evidence.trim() ? { evidenceReference: evidence.trim() } : {}) },
      fingerprintEnrollmentRequested: fingerprint,
    })).data,
    onSuccess: (r) => setDone(r ?? null),
  })
  const ok = MEMBER_CODE.test(code.trim()) && agreed && evidence.trim().length <= 191
  return (
    <ScrollDialog open onOpenChange={(o) => !o && onClose()} size="sm">
      <ScrollDialogHeader><ScrollDialogTitle>Finish desk details for {member.displayName ?? 'this member'}</ScrollDialogTitle>
        <ScrollDialogDescription>Links this place to the person&apos;s account without a phone or email, using the code printed on their card.</ScrollDialogDescription></ScrollDialogHeader>
      <ScrollDialogBody className="space-y-3">
        {done ? (
          <div className="space-y-2 text-sm" data-testid="desk-identity-done">
            <p>{done.replayed ? 'Already linked. Nothing was changed.' : 'The place is linked and desk consent is recorded.'}</p>
            {done.fingerprintEnrollment?.requested && <p className="text-muted-foreground" data-testid="fingerprint-note">Fingerprint enrolment was noted, but nothing was enrolled. Record their biometric consent and enrol the finger from Devices.</p>}
          </div>
        ) : (
          <>
            <div className="space-y-1.5"><Label htmlFor="cdi-code">Member code *</Label><Input id="cdi-code" placeholder="M-123456" value={code} onChange={(e) => setCode(e.target.value)} /></div>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>This person is here in person and agrees to be part of this family membership.</span></label>
            <div className="space-y-1.5"><Label htmlFor="cdi-evidence">Reference (optional)</Label><Input id="cdi-evidence" maxLength={191} value={evidence} onChange={(e) => setEvidence(e.target.value)} /></div>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={fingerprint} onChange={(e) => setFingerprint(e.target.checked)} />
              <span>They want to enrol a fingerprint (their biometric consent is recorded separately).</span></label>
            {complete.error && <p role="alert" className="text-sm text-destructive" data-testid="cdi-error">{familyErrorMessage(complete.error, 'The details could not be completed.')}</p>}
          </>
        )}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        {done ? <Button onClick={() => onDone({ pending: false })}>Done</Button> : <><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button loading={complete.isPending} disabled={!ok} onClick={() => complete.mutate()}>Link and save consent</Button></>}
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
