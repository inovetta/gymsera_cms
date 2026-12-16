import { z } from 'zod'
import type { CreatePlanPayload, UpdatePlanPayload } from '@/lib/api/plans'

/**
 * The plan form's fields and the bodies it sends. Moved out of the Plans page when create and edit
 * became full pages (NEW-432); nothing about the fields or the bodies changed (NEW-400 still holds).
 */
export const planSchema = z.object({
  name: z.string().min(2, 'Name required'),
  description: z.string().optional(),
  branchId: z.string().optional(),
  durationType: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']),
  durationValue: z.coerce.number().min(1),
  price: z.coerce.number().min(0),
  joiningFee: z.coerce.number().min(0),
  securityFee: z.coerce.number().min(0),
  // NEW-400: empty = unlimited (null). Coercing '' or null gave 0, which the API refuses (min 1).
  visitLimit: z.preprocess(
    (v) => (v === '' || v === undefined ? null : v),
    z.coerce.number().int('Whole number').min(1, 'At least 1, or leave empty').nullable()
  ),
  freezeLimitDays: z.coerce.number().min(0),
  isTrial: z.boolean(),
  // NEW-112: Show to Travellers. On by default, as in the app (create_or_edit_plan_dialog.dart).
  isPublic: z.boolean(),
  // NEW-432: who may buy it. Future purchases only; current members keep their membership.
  audience: z.enum(['EVERYONE', 'WOMEN', 'MEN']),
})

export type PlanForm = z.infer<typeof planSchema>

export const EMPTY_PLAN_FORM: PlanForm = {
  name: '', description: '', branchId: 'gym-wide', durationType: 'MONTHLY', durationValue: 1,
  price: 0, joiningFee: 0, securityFee: 0, visitLimit: null, freezeLimitDays: 0, isTrial: false, isPublic: true, audience: 'EVERYONE',
}

/** NEW-400: the fields PATCH /membership-plans/:id declares. The route refuses any other (a plan keeps its branch). */
export const updatePayload = (v: PlanForm, originalAudience?: PlanForm['audience']): UpdatePlanPayload => ({
  name: v.name,
  description: v.description,
  durationType: v.durationType,
  durationValue: v.durationValue,
  price: v.price,
  joiningFee: v.joiningFee,
  securityFee: v.securityFee,
  visitLimit: v.visitLimit,
  freezeLimitDays: v.freezeLimitDays,
  isTrial: v.isTrial,
  isPublic: v.isPublic,
  // NEW-432: only when it changes (an edit) or is not the default (a create), so a plan that never
  // had an audience, or an older server, sees exactly the body it saw before.
  ...(v.audience !== (originalAudience ?? 'EVERYONE') ? { audience: v.audience } : {}),
})

export const createPayload = (v: PlanForm): CreatePlanPayload => ({
  ...(updatePayload(v) as CreatePlanPayload),
  branchId: v.branchId === 'gym-wide' ? undefined : v.branchId || undefined,
})
