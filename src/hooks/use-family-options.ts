import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { plansApi } from '@/lib/api/plans'

/** The active FAMILY pricing options of the plans at one branch: the only ones a family plan or a renewal may use. */
export function useFamilyOptions(branchId: string) {
  const plans = useQuery({ queryKey: ['family-plan-options', branchId], queryFn: () => plansApi.getHostPlans(branchId), enabled: !!branchId })
  const options = useMemo(() => (plans.data?.data?.plans ?? []).flatMap((p) =>
    (p.pricingOptions ?? []).filter((o) => o.membershipType === 'FAMILY' && o.status === 'ACTIVE')
      .map((o) => ({ id: o.id, label: [p.name, o.displayName, o.durationLabel].filter(Boolean).join(' · ') }))), [plans.data])
  return { options, loading: plans.isLoading }
}
