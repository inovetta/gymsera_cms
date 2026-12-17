'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { SellServicePanel } from '@/components/features/services/sell-service-panel'
import { servicePurchasesApi } from '@/lib/api/services'
import { serviceErrorMessage } from '@/lib/services/errors'
import { PURCHASE_STATUS_LABEL } from '@/lib/services/view'
import { useServiceAccess } from '@/hooks/use-service-access'
import { formatCurrency, formatDate } from '@/lib/utils'
import type { Payment } from '@/types'

/** "Sell a service" from a member profile: the member is fixed, the server prices the sale. */
export function SellServiceButton({ memberId, memberName }: { memberId: string; memberName?: string }) {
  const access = useServiceAccess()
  const [open, setOpen] = useState(false)
  if (!access.anySell || access.sellBranches.length === 0) return null
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} data-testid="sell-service-button">Sell a service</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Sell a service</DialogTitle>
            <DialogDescription>Recorded for {memberName ?? 'this member'}. The server works out the price.</DialogDescription>
          </DialogHeader>
          <SellServicePanel branches={access.sellBranches} memberId={memberId} memberName={memberName} />
        </DialogContent>
      </Dialog>
    </>
  )
}

/** The member's service purchases (a clean empty state while the server has no staff purchase list). */
export function MemberServicesTab({ memberId }: { memberId: string }) {
  const access = useServiceAccess()
  const query = useQuery({
    queryKey: ['service-purchases', access.organizationId, 'member', memberId],
    queryFn: () => servicePurchasesApi.list({ memberId }),
    enabled: access.view,
    retry: false,
  })
  const result = query.data
  const purchases = result?.available ? result.data.data?.purchases ?? [] : []
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Services</CardTitle></CardHeader>
      <CardContent>
        {query.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : query.error ? <p role="alert" className="text-sm text-destructive">{serviceErrorMessage(query.error, 'The services could not be loaded.')}</p>
          : result && !result.available ? <p className="text-sm text-muted-foreground" data-testid="member-services-unavailable">The list of this member&apos;s services is not available yet.</p>
          : purchases.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="member-services-empty">This member has not bought any services.</p>
          : (
            <ul className="divide-y">
              {purchases.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm" data-testid={`member-service-${p.id}`}>
                  <div>
                    <Link className="font-medium text-primary hover:underline" href={`/gym/services/purchases/${p.id}`}>{p.serviceName ?? 'Service'}{p.optionName ? ` · ${p.optionName}` : ''}</Link>
                    <p className="text-xs text-muted-foreground">{p.createdAt ? formatDate(p.createdAt) : ''}{p.remainingSessions != null ? ` · ${p.remainingSessions} sessions left` : ''}</p>
                  </div>
                  <div className="flex items-center gap-3"><span>{formatCurrency(Number(p.amount), p.currency)}</span><Badge variant={p.status === 'ACTIVE' ? 'default' : 'secondary'}>{PURCHASE_STATUS_LABEL[p.status] ?? p.status}</Badge></div>
                </li>
              ))}
            </ul>
          )}
      </CardContent>
    </Card>
  )
}

/**
 * The "For" cell of a payment row. A SERVICE payment names the service and option and can open the
 * invoice lines the server sent; every other payment shows its type as before.
 */
export function PaymentForCell({ payment }: { payment: Payment }) {
  if (payment.paymentFor !== 'SERVICE') return <span className="text-sm font-medium">{payment.paymentFor}</span>
  const sp = payment.servicePurchase
  const inv = payment.invoice
  return (
    <div className="text-sm" data-testid={`service-payment-${payment.id}`}>
      <span className="font-medium">Service{sp?.serviceName ? ` · ${sp.serviceName}` : ''}{sp?.optionName ? ` · ${sp.optionName}` : ''}</span>
      {sp?.id && <> <Link href={`/gym/services/purchases/${sp.id}`} className="text-xs text-primary hover:underline">View purchase</Link></>}
      {inv?.lines && inv.lines.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs text-muted-foreground">Invoice{inv.invoiceNo ? ` ${inv.invoiceNo}` : ''}</summary>
          <div className="mt-1 max-w-xs"><PriceLines lines={inv.lines} total={inv.totalAmount} currency={inv.currency} testIdPrefix="payment-line" /></div>
        </details>
      )}
    </div>
  )
}
