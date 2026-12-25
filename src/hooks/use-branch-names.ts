import { useQuery } from '@tanstack/react-query'
import { organizationsApi } from '@/lib/api/organizations'

/**
 * Branch id to name. The host plan list sends `branchId` but not the branch's name, so labels look it up here
 * (the same ['branches'] query the Plans page already uses).
 */
export function useBranchNames(enabled = true): Record<string, string> {
  const { data } = useQuery({ queryKey: ['branches'], queryFn: () => organizationsApi.getBranches(), enabled, retry: false })
  return Object.fromEntries((data?.data?.branches ?? []).map((b) => [b.id, b.branchName]))
}
