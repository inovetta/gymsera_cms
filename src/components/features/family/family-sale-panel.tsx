'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { MemberPicker } from '@/components/features/devices/member-picker'
import { SubmittedForApprovalNotice } from '@/components/features/approvals/submitted-for-approval-notice'
import { FamilyQuoteView, ActivationInfo, withMember } from '@/components/features/family/quote-view'
import { SELECT_CLASS } from '@/components/features/family/select-class'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { readApprovalOutcome } from '@/lib/api/approvals'
import { newIdempotencyKey } from '@/lib/api/idempotency'
import { familyApi, readNotReadyFamilyId, readNotReadySlots, type CheckoutResult, type FamilyQuote, type FamilySlot, type Identity, type Relationship, type StaffQuoteMember } from '@/lib/api/family'
import { ConcessionDialog } from '@/components/features/pricing/concession-dialog'
import { WaiverDialog } from '@/components/features/pricing/waiver-dialog'
import type { Concession } from '@/lib/pricing/types'
import { actionsApi } from '@/lib/pricing/approval-tier'
import { familyErrorMessage, isFamilyRequote } from '@/lib/family/errors'
import { RELATIONSHIPS, SLOT_STATE_LABEL, quoteAllows } from '@/lib/family/view'
import { useFamilyAccess } from '@/hooks/use-family-access'
import { useToast } from '@/hooks/use-toast'

const NOTE_MIN = 10

interface Row {
  key: number
  identity: Identity
  email: string
  fullName: string
  dateOfBirth: string
  gender: '' | 'MALE' | 'FEMALE'
  consent: boolean
  note: string
  relationship: '' | Relationship
}
const newRow = (key: number): Row => ({ key, identity: 'EXISTING_USER', email: '', fullName: '', dateOfBirth: '', gender: '', consent: false, note: '', relationship: '' })

const rowValid = (r: Row) =>
  !!r.relationship && (r.identity === 'EXISTING_USER'
    ? /^\S+@\S+\.\S+$/.test(r.email.trim())
    : r.fullName.trim().length >= 2 && r.consent && r.note.trim().length >= NOTE_MIN)

/** An additional member as the contract's body. No phone, no email and no user id for a contactless person. */
const toMember = (r: Row, index: number): StaffQuoteMember => ({
  slotNumber: index + 2,
  identityType: r.identity,
  relationship: r.relationship as Relationship,
  ...(r.identity === 'EXISTING_USER'
    ? { email: r.email.trim() }
    : {
        contactlessMember: { fullName: r.fullName.trim(), ...(r.dateOfBirth ? { dateOfBirth: r.dateOfBirth } : {}), ...(r.gender ? { gender: r.gender } : {}), noContact: true as const },
        deskConsent: { confirmed: true as const, note: r.note.trim() },
      }),
})

/**
 * NEW-434 §3: reception sells a family. Pick the plan and the payer, add the other members (an existing account by
 * verified email, which sends an invitation, or a person with no contact details with desk consent), get the
 * staff quote, then apply it (direct tier) or send it for approval (request tier). The server prices, decides
 * who is ready and which of the two the person may do; the CMS shows its lines and total as sent.
 */
