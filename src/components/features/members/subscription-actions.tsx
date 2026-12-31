'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DollarSign, CheckCircle, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LifecycleQuoteDialog } from '@/components/features/pricing/lifecycle-quote-dialog'
import { CollectionMode, RecordCollectionDialog } from '@/components/features/payments/record-collection-dialog'
import { useGymAccess } from '@/hooks/use-gym-access'
import { holdsAtBranch } from '@/lib/access/menu'
import { subscriptionsApi } from '@/lib/api/subscriptions'
import { isOpenPayment } from '@/lib/payments/status'
import { ACTION_LABELS, isAllowed, readAllowedActions } from '@/lib/subscriptions/allowed-actions'
import { lifecycleAllowed, type LifecycleKind, type MemberGender } from '@/lib/subscriptions/lifecycle'
import type { MemberSubscription, Payment } from '@/types'

const LABEL: Record<LifecycleKind, string> = { renew: 'Renew', changePlan: 'Change plan', upgrade: 'Upgrade' }

/**
 * Renew, change plan and upgrade one membership from the member profile, for every member (a member with no email
 * and no phone included: the routes address the membership, not the member's contact). The price is the server's
 * quote; applying creates a pending payment, which is collected here with the same Record collection / Collect and
 * verify dialog as the Subscriptions page.
 */
export function MemberSubscriptionActions({ subscription, memberName, memberGender, accountManaged }: {
  subscription: MemberSubscription
  memberName?: string | null
  memberGender?: MemberGender
  accountManaged?: boolean
}) {
  const { organization } = useGymAccess()
  const queryClient = useQueryClient()
  const [kind, setKind] = useState<LifecycleKind | null>(null)
  const [collect, setCollect] = useState<{ payment: Payment; mode?: CollectionMode } | null>(null)

  const detailKey = ['subscription-detail', subscription.id]
  const detail = useQuery({ queryKey: detailKey, queryFn: () => subscriptionsApi.getStaffSubscription(subscription.id), retry: false })
  const data = detail.data?.data
  const allowed = readAllowedActions(data)
  const latest: Payment | null = data?.payments?.[0] ?? null
  const open = latest && isOpenPayment(latest.status) ? latest : null
  const holds = (permission: string) => holdsAtBranch(organization, subscription.branchId, permission)

  const mayRecord = !!open && !!allowed && isAllowed(allowed, 'recordCollection')
  const mayCollectAndVerify = !!open && !!allowed && isAllowed(allowed, 'collectAndVerify')
  const kinds = (['renew', 'changePlan', 'upgrade'] as const).filter((k) => lifecycleAllowed(k, allowed, subscription, holds))

  // After the server took it: read the membership again and go straight to collecting the new payment.
  const applied = async (how: 'direct' | 'approval') => {
    if (how !== 'direct') return
    try {
      const fresh = await queryClient.fetchQuery({ queryKey: detailKey, queryFn: () => subscriptionsApi.getStaffSubscription(subscription.id), staleTime: 0 })
      const freshAllowed = readAllowedActions(fresh.data)
      const payment = fresh.data?.payments?.[0]
      if (payment && isOpenPayment(payment.status) && freshAllowed) {
        if (isAllowed(freshAllowed, 'recordCollection')) setCollect({ payment, mode: 'record' })
        else if (isAllowed(freshAllowed, 'collectAndVerify')) setCollect({ payment, mode: 'collectAndVerify' })
      }
    } catch { /* the buttons below still offer the collection */ }
  }

  if (!kinds.length && !mayRecord && !mayCollectAndVerify) return null
  return (
    <div className="flex flex-wrap justify-end gap-1" data-testid={`subscription-actions-${subscription.id}`} onClick={(e) => e.stopPropagation()}>
      {mayRecord && (
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setCollect({ payment: open!, mode: 'record' })}>
          <DollarSign className="mr-1 h-3.5 w-3.5" />{ACTION_LABELS.recordCollection}
        </Button>
      )}
      {mayCollectAndVerify && (
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setCollect({ payment: open!, mode: 'collectAndVerify' })}>
          <CheckCircle className="mr-1 h-3.5 w-3.5" />{ACTION_LABELS.collectAndVerify}
        </Button>
      )}
      {kinds.map((k) => (
        <Button key={k} size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setKind(k)}>
          {k === 'renew' && <RefreshCw className="mr-1 h-3.5 w-3.5" />}{LABEL[k]}
        </Button>
      ))}
      {kind && (
        <LifecycleQuoteDialog
          open
          onOpenChange={(o) => !o && setKind(null)}
          kind={kind}
          subscriptionId={subscription.id}
          branchId={subscription.branchId}
          memberUserId={subscription.userId}
          currentPlanId={subscription.membershipPlanId}
          currency={latest?.currency}
          memberGender={memberGender}
          accountManaged={accountManaged}
          onApplied={applied}
        />
      )}
      <RecordCollectionDialog
        payment={collect?.payment ?? null}
        branchId={subscription.branchId}
        memberName={memberName}
        mode={collect?.mode}
        onClose={() => setCollect(null)}
      />
    </div>
  )
}
