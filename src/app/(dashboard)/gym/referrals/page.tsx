'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Users } from 'lucide-react'
import { ReferralsShell, SELECT_CLASS } from '@/components/features/referrals/referrals-shell'
import { PartnerFormDialog } from '@/components/features/referrals/partner-form-dialog'
import { EmptyState } from '@/components/features/empty-state'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { referralsApi, type PartnerCreateBody, type PartnerStatus } from '@/lib/api/referrals'
import { referralErrorMessage } from '@/lib/referrals/errors'
import { PARTNER_STATUS_LABEL, countsOf, discountText, partnerLabel, usedText } from '@/lib/referrals/view'
import { useReferralAccess } from '@/hooks/use-referral-access'
import { useToast } from '@/hooks/use-toast'
import { formatCurrency, formatDate } from '@/lib/utils'

const STATUS_TONE: Record<PartnerStatus, 'default' | 'secondary' | 'destructive'> = { ACTIVE: 'default', SUSPENDED: 'secondary', ENDED: 'destructive' }

function PartnersBody() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [branchId, setBranchId] = useState('')
  const [status, setStatus] = useState<'' | PartnerStatus>('')
  const [formOpen, setFormOpen] = useState(false)

  const access = useReferralAccess()
    const list = useInfiniteQuery({
      queryKey: ['referral-partners', access.organizationId, branchId, status],
      queryFn: ({ pageParam }) => referralsApi.listPartners({ ...(branchId ? { branchId } : {}), ...(status ? { status } : {}), ...(pageParam ? { cursor: pageParam } : {}), limit: 20 }),
      initialPageParam: '' as string,
      getNextPageParam: (last) => last.data?.nextCursor || undefined,
      enabled: access.view,
    })
    const create = useMutation({
      mutationFn: (body: PartnerCreateBody) => referralsApi.createPartner(body),
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['referral-partners'] })
        setFormOpen(false)
        toast({ title: 'Partner added' })
      },
    })
    const partners = list.data?.pages.flatMap((p) => p.data?.partners ?? []) ?? []
    const add = access.manage ? (
      <Button onClick={() => { create.reset(); setFormOpen(true) }}><Plus className="mr-2 h-4 w-4" />Add partner</Button>
    ) : null

    return (
      <>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          {access.viewBranches.length > 1 && (
            <div className="w-48">
              <select aria-label="Branch" className={SELECT_CLASS} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">All branches</option>
                {access.viewBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          )}
          <div className="w-44">
            <select aria-label="Status" className={SELECT_CLASS} value={status} onChange={(e) => setStatus(e.target.value as '' | PartnerStatus)}>
              <option value="">All statuses</option>
              {(Object.keys(PARTNER_STATUS_LABEL) as PartnerStatus[]).map((s) => <option key={s} value={s}>{PARTNER_STATUS_LABEL[s]}</option>)}
            </select>
          </div>
          <div className="ml-auto">{add}</div>
        </div>

        {list.isLoading ? (
          <Skeleton className="h-48 rounded-lg" />
        ) : list.error ? (
          <ErrorState error={list.error} what="referral partners" onRetry={() => list.refetch()} messageOverride={referralErrorMessage(list.error, 'The partners could not be loaded.')} />
        ) : partners.length === 0 ? (
          <EmptyState icon={Users} title="No referral partners" description="Add a member as a partner so they can invite friends." action={add ?? undefined} />
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Partner</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Discount</TableHead>
                  <TableHead>Invitations used</TableHead>
                  <TableHead>Used this year</TableHead>
                  <TableHead>Valid until</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {partners.map((p) => {
                  const c = countsOf(p)
                  return (
                    <TableRow key={p.id} data-testid={`partner-row-${p.id}`}>
                      <TableCell><Link className="font-medium text-primary hover:underline" href={`/gym/referrals/partners/${p.id}`}>{partnerLabel(p)}</Link></TableCell>
                      <TableCell><Badge variant={STATUS_TONE[p.status] ?? 'secondary'}>{PARTNER_STATUS_LABEL[p.status] ?? p.status}</Badge></TableCell>
                      <TableCell>{discountText(p.discountOverride, (n) => formatCurrency(Number(n)))}</TableCell>
                      <TableCell>{usedText(c.totalUsed, c.totalLimit)}</TableCell>
                      <TableCell>{usedText(c.yearlyUsed, c.yearlyLimit)}</TableCell>
                      <TableCell>{p.validUntil ? formatDate(p.validUntil) : '—'}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {list.hasNextPage && (
          <div className="mt-4 text-center">
            <Button variant="outline" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>Load more</Button>
          </div>
        )}

        {formOpen && (
          <PartnerFormDialog
            open
            onOpenChange={setFormOpen}
            branches={access.manageBranches}
            saving={create.isPending}
            error={create.error ? referralErrorMessage(create.error, 'The partner could not be added.') : null}
            onCreate={(body) => create.mutate(body)}
            onUpdate={() => undefined}
          />
        )}
      </>
    )
}

export default function ReferralPartnersPage() {
  return (
    <ReferralsShell title="Referral partners" description="People who invite friends. Each invitation, even one still waiting, counts toward the partner's limits.">
      <PartnersBody />
    </ReferralsShell>
  )
}
