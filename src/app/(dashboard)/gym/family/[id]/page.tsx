'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FamilyShell } from '@/components/features/family/family-shell'
import { NotAvailableYet } from '@/components/features/family/not-available'
import { AddMemberDialog, CancelFamilyDialog, FreezeDialog, PrintCardDialog, RefundQuoteDialog, RemoveMemberDialog, RenewDialog, ReplaceMemberDialog, type Outcome } from '@/components/features/family/roster-dialogs'
import { SubmittedForApprovalNotice } from '@/components/features/approvals/submitted-for-approval-notice'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { familyApi, type FamilyActionKey, type FamilyMemberRow } from '@/lib/api/family'
import { familyErrorMessage } from '@/lib/family/errors'
import { FAMILY_STATUS_LABEL, SLOT_STATE_LABEL, refusal } from '@/lib/family/view'
import { useFamilyAccess } from '@/hooks/use-family-access'
import { useToast } from '@/hooks/use-toast'

type Dialog =
  | { kind: 'add' | 'renew' | 'cancel' | 'refund' }
  | { kind: 'remove' | 'replace' | 'freeze' | 'card'; member: FamilyMemberRow }

export default function FamilyDetailPage() {
  const { id } = useParams<{ id: string }>()
  const access = useFamilyAccess()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [pending, setPending] = useState<string | null | undefined>(undefined)
  const query = useQuery({ queryKey: ['family', id], queryFn: () => familyApi.getFamily(id), enabled: access.view, retry: false })
  const found = query.data && query.data.available ? query.data.data.data : undefined
  const family = found?.family
  const members = found?.members ?? []
  const actions = { ...(family?.allowedActions ?? {}), ...(found?.allowedActions ?? {}) }
  const manage = !!family && access.manageAt(family.branchId)
  const pii = !!family && access.piiAt(family.branchId)

  const close = () => setDialog(null)
  const changed = (message?: string) => () => { close(); queryClient.invalidateQueries({ queryKey: ['family', id] }); queryClient.invalidateQueries({ queryKey: ['families'] }); if (message) toast({ title: message }) }
  const outcome = (message: string) => (o: Outcome) => { changed(o.pending ? undefined : message)(); if (o.pending) setPending(o.summary ?? null) }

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
    <FamilyShell title={family ? `${family.primaryName ?? 'Family'}` : 'Family'} tabs={false}>
      {pending !== undefined && <div className="mb-4"><SubmittedForApprovalNotice summary={pending} /></div>}
      {query.isLoading ? <Skeleton className="h-48 rounded-lg" /> :
        query.error ? <ErrorState error={query.error} what="this family" onRetry={() => query.refetch()} messageOverride={familyErrorMessage(query.error, 'The family could not be loaded.')} /> :
        query.data && !query.data.available ? <NotAvailableYet title="Families are not available yet" /> :
        family && (
          <div className="space-y-4" data-testid="family-detail">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2">{family.planName ?? 'Family plan'}<Badge variant="outline" data-testid="family-status">{FAMILY_STATUS_LABEL[family.status] ?? family.status}</Badge></CardTitle></CardHeader>
              <CardContent className="flex flex-wrap gap-2" data-testid="family-actions">
                <Btn k="add" label="Add a member" onClick={() => setDialog({ kind: 'add' })} />
                <Btn k="activate" label="Renew" needs={access.createAt(family.branchId) || manage} onClick={() => setDialog({ kind: 'renew' })} />
                <Btn k="refund" label="Refund quote" onClick={() => setDialog({ kind: 'refund' })} />
                <Btn k="cancel" label="Cancel family" onClick={() => setDialog({ kind: 'cancel' })} />
              </CardContent>
            </Card>
            <Table data-testid="members-table">
              <TableHeader><TableRow><TableHead>Place</TableHead><TableHead>Member</TableHead><TableHead>Relationship</TableHead><TableHead>Place status</TableHead><TableHead>Membership</TableHead>{pii && members.some((m) => m.email || m.phone) && <TableHead>Contact</TableHead>}<TableHead /></TableRow></TableHeader>
              <TableBody>
                {members.map((m) => (
                  <TableRow key={m.familyMemberId} data-testid={`member-${m.familyMemberId}`}>
                    <TableCell>{m.slotNumber ?? '—'}</TableCell>
                    <TableCell>{m.displayName ?? '—'}</TableCell>
                    <TableCell>{m.relationship ?? '—'}</TableCell>
                    <TableCell>{SLOT_STATE_LABEL[m.state] ?? m.state}</TableCell>
                    <TableCell>{m.status ? FAMILY_STATUS_LABEL[m.status] ?? m.status : '—'}</TableCell>
                    {pii && members.some((x) => x.email || x.phone) && <TableCell>{[m.email, m.phone].filter(Boolean).join(' · ') || '—'}</TableCell>}
                    <TableCell className="space-x-1 text-right">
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
      {family && dialog?.kind === 'add' && <AddMemberDialog family={family} onClose={close} onDone={changed('Member added')} />}
      {family && dialog?.kind === 'remove' && <RemoveMemberDialog family={family} member={dialog.member} onClose={close} onDone={changed('Member removed')} />}
      {family && dialog?.kind === 'replace' && <ReplaceMemberDialog family={family} member={dialog.member} onClose={close} onDone={changed('Member replaced')} />}
      {family && dialog?.kind === 'freeze' && <FreezeDialog family={family} member={dialog.member} onClose={close} onDone={outcome('Freeze recorded')} />}
      {family && dialog?.kind === 'card' && <PrintCardDialog family={family} member={dialog.member} onClose={close} />}
      {family && dialog?.kind === 'renew' && <RenewDialog family={family} onClose={close} onDone={outcome('Family renewed')} />}
      {family && dialog?.kind === 'cancel' && <CancelFamilyDialog family={family} onClose={close} onDone={outcome('Family cancelled')} />}
      {family && dialog?.kind === 'refund' && <RefundQuoteDialog family={family} onClose={close} />}
    </FamilyShell>
  )
}
