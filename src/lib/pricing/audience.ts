import type { GenderScope } from '@/lib/members/gym-gender'
import type { PlanAudience } from '@/lib/pricing/types'

/** Shown when a plan with current members has its audience changed (contract §6). */
export const AUDIENCE_CHANGE_WARNING = 'Existing members are not affected; it only changes who can buy from now on.'

/** Under the plan form's Audience field: how audience meets the member's gender (ACCOUNT-GENDER). */
export const AUDIENCE_HINT = "Everyone is open to all members. Women and Men plans need the member's gender; members who prefer not to say can only buy Everyone plans."

/**
 * The audiences this staff member may write. Unrestricted staff may choose any; restricted staff
 * (NEW-427 gender scope) may write only the plan whose audience equals their scope, never
 * Everyone and never the other gender. The server enforces it; this only hides what it would refuse.
 */
export function audienceChoices(scope: GenderScope): PlanAudience[] {
  if (scope === 'FEMALE_ONLY') return ['WOMEN']
  if (scope === 'MALE_ONLY') return ['MEN']
  return ['EVERYONE', 'WOMEN', 'MEN']
}

/** What a restricted staff member may filter the list by: their own audience and Everyone (the server's read scope). */
export function audienceFilterChoices(scope: GenderScope): PlanAudience[] {
  if (scope === 'FEMALE_ONLY') return ['EVERYONE', 'WOMEN']
  if (scope === 'MALE_ONLY') return ['EVERYONE', 'MEN']
  return ['EVERYONE', 'WOMEN', 'MEN']
}

/**
 * The staff member's single restricted gender scope, from `meta.genderScope` of GET /membership-plans/host
 * (WOMEN, MEN, or null for no restriction). It needs no members permission.
 */
export function scopeFromPlanList(response: unknown): GenderScope {
  const scope = (response as { meta?: { genderScope?: unknown } } | null | undefined)?.meta?.genderScope
  return scope === 'WOMEN' ? 'FEMALE_ONLY' : scope === 'MEN' ? 'MALE_ONLY' : 'BOTH'
}
