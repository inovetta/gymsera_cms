'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { MemberPicker } from '@/components/features/devices/member-picker'
import { SELECT_CLASS } from '@/components/features/services/select-class'
import { ServicePreview, saleErrorMessage } from '@/components/features/services/service-preview'
import { newIdempotencyKey } from '@/lib/api/idempotency'
import { servicesApi, type SaleMethod, type SaleResult } from '@/lib/api/services'
import { isServiceRequote } from '@/lib/services/errors'
import { PAYMENT_STATE_LABEL, SALE_METHODS, optionLine } from '@/lib/services/view'
import { REQUEST_TIER_NOTE, useServiceAccess, useServiceTier } from '@/hooks/use-service-access'
import { useToast } from '@/hooks/use-toast'
import { formatCurrency } from '@/lib/utils'

/**
 * NEW-433 reception sale. Pick the service, option, quantity and method; the server's price preview is shown;
 * POST /host/services/purchases sends only ids, quantity, method and an idempotency key (no amount, no
 * discount). The key is new for each attempt and reused when the same attempt is retried.
 */
export function SellServicePanel({ branches, memberId: fixedMemberId, memberName, defaultBranchId, onSold }: {
  branches: { id: string; name: string }[]
  /** From a member profile: the member is fixed. */
  memberId?: string
  memberName?: string
  defaultBranchId?: string
  onSold?: (result: SaleResult) => void
}) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const access = useServiceAccess()
  const [branchId, setBranchId] = useState(defaultBranchId ?? branches[0]?.id ?? '')
  const [pickedMember, setPickedMember] = useState({ id: '', name: '' })
  const [serviceId, setServiceId] = useState('')
  const [optionId, setOptionId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [method, setMethod] = useState<SaleMethod>('CASH')
  const [result, setResult] = useState<SaleResult | null>(null)
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null)
  const memberId = fixedMemberId ?? pickedMember.id
  const { tier } = useServiceTier(branchId, 'services.sell')

  const services = useQuery({
    queryKey: ['sell-services', access.organizationId, branchId],
    queryFn: () => servicesApi.list({ branchId, status: 'ACTIVE', limit: 100 }),
    enabled: !!branchId,
    retry: false,
  })
  const list = services.data?.data?.services ?? []
  const service = list.find((s) => s.id === serviceId)
  const options = (service?.pricingOptions ?? []).filter((o) => o.status === 'ACTIVE')
  const qty = Number(quantity)
  const qtyOk = /^\d+$/.test(quantity.trim()) && qty >= 1

  const sell = useMutation({
    mutationFn: () => {
      const fingerprint = [branchId, memberId, serviceId, optionId, qty, method].join('|')
      if (!attempt.current || attempt.current.fingerprint !== fingerprint) attempt.current = { fingerprint, key: newIdempotencyKey() }
      return servicesApi.sell({ memberId, serviceId, optionId, ...(qty > 1 ? { quantity: qty } : {}), method, idempotencyKey: attempt.current.key })
    },
    onSuccess: (res) => {
      attempt.current = null
      const data = res.data
      if (!data) return
      setResult(data)
      queryClient.invalidateQueries({ queryKey: ['service-purchases'] })
      queryClient.invalidateQueries({ queryKey: ['payments'] })
      toast({ title: data.paymentRequired ? 'Sold: awaiting verification' : 'Service sold' })
      onSold?.(data)
    },
    onError: (err) => {
      // The same details can be retried with the same key; a refused-for-this-key sale needs a new one.
      if ((err as { response?: { data?: { code?: string } } })?.response?.data?.code === 'idempotency_key_reuse') attempt.current = null
      if (isServiceRequote(err)) queryClient.invalidateQueries({ queryKey: ['service-preview'] })
    },
  })

  const ready = !!branchId && !!memberId && !!serviceId && !!optionId && qtyOk && tier === 'direct'

  if (result) return <SaleResultView result={result} onAnother={() => { setResult(null); sell.reset() }} />

  return (
    <div className="space-y-4" data-testid="sell-service-panel">
      {branches.length > 1 && (
        <div className="space-y-1.5">
          <Label htmlFor="sell-branch">Branch *</Label>
          <select id="sell-branch" className={SELECT_CLASS} value={branchId} onChange={(e) => { setBranchId(e.target.value); setServiceId(''); setOptionId('') }}>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
      )}
      {fixedMemberId ? (
        <p className="text-sm">Member: <span className="font-medium">{memberName ?? 'This member'}</span></p>
      ) : (
        <>
          <MemberPicker id="sell-member-search" value={pickedMember.id} onChange={(id, name) => setPickedMember({ id, name })} />
          {pickedMember.id && <p className="text-xs text-muted-foreground" data-testid="sell-member-chosen">Selected: {pickedMember.name}</p>}
        </>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="sell-service">Service *</Label>
        <select id="sell-service" className={SELECT_CLASS} value={serviceId} onChange={(e) => { setServiceId(e.target.value); setOptionId('') }}>
          <option value="">{services.isLoading ? 'Loading…' : list.length === 0 ? 'No active services at this branch' : 'Choose a service'}</option>
          {list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {services.isError && <p role="alert" className="text-sm text-destructive">{saleErrorMessage(services.error, 'The services could not be loaded.')}</p>}
      </div>
      {service && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sell-option">Option *</Label>
            <select id="sell-option" className={SELECT_CLASS} value={optionId} onChange={(e) => setOptionId(e.target.value)}>
              <option value="">Choose an option</option>
              {options.map((o) => <option key={o.id} value={o.id}>{optionLine(o)} · {formatCurrency(Number(o.price), o.currency)}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sell-qty">Quantity</Label>
            <Input id="sell-qty" inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="sell-method">Payment method *</Label>
        <select id="sell-method" className={SELECT_CLASS} value={method} onChange={(e) => setMethod(e.target.value as SaleMethod)}>
          {SALE_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </div>
      {serviceId && optionId && qtyOk && <ServicePreview serviceId={serviceId} optionId={optionId} memberId={memberId || undefined} quantity={qty} currency={service?.pricingOptions[0]?.currency} />}
      {tier === 'request' && <p className="text-sm text-muted-foreground" data-testid="tier-note">{REQUEST_TIER_NOTE}</p>}
      {tier === 'off' && <p className="text-sm text-muted-foreground">You are not able to sell services at this branch.</p>}
      {sell.error && <p role="alert" className="text-sm text-destructive" data-testid="sale-error">{saleErrorMessage(sell.error, 'The sale could not be recorded.')}</p>}
      <Button disabled={!ready} loading={sell.isPending} onClick={() => sell.mutate()}>Record sale</Button>
      {!access.sellAt(branchId) && branchId && <p className="text-xs text-muted-foreground">You do not hold the sell permission at this branch.</p>}
    </div>
  )
}

function SaleResultView({ result, onAnother }: { result: SaleResult; onAnother: () => void }) {
  const { purchase, payment, invoice, quote } = result
  const money = (n: number | string) => formatCurrency(Number(n), (invoice?.currency || quote?.currency || purchase.currency) ?? undefined)
  const lines = invoice?.lines ?? quote?.lines ?? []
  return (
    <div className="space-y-4" data-testid="sale-result">
      <div className="rounded-md border bg-muted/40 p-4 space-y-3 text-sm">
        <p className="font-medium">Sale recorded</p>
        <PriceLines lines={lines as never[]} taxLine={quote?.taxLine} total={invoice?.totalAmount ?? quote?.total ?? purchase.amount} currency={invoice?.currency ?? quote?.currency ?? purchase.currency} testIdPrefix="sale-line" />
        {invoice && <p className="text-xs text-muted-foreground" data-testid="sale-invoice">Invoice {invoice.invoiceNo} · {invoice.status}</p>}
        {payment && <p data-testid="sale-payment">Payment of {money(payment.amount)}: <span className="font-medium">{PAYMENT_STATE_LABEL[payment.status] ?? payment.status}</span></p>}
        {result.paymentRequired && (
          <p role="status" className="text-amber-700" data-testid="awaiting-verification">
            Awaiting verification: the money is collected, and the service starts once someone with permission verifies the payment.
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={onAnother}>Sell another</Button>
        <Link href={`/gym/services/purchases/${purchase.id}`} className={buttonVariants({ variant: 'ghost' })}>View purchase</Link>
      </div>
    </div>
  )
}
