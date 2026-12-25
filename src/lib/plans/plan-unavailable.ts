import { QueryCache, QueryClient, MutationCache } from '@tanstack/react-query'
import { serverCode } from '@/lib/api/request-errors'

/** Shown for the server's 422 `plan_not_available` (a sale, quote, renewal, plan change or family call on a plan that is Inactive or archived). */
export const PLAN_NOT_AVAILABLE_COPY = 'This plan is no longer available. Please choose another plan.'

export const isPlanUnavailable = (error: unknown): boolean => serverCode(error) === 'plan_not_available'

/**
 * Every cached plan list a picker or a screen reads. Never a quote key: the failing quote query itself
 * carries `plan_not_available`, and invalidating it would refetch it, fail again and loop.
 */
export const PLAN_LIST_KEYS = [['host-plans'], ['plans'], ['family-plan-options'], ['family-sale-plans'], ['listing-plans'], ['referral-plan-options']] as const

export const refreshPlanLists = (client: QueryClient) => { for (const queryKey of PLAN_LIST_KEYS) client.invalidateQueries({ queryKey }) }

/** The app's query client: a `plan_not_available` from any call refreshes the plan lists, so the plan that went away disappears. */
export function createAppQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 30 * 1000, retry: 1 } },
    queryCache: new QueryCache({ onError: (error) => { if (isPlanUnavailable(error)) refreshPlanLists(client) } }),
    mutationCache: new MutationCache({ onError: (error) => { if (isPlanUnavailable(error)) refreshPlanLists(client) } }),
  })
  return client
}
