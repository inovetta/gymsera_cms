'use client'

import { FamilySalePanel } from '@/components/features/family/family-sale-panel'
import { FamilyShell } from '@/components/features/family/family-shell'
import { NoAccess } from '@/components/features/no-access'
import { useFamilyAccess } from '@/hooks/use-family-access'

export default function FamilySellPage() {
  const access = useFamilyAccess()
  return (
    <FamilyShell title="New family" allowSell description="Sell one family membership: one payer, one payment, a membership for each person.">
      {access.createBranches.length === 0 ? <NoAccess what="Selling family memberships" needs="Add members" /> : <FamilySalePanel />}
    </FamilyShell>
  )
}
