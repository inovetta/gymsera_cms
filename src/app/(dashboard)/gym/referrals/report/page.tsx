'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ReferralsShell, SELECT_CLASS } from '@/components/features/referrals/referrals-shell'
import { ErrorState } from '@/components/features/error-state'
import { EmptyState } from '@/components/features/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { referralsApi, type InvitationStatus } from '@/lib/api/referrals'
import { referralErrorMessage } from '@/lib/referrals/errors'
import { INVITATION_STATUS_LABEL, partnerLabel } from '@/lib/referrals/view'
import { useReferralAccess } from '@/hooks/use-referral-access'
import { formatCurrency } from '@/lib/utils'
import { BarChart3 } from 'lucide-react'

const STATUSES = Object.keys(INVITATION_STATUS_LABEL) as InvitationStatus[]

function ReportBody() {
  const access = useReferralAccess()
  const [branchId, setBranchId] = useState('')
  const [partnerId, setPartnerId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [status, setStatus] = useState('')

  const partners = useQuery({
    queryKey: ['referral-report-partners', access.organizationId, branchId],
    queryFn: () => referralsApi.listPartners({ ...(branchId ? { branchId } : {}), limit: 100 }),
    enabled: access.view,
  })
  const params = { ...(branchId ? { branchId } : {}), ...(partnerId ? { partnerId } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), ...(status ? { status } : {}) }
  const report = useQuery({
    queryKey: ['referral-report', access.organizationId, params],
    queryFn: () => referralsApi.report(params),
    enabled: access.view && (!from || !to || from <= to),
    retry: false,
  })
  const rows = report.data?.data?.rows ?? []
  const totals = report.data?.data?.totals
  const badRange = !!from && !!to && from > to
  const money = (n: number | string, c?: string) => formatCurrency(Number(n), c || undefined)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {access.viewBranches.length > 1 && (
          <div className="w-44 space-y-1.5"><Label htmlFor="report-branch">Branch</Label>
            <select id="report-branch" className={SELECT_CLASS} value={branchId} onChange={(e) => { setBranchId(e.target.value); setPartnerId('') }}>
              <option value="">All branches</option>
              {access.viewBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></div>
        )}
        <div className="w-48 space-y-1.5"><Label htmlFor="report-partner">Partner</Label>
          <select id="report-partner" className={SELECT_CLASS} value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
            <option value="">All partners</option>
            {(partners.data?.data?.partners ?? []).map((p) => <option key={p.id} value={p.id}>{partnerLabel(p)}</option>)}
          </select></div>
        <div className="space-y-1.5"><Label htmlFor="report-from">From</Label><Input id="report-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="report-to">To</Label><Input id="report-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="w-40 space-y-1.5"><Label htmlFor="report-status">Invitation status</Label>
          <select id="report-status" className={SELECT_CLASS} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any</option>
            {STATUSES.map((s) => <option key={s} value={s}>{INVITATION_STATUS_LABEL[s]}</option>)}
          </select></div>
      </div>
      {badRange && <p role="alert" className="text-sm text-destructive">The start date must be on or before the end date.</p>}

      {report.isLoading ? <Skeleton className="h-48 rounded-lg" /> : report.error ? (
        <ErrorState error={report.error} what="the referral report" onRetry={() => report.refetch()} messageOverride={referralErrorMessage(report.error, 'The report could not be loaded.')} />
      ) : rows.length === 0 ? (
        <EmptyState icon={BarChart3} title="No referrals in this view" description="Change the filters, or invite a friend to see results here." />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Partner</TableHead><TableHead className="text-right">Invited</TableHead><TableHead className="text-right">Joining</TableHead>
                <TableHead className="text-right">Joined</TableHead><TableHead className="text-right">Expired</TableHead><TableHead className="text-right">Released</TableHead>
                <TableHead className="text-right">Discounts given</TableHead><TableHead className="text-right">Revenue from referred members</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.partnerId} data-testid={`report-row-${r.partnerId}`}>
                  <TableCell>{r.partnerName}</TableCell>
                  <TableCell className="text-right">{r.invitedCount}</TableCell><TableCell className="text-right">{r.reservedCount}</TableCell>
                  <TableCell className="text-right">{r.confirmedCount}</TableCell><TableCell className="text-right">{r.expiredCount}</TableCell>
                  <TableCell className="text-right">{r.releasedCount}</TableCell>
                  <TableCell className="text-right">{money(r.discountTotal, r.currency)}</TableCell>
                  <TableCell className="text-right">{money(r.referredRevenue, r.currency)}</TableCell>
                </TableRow>
              ))}
              {totals && (
                <TableRow className="font-semibold" data-testid="report-totals">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right">{totals.invitedCount ?? ''}</TableCell><TableCell className="text-right">{totals.reservedCount ?? ''}</TableCell>
                  <TableCell className="text-right">{totals.confirmedCount ?? ''}</TableCell><TableCell className="text-right">{totals.expiredCount ?? ''}</TableCell>
                  <TableCell className="text-right">{totals.releasedCount ?? ''}</TableCell>
                  <TableCell className="text-right">{totals.discountTotal != null ? money(totals.discountTotal, rows[0]?.currency) : ''}</TableCell>
                  <TableCell className="text-right">{totals.referredRevenue != null ? money(totals.referredRevenue, rows[0]?.currency) : ''}</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Revenue counts one verified membership payment for each joined friend. It is read from the saved invoice figures and changes no ledger total.</p>
    </div>
  )
}

export default function ReferralReportPage() {
  return (
    <ReferralsShell title="Referral report" description="How many invitations each partner has sent, and what came of them.">
      <ReportBody />
    </ReferralsShell>
  )
}
