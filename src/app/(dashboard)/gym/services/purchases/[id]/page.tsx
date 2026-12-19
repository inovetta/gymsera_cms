'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { ServicesShell } from '@/components/features/services/services-shell'
import { PurchaseActions } from '@/components/features/services/purchase-actions'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { ErrorState } from '@/components/features/error-state'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { servicePurchasesApi } from '@/lib/api/services'
import { serviceErrorMessage } from '@/lib/services/errors'
import { PAYMENT_STATE_LABEL, PURCHASE_STATUS_LABEL, SESSION_EVENT_LABEL } from '@/lib/services/view'
import { useServiceAccess } from '@/hooks/use-service-access'
import { formatCurrency, formatDate } from '@/lib/utils'

function PurchaseBody({ purchaseId }: { purchaseId: string }) {
  const access = useServiceAccess()
  const query = useQuery({ queryKey: ['service-purchase', access.organizationId, purchaseId], queryFn: () => servicePurchasesApi.get(purchaseId), enabled: access.view, retry: false })
  if (query.isLoading) return <Skeleton className="h-64 rounded-lg" />
  if (query.error) return <ErrorState error={query.error} what="this purchase" onRetry={() => query.refetch()} messageOverride={serviceErrorMessage(query.error, 'The purchase could not be loaded.')} />
  const { purchase, invoice, payment, sessionEvents } = query.data?.data ?? {}
  if (!purchase) return null
  const money = (n: number | string) => formatCurrency(Number(n), purchase.currency)
  return (
    <div className="space-y-6">
      <Link href="/gym/services/purchases" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />All purchases</Link>
      <Card><CardContent className="space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold" data-testid="purchase-title">{purchase.serviceName ?? 'Service'}{purchase.optionName ? ` · ${purchase.optionName}` : ''}</h3>
            {purchase.memberName && <p className="text-sm text-muted-foreground">{purchase.memberName}</p>}
          </div>
          <Badge variant={purchase.status === 'ACTIVE' ? 'default' : 'secondary'} data-testid="purchase-status">{PURCHASE_STATUS_LABEL[purchase.status] ?? purchase.status}</Badge>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Amount</dt><dd className="font-medium">{money(purchase.amount)}</dd></div>
          <div><dt className="text-muted-foreground">Sessions left</dt><dd className="font-medium" data-testid="sessions-left">{purchase.remainingSessions ?? 'Not counted'}</dd></div>
          {purchase.periodStart && <div><dt className="text-muted-foreground">Valid</dt><dd className="font-medium">{formatDate(purchase.periodStart)}{purchase.periodEnd ? ` to ${formatDate(purchase.periodEnd)}` : ''}</dd></div>}
          {payment && <div><dt className="text-muted-foreground">Payment</dt><dd className="font-medium" data-testid="payment-state">{PAYMENT_STATE_LABEL[payment.status] ?? payment.status}{payment.method ? ` · ${payment.method.replace(/_/g, ' ')}` : ''}</dd></div>}
          {purchase.trainerName && <div><dt className="text-muted-foreground">Trainer</dt><dd className="font-medium" data-testid="purchase-trainer">{purchase.trainerName}</dd></div>}
        </dl>
        {purchase.status === 'PENDING' && !payment && <p className="text-sm text-muted-foreground">Waiting for payment. The service starts once the payment is verified.</p>}
      </CardContent></Card>
      {invoice && (
        <Card><CardContent className="space-y-2 p-5" data-testid="purchase-invoice">
          <p className="text-sm font-medium">Invoice {invoice.invoiceNo} · {invoice.status}</p>
          <PriceLines lines={(invoice.lines ?? []) as never[]} total={invoice.totalAmount} currency={invoice.currency ?? purchase.currency} testIdPrefix="invoice-line" />
        </CardContent></Card>
      )}
      {sessionEvents && sessionEvents.length > 0 && (
        <Card><CardContent className="space-y-2 p-5" data-testid="session-events">
          <p className="text-sm font-medium">History</p>
          <ul className="divide-y text-sm">
            {sessionEvents.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid={`session-event-${e.id}`}>
                <span><span className="font-medium">{SESSION_EVENT_LABEL[e.eventType] ?? e.eventType}</span>{e.quantity ? ` · ${e.quantity}` : ''}{e.reason ? ` · ${e.reason}` : ''}</span>
                <span className="text-xs text-muted-foreground">{e.beforeBalance != null && e.afterBalance != null ? `${e.beforeBalance} → ${e.afterBalance} · ` : ''}{formatDate(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        </CardContent></Card>
      )}
      <PurchaseActions purchase={{ ...purchase, paymentId: purchase.paymentId ?? payment?.id ?? null }} onChanged={() => query.refetch()} />
    </div>
  )
}

export default function ServicePurchasePage() {
  const params = useParams<{ id: string }>()
  return <ServicesShell title="Purchase" tabs={false}><PurchaseBody purchaseId={params.id} /></ServicesShell>
}
