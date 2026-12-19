'use client'

import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { paymentsApi } from '@/lib/api/payments'
import { formatMoney } from '@/lib/money'
import { paymentState } from '@/lib/payments/status'
import { formatDate } from '@/lib/utils'

interface Props {
  /** The payment just verified; null keeps the dialog closed. */
  paymentId: string | null
  gymName?: string | null
  branchName?: string | null
  onClose: () => void
}

/** NEW-423: the receipt for a verified payment, from the payment as the server has it. */
export function ReceiptDialog({ paymentId, gymName, branchName, onClose }: Props) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['payments', 'receipt', paymentId],
    queryFn: () => paymentsApi.getPayment(paymentId!),
    enabled: !!paymentId,
  })
  const payment = data?.data?.payment

  const print = () => {
    // The class limits the printout to the receipt (globals.css).
    document.body.classList.add('printing-receipt')
    window.print()
    document.body.classList.remove('printing-receipt')
    // A record of the print for "never got a receipt" disputes; printing does not depend on it.
    paymentsApi.markPrinted(paymentId!).catch(() => {})
  }

  const rows: [string, string | null | undefined][] = payment
    ? [
        ['Receipt no.', payment.id.slice(0, 8).toUpperCase()],
        ['Member', payment.user?.fullName],
        // NEW-424: a member with no email is found on the receipt by their member code.
        ...(payment.user?.noContact === true ? ([['Member code', payment.user?.memberCode]] as [string, string | null | undefined][]) : []),
        // NEW-433: a service payment names what it paid for, from the server's context.
        ...(payment.paymentFor === 'SERVICE'
          ? ([
              ['For', [payment.servicePurchase?.serviceName, payment.servicePurchase?.optionName].filter(Boolean).join(' · ') || 'Service'],
              ['Invoice no.', payment.invoice?.invoiceNo],
            ] as [string, string | null | undefined][])
          : []),
        ['Amount', formatMoney(payment.amount, payment.currency || 'PKR')],
        ['Method', payment.method?.replace(/_/g, ' ')],
        ['Status', paymentState(payment).label],
        ['Business day', payment.businessDate],
        ['Collected by', payment.collector?.fullName],
        ['Verified by', payment.verifiedByName],
        ['Verified on', payment.verifiedAt ? formatDate(payment.verifiedAt) : null],
      ]
    : []

  return (
    <Dialog open={!!paymentId} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Payment receipt</DialogTitle>
        </DialogHeader>
        {isLoading && <Skeleton className="h-40 w-full" />}
        {isError && (
          <p className="text-sm text-destructive" role="alert">
            The payment is verified, but its receipt did not load.{' '}
            <Button variant="link" size="sm" className="h-auto p-0" onClick={() => refetch()}>Try again</Button>
          </p>
        )}
        {payment && (
          <div data-receipt data-testid="payment-receipt" className="text-sm">
            <p className="font-semibold">{gymName}</p>
            {branchName && <p className="text-muted-foreground">{branchName}</p>}
            <dl className="mt-3 space-y-1">
              {rows.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-right font-medium">{value || '—'}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button onClick={print} disabled={!payment}>Print</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
