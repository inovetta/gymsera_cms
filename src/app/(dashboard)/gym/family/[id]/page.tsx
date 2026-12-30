'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FamilyShell } from '@/components/features/family/family-shell'
import { BankInstructionsNotice } from '@/components/features/family/bank-instructions-notice'
import type { BankInstructions } from '@/lib/family/outcome'
import { AddMemberDialog, CancelFamilyDialog, CompleteDeskIdentityDialog, PrepareDeskMemberDialog, FreezeDialog, PrintCardDialog, RefundQuoteDialog, RemoveMemberDialog, RenewDialog, ReplaceMemberDialog, type Outcome } from '@/components/features/family/roster-dialogs'
import { SubmittedForApprovalNotice } from '@/components/features/approvals/submitted-for-approval-notice'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { familyApi, type FamilyActionKey, type FamilyMemberRow } from '@/lib/api/family'
import { familyErrorMessage } from '@/lib/family/errors'
import { FAMILY_STATUS_LABEL, RELATIONSHIP_LABEL, SLOT_STATE_LABEL, refusal } from '@/lib/family/view'
import { useFamilyAccess } from '@/hooks/use-family-access'
import { useToast } from '@/hooks/use-toast'

type Dialog =
  | { kind: 'add' | 'prepare' | 'renew' | 'cancel' | 'refund' }
  | { kind: 'remove' | 'replace' | 'freeze' | 'card' | 'complete'; member: FamilyMemberRow }

