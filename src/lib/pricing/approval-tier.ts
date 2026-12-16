import apiClient from '@/lib/api/client'
import type { ApiResponse } from '@/types'
import { httpStatus } from '@/lib/api/request-errors'

/** What the server says about one action key for this person at one branch (GET /actions/available). */
export type ActionTier = 'DIRECT' | 'REQUEST' | 'OFF'

export type LifecycleActionKind = 'renew' | 'changePlan' | 'upgrade'

/** The action key whose tier decides each lifecycle action (the same mapping the app uses). */
export const TIER_KEY: Record<LifecycleActionKind, string> = {
  renew: 'subscriptions.create',
  changePlan: 'subscriptions.plan.change',
  upgrade: 'subscriptions.plan.change',
}

/** The `actionType` of POST /staff/branches/:branchId/action-requests. */
export const REQUEST_TYPE: Record<LifecycleActionKind, 'renew' | 'change_plan' | 'upgrade'> = {
  renew: 'renew',
  changePlan: 'change_plan',
  upgrade: 'upgrade',
}

export const actionsApi = {
  available: async (branchId: string): Promise<ApiResponse<{ actions: { actionKey: string; tier: ActionTier }[] }>> => {
    const { data } = await apiClient.get('/actions/available', { params: { branchId } })
    return data
  },

  /** An approval request for a quoted renewal, plan change or upgrade. The quote fields travel in the payload. */
  submitRequest: async (branchId: string, actionType: 'renew' | 'change_plan' | 'upgrade', payload: Record<string, unknown>): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.post(`/staff/branches/${branchId}/action-requests`, { actionType, payload })
    return data
  },
}

/**
 * Which route a lifecycle action takes. Only an explicit DIRECT reaches the apply route. REQUEST, a missing
 * key, an unknown tier, or a lookup that failed all go through approval: an unknown tier is never read as direct.
 * OFF means the person may not do it at all.
 */
export type LifecycleRoute = 'direct' | 'approval' | 'off'

export function routeFor(kind: LifecycleActionKind, lookup: { actions?: { actionKey: string; tier?: string }[] } | null | undefined): LifecycleRoute {
  const tier = lookup?.actions?.find((a) => a.actionKey === TIER_KEY[kind])?.tier
  if (tier === 'DIRECT') return 'direct'
  if (tier === 'OFF') return 'off'
  return 'approval'
}

/** A direct apply the server refused for permission: nothing happened, so asking for approval is safe. */
export const refusedForPermission = (error: unknown): boolean => httpStatus(error) === 403