export function FamilySalePanel() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const access = useFamilyAccess()
  const branches = access.createBranches
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '')
  const [planId, setPlanId] = useState('')
  const [primary, setPrimary] = useState({ id: '', name: '' })
  const [rows, setRows] = useState<Row[]>([])
  const nextKey = useRef(1)
  const [quote, setQuote] = useState<FamilyQuote | null>(null)
  const [notReady, setNotReady] = useState<FamilySlot[]>([])
  const [collected, setCollected] = useState(false)
  const [collectionMethod, setCollectionMethod] = useState<'CASH' | 'CARD' | 'BANK_TRANSFER' | 'ONLINE' | 'POS'>('CASH')
  /** The draft a first quote created: sent on every re-quote so the server reuses it (no second invitation). */
  const [draftId, setDraftId] = useState<string | undefined>()
  const [concession, setConcession] = useState<Concession | null>(null)
  const [waiver, setWaiver] = useState<string | null>(null)
  const [concessionOpen, setConcessionOpen] = useState(false)
  const [waiverOpen, setWaiverOpen] = useState(false)
  const [result, setResult] = useState<{ done?: CheckoutResult; pending?: { summary: string | null } } | null>(null)
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null)

  const plans = useQuery({ queryKey: ['family-sale-plans', branchId], queryFn: () => familyApi.listPlans({ branchId, status: 'ACTIVE', forSale: true }), enabled: !!branchId, retry: false })
  const planList = plans.data && plans.data.available ? plans.data.data.data?.plans ?? [] : []
  const plan = planList.find((p) => p.id === planId)
  const tiers = useQuery({ queryKey: ['family-tier', branchId], queryFn: () => actionsApi.available(branchId), enabled: !!branchId, staleTime: 60_000, retry: false })

  const maxAdditional = plan ? plan.capacity - 1 : 0
  const formValid = !!branchId && !!plan && !!primary.id && rows.every(rowValid)

  const edit = (key: number, patch: Partial<Row>) => { setQuote(null); setNotReady([]); setDraftId(undefined); setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))) }

  const quoteIt = useMutation({
    mutationFn: () => familyApi.staffQuote({
      ...(draftId ? { familyId: draftId } : {}),
      familyPlanId: planId, pricingOptionId: plan!.pricingOptionId, branchId, primaryMemberId: primary.id, members: rows.map(toMember),
      ...(concession ? { concession } : {}),
      ...(waiver ? { waiveJoiningFee: true, waiverReason: waiver } : {}),
    }),
    onSuccess: (res) => { setNotReady([]); setQuote(res.data ?? null); if (res.data?.familyId) setDraftId(res.data.familyId) },
    onError: (err) => {
      setQuote(null)
      setNotReady(readNotReadySlots(err))
      const id = readNotReadyFamilyId(err)
      if (id) setDraftId(id)
    },
  })

  /** The quote's own answer decides apply vs request; with none, the member-create tier does (anything but an explicit DIRECT asks for approval). */
  const route: 'direct' | 'approval' | 'none' = (() => {
    if (!quote) return 'none'
    const apply = quoteAllows(quote.allowedActions?.apply)
    const request = quoteAllows(quote.allowedActions?.request)
    if (apply === true) return 'direct'
    if (request === true) return 'approval'
    if (apply === false && request !== undefined) return 'none'
    return tiers.data?.data?.actions?.find((a) => a.actionKey === 'members.create')?.tier === 'DIRECT' ? 'direct' : 'approval'
  })()

  const confirm = useMutation({
    mutationFn: async () => {
      const q = quote as FamilyQuote
      const fingerprint = `${route}|${q.quoteId}|${collected}|${collectionMethod}`
      if (!attempt.current || attempt.current.fingerprint !== fingerprint) attempt.current = { fingerprint, key: newIdempotencyKey() }
      const key = attempt.current.key
      if (route === 'direct') {
        const res = await familyApi.staffApply({ quoteId: q.quoteId, idempotencyKey: key, ...(collected ? { paymentCollected: true, collectionMethod } : {}) })
        return { done: res.data as CheckoutResult | undefined }
      }
      const res = await familyApi.requestCreate(branchId, q.quoteId, key)
      const outcome = readApprovalOutcome(res)
      return outcome.pending ? { pending: { summary: outcome.summary } } : { done: ((res.data as { data?: { result?: CheckoutResult } })?.data?.result) ?? {} }
    },
    onSuccess: (r) => {
      attempt.current = null
      setResult(r)
      setQuote(null)
      setRows([])
      setDraftId(undefined); setConcession(null); setWaiver(null)
      queryClient.invalidateQueries({ queryKey: ['families'] })
      toast({ title: r.pending ? 'Sent for approval' : 'Family created' })
    },
    onError: (err) => {
      // A changed price needs a fresh quote, then a fresh look by staff: the old key and quote are dropped.
      if (isFamilyRequote(err)) { attempt.current = null; quoteIt.mutate() }
    },
  })

  if (result) return <SaleResult result={result} onAgain={() => { setResult(null); setPrimary({ id: '', name: '' }) }} />

  return (
    <div className="space-y-6" data-testid="family-sale">
      <Card>
        <CardHeader><CardTitle>Plan and payer</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="fs-branch">Branch *</Label>
            <select id="fs-branch" className={SELECT_CLASS} value={branchId} onChange={(e) => { setBranchId(e.target.value); setPlanId(''); setQuote(null) }}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></div>
          <div className="space-y-1.5"><Label htmlFor="fs-plan">Family plan *</Label>
            <select id="fs-plan" className={SELECT_CLASS} value={planId} onChange={(e) => { setPlanId(e.target.value); setQuote(null); setDraftId(undefined); setRows((rs) => rs.slice(0, Math.max(0, (planList.find((p) => p.id === e.target.value)?.capacity ?? 1) - 1))) }}>
              <option value="">Choose a plan</option>
              {planList.map((p) => <option key={p.id} value={p.id}>{p.name} (up to {p.capacity})</option>)}
            </select>
            {plans.data && !plans.data.available && <p className="text-xs text-muted-foreground">Family plans are not available on this server yet.</p>}
          </div>
          <div className="md:col-span-2">
            <MemberPicker id="fs-primary" value={primary.id} onChange={(id, name) => { setPrimary({ id, name }); setQuote(null); setDraftId(undefined) }} />
            <p className="mt-1 text-xs text-muted-foreground">The payer takes place 1 and pays for the whole family.{primary.id ? ` Payer: ${primary.name}` : ''}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Additional members</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {rows.length === 0 && <p className="text-sm text-muted-foreground">No additional members yet.</p>}
          {rows.map((r, i) => (
            <div key={r.key} className="space-y-3 rounded-md border p-3" data-testid={`member-row-${i}`}>
              <div className="flex items-center justify-between"><p className="text-sm font-medium">Place {i + 2}</p>
                <Button type="button" variant="ghost" size="sm" onClick={() => { setQuote(null); setNotReady([]); setRows((rs) => rs.filter((x) => x.key !== r.key)) }} aria-label={`Remove place ${i + 2}`}><Trash2 className="mr-1 h-4 w-4" />Remove</Button></div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1.5"><Label htmlFor={`fs-id-${r.key}`}>How to add them</Label>
                  <select id={`fs-id-${r.key}`} className={SELECT_CLASS} value={r.identity} onChange={(e) => edit(r.key, { identity: e.target.value as Identity })}>
                    <option value="EXISTING_USER">Existing account (by verified email)</option>
                    <option value="CONTACTLESS">No phone or email (at the desk)</option>
                  </select></div>
                <div className="space-y-1.5"><Label htmlFor={`fs-rel-${r.key}`}>Relationship *</Label>
                  <select id={`fs-rel-${r.key}`} className={SELECT_CLASS} value={r.relationship} onChange={(e) => edit(r.key, { relationship: e.target.value as Row['relationship'] })}>
                    <option value="">Choose</option>
                    {RELATIONSHIPS.map((rel) => <option key={rel.value} value={rel.value}>{rel.label}</option>)}
                  </select></div>
                {r.identity === 'EXISTING_USER' ? (
                  <div className="space-y-1.5 md:col-span-2"><Label htmlFor={`fs-email-${r.key}`}>Verified email *</Label>
                    <Input id={`fs-email-${r.key}`} type="email" autoComplete="off" value={r.email} onChange={(e) => edit(r.key, { email: e.target.value })} />
                    <p className="text-xs text-muted-foreground">They get an invitation. Their place stays Invited until they accept, and the price is worked out once everyone has.</p></div>
                ) : (
                  <>
                    <div className="space-y-1.5"><Label htmlFor={`fs-name-${r.key}`}>Full name *</Label><Input id={`fs-name-${r.key}`} value={r.fullName} onChange={(e) => edit(r.key, { fullName: e.target.value })} /></div>
                    <div className="space-y-1.5"><Label htmlFor={`fs-dob-${r.key}`}>Date of birth</Label><Input id={`fs-dob-${r.key}`} type="date" value={r.dateOfBirth} onChange={(e) => edit(r.key, { dateOfBirth: e.target.value })} /></div>
                    <div className="space-y-1.5"><Label htmlFor={`fs-gender-${r.key}`}>Gender</Label>
                      <select id={`fs-gender-${r.key}`} className={SELECT_CLASS} value={r.gender} onChange={(e) => edit(r.key, { gender: e.target.value as Row['gender'] })}>
                        <option value="">Not recorded</option><option value="MALE">Male</option><option value="FEMALE">Female</option>
                      </select></div>
                    <div className="space-y-2 md:col-span-2">
                      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={r.consent} onChange={(e) => edit(r.key, { consent: e.target.checked })} />
                        <span>This person is here at the desk and agrees to be added to this family membership without a phone or email.</span></label>
                      <Label htmlFor={`fs-note-${r.key}`}>Consent note * (at least {NOTE_MIN} characters)</Label>
                      <Textarea id={`fs-note-${r.key}`} rows={2} value={r.note} onChange={(e) => edit(r.key, { note: e.target.value })} />
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" disabled={!plan || rows.length >= maxAdditional} onClick={() => { setQuote(null); setRows((rs) => [...rs, newRow(nextKey.current++)]) }}><Plus className="mr-1 h-4 w-4" />Add a member</Button>
          {plan && rows.length >= maxAdditional && <p className="text-xs text-muted-foreground">This plan holds {plan.capacity} people.</p>}
        </CardContent>
      </Card>

      {(access.discountAt(branchId) || access.waiveAt(branchId)) && (
        <Card>
          <CardHeader><CardTitle>Discount and joining fee</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            {access.discountAt(branchId) && (
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setConcessionOpen(true)}>{concession ? 'Edit concession' : 'Give a concession'}</Button>
                {concession && <span className="text-xs text-muted-foreground" data-testid="concession-summary">{concession.type === 'PERCENT' ? `${concession.value}% off` : `${concession.value} off`} requested</span>}
              </div>
            )}
            {access.waiveAt(branchId) && (
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" data-testid="waive-button" onClick={() => setWaiverOpen(true)}>{waiver ? 'Edit fee waiver' : 'Waive joining fee'}</Button>
                {waiver && <span className="text-xs text-muted-foreground" data-testid="waiver-summary">Joining fee waived</span>}
              </div>
            )}
            <p className="w-full text-xs text-muted-foreground">The server decides whether the concession applies and prices it. The total shown is its own.</p>
          </CardContent>
        </Card>
      )}
      <ConcessionDialog open={concessionOpen} onOpenChange={setConcessionOpen} current={concession}
        error={concession && quoteIt.error ? familyErrorMessage(quoteIt.error, 'The concession was not accepted.') : null}
        onApply={(c) => { setConcession(c); setConcessionOpen(false); setQuote(null) }}
        onRemove={() => { setConcession(null); setConcessionOpen(false); setQuote(null) }} />
      <WaiverDialog open={waiverOpen} onOpenChange={setWaiverOpen} current={waiver}
        error={waiver && quoteIt.error ? familyErrorMessage(quoteIt.error, 'The waiver was not accepted.') : null}
        onApply={(r) => { setWaiver(r); setWaiverOpen(false); setQuote(null) }}
        onRemove={() => { setWaiver(null); setWaiverOpen(false); setQuote(null) }} />

      {notReady.length > 0 && (
        <Alert role="alert" data-testid="not-ready">
          <AlertDescription>
            <p className="font-medium">{familyErrorMessage({ response: { status: 409, data: { code: 'family_members_not_ready' } } }, '')}</p>
            <ul className="mt-1 list-disc pl-5">{notReady.map((s) => <li key={s.slotNumber} data-testid={`slot-${s.slotNumber}`}>Place {s.slotNumber}: {SLOT_STATE_LABEL[s.state] ?? s.state}</li>)}</ul>
          </AlertDescription>
        </Alert>
      )}
      {quoteIt.error && notReady.length === 0 && <Alert variant="destructive" role="alert"><AlertDescription data-testid="quote-error">{familyErrorMessage(quoteIt.error, 'The price could not be worked out.')}</AlertDescription></Alert>}

      {quote ? (
        <Card><CardHeader><CardTitle>Price</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <FamilyQuoteView quote={quote} />
            {route === 'direct' && (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={collected} onChange={(e) => setCollected(e.target.checked)} />I have collected the payment</label>
                {collected && <select aria-label="Collection method" className={SELECT_CLASS} value={collectionMethod} onChange={(e) => setCollectionMethod(e.target.value as typeof collectionMethod)}>
                  <option value="CASH">Cash</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank transfer</option><option value="ONLINE">Online</option><option value="POS">POS</option>
                </select>}
              </div>
            )}
            {route === 'approval' && <p className="text-sm text-muted-foreground" data-testid="approval-note">Your role sends this for approval. Nothing is created until someone approves it.</p>}
            {route === 'none' && <p className="text-sm text-muted-foreground" data-testid="no-route">You cannot create this family at this branch.</p>}
            {confirm.error && <p role="alert" className="text-sm text-destructive" data-testid="confirm-error">{familyErrorMessage(confirm.error, 'The family could not be created.')}</p>}
            <div className="flex gap-2">
              <Button disabled={route === 'none'} loading={confirm.isPending} onClick={() => confirm.mutate()}>{route === 'approval' ? 'Send for approval' : 'Create family'}</Button>
              <Button variant="outline" onClick={() => quoteIt.mutate()} loading={quoteIt.isPending}>Price again</Button>
            </div>
          </CardContent></Card>
      ) : (
        <Button disabled={!formValid} loading={quoteIt.isPending} onClick={() => quoteIt.mutate()}>{notReady.length ? 'Check again' : 'Get price'}</Button>
      )}
    </div>
  )
}

function SaleResult({ result, onAgain }: { result: { done?: CheckoutResult; pending?: { summary: string | null } }; onAgain: () => void }) {
  const done = result.done
  return (
    <div className="space-y-4" data-testid="family-result">
      {result.pending ? <SubmittedForApprovalNotice summary={result.pending.summary} /> : (
        <Card><CardHeader><CardTitle>Family created</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {done?.invoice && (
              <div data-testid="result-invoice">
                <p className="mb-2 text-sm font-medium">Invoice {done.invoice.invoiceNo ?? ''}</p>
                <PriceLines lines={withMember((done.invoice.lines ?? []) as never)} total={done.invoice.totalAmount} currency={done.invoice.currency} />
              </div>
            )}
            <ActivationInfo activation={done?.activation} />
            {done?.paymentRequired && <p className="text-sm text-muted-foreground" data-testid="awaiting-verification">Awaiting verification. Every member is activated together once the one payment is verified.</p>}
            {done?.family?.id && <Link href={`/gym/family/${done.family.id}`} className={buttonVariants({ variant: 'outline' })}>Open the family</Link>}
          </CardContent></Card>
      )}
      <Button variant="outline" onClick={onAgain}>Sell another family</Button>
    </div>
  )
}