export default function FamilyDetailPage() {
  const { id } = useParams<{ id: string }>()
  const access = useFamilyAccess()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [bank, setBank] = useState<BankInstructions | null>(null)
  const [pending, setPending] = useState<{ summary: string | null; requestId: string | null } | undefined>(undefined)
  const query = useQuery({ queryKey: ['family', id], queryFn: () => familyApi.getFamily(id), enabled: access.view, retry: false })
  const found = query.data?.data
  const family = found?.family
  const members = found?.members ?? []
  const actions = { ...(family?.allowedActions ?? {}), ...(found?.allowedActions ?? {}) }
  const manage = !!family && access.manageAt(family.branchId)
  const pii = !!family && access.piiAt(family.branchId)
  const payer = family?.primaryName || members.find((m) => m.slotNumber === 1)?.displayName

  const close = () => setDialog(null)
  const changed = (message?: string) => () => { close(); queryClient.invalidateQueries({ queryKey: ['family', id] }); queryClient.invalidateQueries({ queryKey: ['families'] }); if (message) toast({ title: message }) }
  const outcome = (message: string) => (o: Outcome) => { changed(o.pending ? undefined : message)(); if (o.pending) setPending({ summary: o.summary ?? null, requestId: o.requestId ?? null }); setBank(o.bankInstructions ?? null) }

  /** A button is offered unless the server said not allowed; a refused one stays visible, off, with the reason. */
  const Btn = ({ k, label, onClick, needs = manage, variant = 'outline' }: { k: FamilyActionKey; label: string; onClick: () => void; needs?: boolean; variant?: 'outline' | 'ghost' }) => {
    if (!needs) return null
    const why = refusal(actions, k)
    return <Button size="sm" variant={variant} disabled={!!why} title={why ?? undefined} onClick={onClick}>{label}</Button>
  }
  const MemberBtn = ({ m, k, label, onClick, needs = manage }: { m: FamilyMemberRow; k: FamilyActionKey; label: string; onClick: () => void; needs?: boolean }) => {
    if (!needs) return null
    const why = refusal(m.allowedActions, k)
    return <Button size="sm" variant="ghost" disabled={!!why} title={why ?? undefined} onClick={onClick}>{label}</Button>
  }

  return (
    <FamilyShell title={family ? (payer ?? 'Family') : 'Family'} tabs={false}>
      {bank && <div className="mb-4"><BankInstructionsNotice instructions={bank} /></div>}
      {pending !== undefined && <div className="mb-4"><SubmittedForApprovalNotice summary={pending.summary} requestId={pending.requestId} /></div>}
      {query.isLoading ? <Skeleton className="h-48 rounded-lg" /> :
        query.error ? <ErrorState error={query.error} what="this family" onRetry={() => query.refetch()} messageOverride={familyErrorMessage(query.error, 'The family could not be loaded.')} /> :
        family && (
          <div className="space-y-4" data-testid="family-detail">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2">{family.planName ?? 'Family plan'}<Badge variant="outline" data-testid="family-status">{FAMILY_STATUS_LABEL[family.state] ?? family.state}</Badge></CardTitle></CardHeader>
              <CardContent className="flex flex-wrap gap-2" data-testid="family-actions">
                <Btn k="add" label="Add a member" onClick={() => setDialog({ kind: 'add' })} />
                <Btn k="invite" label="Prepare a desk member" needs={manage && access.createDirectAt(family.branchId)} onClick={() => setDialog({ kind: 'prepare' })} />
                <Btn k="renew" label="Renew" needs={access.createAt(family.branchId) || access.renewAt(family.branchId) || manage} onClick={() => setDialog({ kind: 'renew' })} />
                <Btn k="refund" label="Refund quote" onClick={() => setDialog({ kind: 'refund' })} />
                <Btn k="cancel" label="Cancel family" onClick={() => setDialog({ kind: 'cancel' })} />
              </CardContent>
            </Card>
            <Table data-testid="members-table">
              <TableHeader><TableRow><TableHead>Place</TableHead><TableHead>Member</TableHead><TableHead>Relationship</TableHead><TableHead>Place status</TableHead><TableHead>Membership</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {members.map((m) => (
                  <TableRow key={m.familyMemberId} data-testid={`member-${m.familyMemberId}`}>
                    <TableCell>{m.slotNumber ?? '—'}</TableCell>
                    <TableCell>{m.displayName ?? '—'}</TableCell>
                    <TableCell>{(m.relationship && RELATIONSHIP_LABEL[m.relationship]) || m.relationship || '—'}</TableCell>
                    <TableCell>
                      {m.state === 'NEEDS_DESK_COMPLETION'
                        ? (
                          <div className="space-y-1">
                            <Badge variant="warning" data-testid={`needs-desk-${m.familyMemberId}`}>{SLOT_STATE_LABEL[m.state]}</Badge>
                            {!(manage && access.createAt(family.branchId)) && (
                              <p className="text-xs text-muted-foreground" data-testid={`needs-desk-manager-${m.familyMemberId}`}>A manager finishes this at the desk.</p>
                            )}
                          </div>
                        )
                        : (SLOT_STATE_LABEL[m.state] ?? m.state)}
                    </TableCell>
                    <TableCell>{m.status ? FAMILY_STATUS_LABEL[m.status] ?? m.status : '—'}</TableCell>
                    <TableCell className="space-x-1 text-right">
                      {m.state === 'NEEDS_DESK_COMPLETION' && manage && access.createAt(family.branchId) && <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'complete', member: m })}>Finish desk details</Button>}
                      <MemberBtn m={m} k="freeze" label="Freeze" onClick={() => setDialog({ kind: 'freeze', member: m })} />
                      <MemberBtn m={m} k="replace" label="Replace" onClick={() => setDialog({ kind: 'replace', member: m })} />
                      <MemberBtn m={m} k="remove" label="Remove" onClick={() => setDialog({ kind: 'remove', member: m })} />
                      <MemberBtn m={m} k="printCard" label="Print card" needs={manage && pii} onClick={() => setDialog({ kind: 'card', member: m })} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      {family && dialog?.kind === 'add' && <AddMemberDialog family={family} members={members} onClose={close} onDone={outcome('Member added')} />}
      {family && dialog?.kind === 'prepare' && <PrepareDeskMemberDialog family={family} members={members} onClose={close} onDone={outcome('Place prepared')} onStale={() => queryClient.invalidateQueries({ queryKey: ['family', id] })} />}
      {family && dialog?.kind === 'complete' && <CompleteDeskIdentityDialog family={family} member={dialog.member} onClose={close} onDone={outcome('Desk details saved')} />}
      {family && dialog?.kind === 'remove' && <RemoveMemberDialog family={family} member={dialog.member} onClose={close} onDone={outcome('Member removed')} />}
      {family && dialog?.kind === 'replace' && <ReplaceMemberDialog family={family} member={dialog.member} onClose={close} onDone={outcome('Member replaced')} />}
      {family && dialog?.kind === 'freeze' && <FreezeDialog family={family} member={dialog.member} onClose={close} onDone={outcome('Freeze recorded')} />}
      {family && dialog?.kind === 'card' && <PrintCardDialog family={family} member={dialog.member} onClose={close} />}
      {family && dialog?.kind === 'renew' && <RenewDialog family={family} onClose={close} onDone={outcome('Family renewed')} />}
      {family && dialog?.kind === 'cancel' && <CancelFamilyDialog family={family} onClose={close} onDone={outcome('Family cancelled')} />}
      {family && dialog?.kind === 'refund' && <RefundQuoteDialog family={family} onClose={close} />}
    </FamilyShell>
  )
}
