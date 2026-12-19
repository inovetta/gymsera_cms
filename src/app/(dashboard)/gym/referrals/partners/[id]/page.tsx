'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { ReferralsShell } from '@/components/features/referrals/referrals-shell'
import { PartnerFormDialog } from '@/components/features/referrals/partner-form-dialog'
import { ReasonConfirmDialog } from '@/components/features/referrals/reason-confirm-dialog'
import { InviteForm } from '@/components/features/referrals/invite-form'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { referralsApi, type PartnerTransition, type PartnerUpdateBody } from '@/lib/api/referrals'
import { referralErrorMessage } from '@/lib/referrals/errors'
import { INVITATION_STATUS_LABEL, PARTNER_STATUS_LABEL, countsOf, discountText, partnerLabel, usedText } from '@/lib/referrals/view'
import { useReferralAccess } from '@/hooks/use-referral-access'
import { useToast } from '@/hooks/use-toast'
import { formatCurrency, formatDate } from '@/lib/utils'

function PartnerBody({ partnerId }: { partnerId: string }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const access = useReferralAccess()
  const [editOpen, setEditOpen] = useState(false)
  const [action, setAction] = useState<'suspend' | 'end' | null>(null)
  const [result, setResult] = useState<{ action: 'suspend' | 'end'; data: PartnerTransition } | null>(null)

  const query = useInfiniteQuery({
    queryKey: ['referral-partner', access.organizationId, partnerId],
    queryFn: ({ pageParam }) => referralsApi.getPartner(partnerId, pageParam || undefined),
    initialPageParam: '' as string,
    getNextPageParam: (last) => last.data?.nextCursor || undefined,
    enabled: access.view,
    retry: false,
  })
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['referral-partner'] })
    queryClient.invalidateQueries({ queryKey: ['referral-partners'] })
  }
  const update = useMutation({
    mutationFn: (body: PartnerUpdateBody) => referralsApi.updatePartner(partnerId, body),
    onSuccess: () => { refresh(); setEditOpen(false); toast({ title: 'Partner updated' }) },
  })
  const transition = useMutation({
    mutationFn: (v: { action: 'suspend' | 'end'; reason: string }) => referralsApi.transition(partnerId, v.action, v.reason),
    onSuccess: (res, v) => { refresh(); setAction(null); if (res.data) setResult({ action: v.action, data: res.data }) },
  })
  const cancel = useMutation({
    mutationFn: (invitationId: string) => referralsApi.cancelInvitation(invitationId),
    onSuccess: () => { refresh(); toast({ title: 'Invitation cancelled' }) },
    onError: (err) => toast({ title: 'Could not cancel', description: referralErrorMessage(err, 'The invitation could not be cancelled.'), variant: 'destructive' }),
  })

  if (query.isLoading) return <Skeleton className="h-64 rounded-lg" />
  if (query.error) return <ErrorState error={query.error} what="this partner" onRetry={() => query.refetch()} messageOverride={referralErrorMessage(query.error, 'The partner could not be loaded.')} />

  const first = query.data?.pages[0]?.data
  const partner = query.data?.pages[query.data.pages.length - 1]?.data?.partner ?? first?.partner
  if (!partner) return null
  const counts = countsOf({ counts: query.data?.pages[query.data.pages.length - 1]?.data?.counts ?? partner.counts })
  const invitations = query.data?.pages.flatMap((p) => p.data?.invitations ?? []) ?? []
  const money = (n: number | string) => formatCurrency(Number(n))
  const canChange = access.manage && partner.status !== 'ENDED'

  return (
    <div className="space-y-6">
      <Link href="/gym/referrals" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />All partners</Link>

      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold" data-testid="partner-name">{partnerLabel(partner)}</h3>
              <Badge variant={partner.status === 'ACTIVE' ? 'default' : partner.status === 'ENDED' ? 'destructive' : 'secondary'} data-testid="partner-status">{PARTNER_STATUS_LABEL[partner.status] ?? partner.status}</Badge>
            </div>
            {canChange && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => { update.reset(); setEditOpen(true) }}>Edit</Button>
                {partner.status === 'ACTIVE' && <Button variant="outline" size="sm" onClick={() => { transition.reset(); setAction('suspend') }}>Suspend</Button>}
                <Button variant="outline" size="sm" onClick={() => { transition.reset(); setAction('end') }}>End partnership</Button>
              </div>
            )}
          </div>

          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-muted-foreground">Invitations used (all time)</dt><dd className="font-medium" data-testid="count-total">{usedText(counts.totalUsed, counts.totalLimit)}{counts.totalRemaining != null && ` · ${counts.totalRemaining} left`}</dd></div>
            <div><dt className="text-muted-foreground">Invitations used (this year)</dt><dd className="font-medium" data-testid="count-yearly">{usedText(counts.yearlyUsed, counts.yearlyLimit)}{counts.yearlyRemaining != null && ` · ${counts.yearlyRemaining} left`}</dd></div>
            <div><dt className="text-muted-foreground">Friend&apos;s discount</dt><dd className="font-medium">{discountText(partner.discountOverride, money)}</dd></div>
            <div><dt className="text-muted-foreground">Valid until</dt><dd className="font-medium">{partner.validUntil ? formatDate(partner.validUntil) : 'No end date'}</dd></div>
            {partner.notes && <div className="sm:col-span-2"><dt className="text-muted-foreground">Private notes</dt><dd className="whitespace-pre-wrap">{partner.notes}</dd></div>}
          </dl>
          <p className="text-xs text-muted-foreground">Pending invitations count toward the limits until they are used, cancelled or expire.</p>
        </CardContent>
      </Card>

      {result && (
        <div role="status" className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="transition-result">
          Partner {result.action === 'suspend' ? 'suspended' : 'ended'}.{' '}
          <span data-testid="cancelled-pending">{result.data.cancelledPendingCount}</span> pending invitation(s) cancelled and{' '}
          <span data-testid="released-reserved">{result.data.releasedReservedCount}</span> reserved invitation(s) released.
        </div>
      )}

      {access.manage && partner.status === 'ACTIVE' && (
        <Card><CardContent className="p-5"><InviteForm partnerId={partner.id} onSent={refresh} /></CardContent></Card>
      )}

      <section aria-labelledby="invitations-heading" className="space-y-2">
        <h3 id="invitations-heading" className="text-base font-semibold">Invitations</h3>
        {invitations.length === 0 ? (
          <p className="text-sm text-muted-foreground">No invitations yet.</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Status</TableHead><TableHead>Sent</TableHead><TableHead>Expires</TableHead><TableHead className="w-24" /></TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((i) => (
                  <TableRow key={i.id} data-testid={`invitation-${i.id}`}>
                    <TableCell>{INVITATION_STATUS_LABEL[i.status] ?? i.status}</TableCell>
                    <TableCell>{formatDate(i.createdAt)}</TableCell>
                    <TableCell>{formatDate(i.expiresAt)}</TableCell>
                    <TableCell>
                      {access.manage && i.status === 'PENDING' && (
                        <Button variant="ghost" size="sm" loading={cancel.isPending && cancel.variables === i.id} onClick={() => cancel.mutate(i.id)}>Cancel</Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {query.hasNextPage && <div className="text-center"><Button variant="outline" loading={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>Load more</Button></div>}
      </section>

      {editOpen && (
        <PartnerFormDialog
          open
          onOpenChange={setEditOpen}
          partner={partner}
          branches={[]}
          saving={update.isPending}
          error={update.error ? referralErrorMessage(update.error, 'The partner could not be updated.') : null}
          onCreate={() => undefined}
          onUpdate={(body) => update.mutate(body)}
        />
      )}
      <ReasonConfirmDialog
        open={action !== null}
        onOpenChange={(o) => { if (!o) setAction(null) }}
        title={action === 'end' ? 'End this partnership?' : 'Suspend this partner?'}
        description={action === 'end'
          ? 'Their pending invitations are cancelled and reserved ones are released. Joined friends stay on record. This cannot be undone.'
          : 'Their pending invitations are cancelled and reserved ones are released. Joined friends stay on record.'}
        confirmLabel={action === 'end' ? 'End partnership' : 'Suspend partner'}
        destructive={action === 'end'}
        pending={transition.isPending}
        error={transition.error ? referralErrorMessage(transition.error, 'The change could not be made.') : null}
        onConfirm={(reason) => action && transition.mutate({ action, reason })}
      />
    </div>
  )
}

export default function ReferralPartnerPage() {
  const params = useParams<{ id: string }>()
  return (
    <ReferralsShell title="Referral partner" tabs={false}>
      <PartnerBody partnerId={params.id} />
    </ReferralsShell>
  )
}
