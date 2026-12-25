import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { plansApi } from '@/lib/api/plans'
import { useBranchNames } from '@/hooks/use-branch-names'
import { isSellablePlan, planChoiceLabel } from '@/lib/plans/plan-choice'

/** The active FAMILY pricing options of the plans at one branch: the only ones a family plan or a renewal may use. */
export function useFamilyOptions(branchId: string) {
  const branchNames = useBranchNames(!!branchId)
  const plans = useQuery({ queryKey: ['family-plan-options', branchId], queryFn: () => plansApi.getHostPlans(branchId), enabled: !!branchId })
  const options = useMemo(() => { const sellable = (plans.data?.data?.plans ?? []).filter(isSellablePlan); return sellable.flatMap((p) =>
    (p.pricingOptions ?? []).filter((o) => o.membershipType === 'FAMILY' && o.status === 'ACTIVE')
      .map((o) => ({ id: o.id, label: [planChoiceLabel(p, sellable, { branchNames }), o.displayName, o.durationLabel].filter(Boolean).join(' · ') })) ) }, [plans.data, branchNames])
  return { options, loading: plans.isLoading }
}
