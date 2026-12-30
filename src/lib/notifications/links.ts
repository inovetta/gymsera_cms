/**
 * Where a notification's `deepLink` leads in the CMS.
 *
 * The server writes mobile routes (`/host/subscriptions`, `/host/today`, `/staff/dashboard`, …;
 * grep `deepLink:` in gymsera_be/src). Pushing those into the CMS router would open a 404, so
 * each is mapped to the CMS page that shows the same thing. A link with no CMS counterpart (the
 * traveler screens, the host inbox: R-18) returns null: the notification is marked read and the
 * person stays where they are.
 */
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'

/**
 * `metadataJson.deepLink = { route, branchId }` is the waiver request list and `deepLinkTarget = { type, id }` the
 * payment or family it is about. An approver decides in the list; without a list route a family opens its page.
 */
function waiverRequestPath(metadata?: Record<string, unknown> | null): string | null {
  const link = metadata?.deepLink
  if (isObject(link) && typeof link.route === 'string' && /joining-fee-waiver-requests\/?$/.test(link.route)) return '/gym/approvals?tab=waivers'
  const target = metadata?.deepLinkTarget
  if (isObject(target) && target.type === 'FAMILY' && typeof target.id === 'string' && /^[\w-]+$/.test(target.id)) return `/gym/family/${target.id}`
  return null
}

export function resolveNotificationPath(
  deepLink: string | null | undefined,
  metadata?: Record<string, unknown> | null
): string | null {
  // A joining-fee waiver request (approval_request) carries no `deepLink` string: its route is in the metadata.
  const waiver = waiverRequestPath(metadata)
  if (waiver) return waiver
  if (!deepLink) return null
  const link = deepLink.trim()
  if (!link.startsWith('/')) return null

  const [path] = link.split('?')

  // Every deep link the server sends (contract v2 A1 G11). Those without a CMS page return null.
  if (path === '/host/today' || path === '/staff/dashboard') return '/dashboard'
  if (path === '/host/subscriptions') return '/gym/subscriptions'
  if (path === '/host/approvals') return '/gym/approvals'
  // The host tab shown as "Gyms" in the app: member subscriptions to approve.
  if (path === '/host/operations') return '/gym/subscriptions'
  if (path === '/host/branches') return '/gym/branches'
  // business_approved → /host/businesses/<id>; organization_approved (first business waiting for proof of
  // premises) → /host/businesses/<id>/documents: Businesses shows the nextStep banner with the upload.
  if (path === '/host/businesses' || /^\/host\/businesses\/[^/]+(\/documents)?$/.test(path)) return '/gym/businesses'
  if (path === '/host/profile') return '/gym/profile'
  if (/^\/host\/branches\/[^/]+\/staff(-requests)?$/.test(path)) return '/gym/team'
  // My Committee reminders (sent only to the person whose committee it is).
  if (path === '/host/committees') return '/gym/committee'
  const committee = /^\/host\/committees\/([^/]+)$/.exec(path)
  if (committee) return `/gym/committee/${committee[1]}`
  // NEW-433: a cancelled service purchase opens that purchase; an option change opens the service.
  const purchase = /^\/host\/services\/purchases\/([^/]+)$/.exec(path)
  if (purchase) return `/gym/services/purchases/${purchase[1]}`
  const service = /^\/host\/services\/([^/]+)$/.exec(path)
  if (service) return `/gym/services/${service[1]}`
  // NEW-434: staff family notifications link to the family. The traveller family routes have no CMS page.
  const family = /^\/host\/families\/([^/]+)$/.exec(path)
  if (family) return `/gym/family/${family[1]}`
  // NEW-435: the partner notifications (added, suspended, joined, limit nearly reached) open that partner.
  const partner = /^\/host\/referrals\/partners\/([^/]+)$/.exec(path)
  if (partner) return `/gym/referrals/partners/${partner[1]}`
  if (path === '/notifications') return '/notifications'
  // `/admin/organizations/<organizationId>` is filled in by the server; the id is a path segment.
  if (/^\/admin\/organizations\/[^/]+$/.test(path)) return path
  if (path === '/admin/plan-payments') return path

  // Already a CMS route.
  if (/^\/(gym|admin|settings)\//.test(path) || path === '/dashboard') return link

  return null
}
