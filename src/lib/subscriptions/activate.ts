import { httpStatus, serverCode } from '@/lib/api/request-errors'
import { knownPricingError } from '@/lib/pricing/errors'

/** Activating without a payment needs this at the membership's branch. The API decides. */
export const ACTIVATE_WITHOUT_PAYMENT_PERMISSION = 'payments.verify'

export const ACTIVATE_DENIED = 'You do not have permission to activate a membership without payment here.'

/** The text of a refused POST /subscriptions/staff/:id/activate. */
export const activateErrorMessage = (error: any): string =>
  httpStatus(error) === 403 && serverCode(error) === 'permission_denied'
    ? ACTIVATE_DENIED
    : knownPricingError(error) ?? error?.response?.data?.message ?? 'Failed'
