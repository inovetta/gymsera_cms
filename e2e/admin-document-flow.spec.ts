import { test, expect, Page, WebSocketRoute } from '@playwright/test';
import { apiPath, json, signIn } from './support/api';

/**
 * NEW-334, end to end: a host uploads proof of premises → the document appears on the admin's
 * organization page through `review_queue_updated` (contract v2 A4 K4), with no manual refresh and well
 * before the 20 s fallback → the admin approves the document → then approves the business. "Updated"
 * shows once, for the host's upload, and never after the admin's own actions (nor after the server's
 * events that follow them).
 *
 * The socket.io server is faked over Playwright's WebSocket routing (Engine.IO v4 frames); the REST
 * API is mocked with the shapes of the real endpoints. Set SHOTS=1 to save the screenshots.
 */
const ORG = '55555555-5555-4555-8555-555555555555';
const BIZ = '66666666-6666-4666-8666-666666666666';
const DOC = '77777777-7777-4777-8777-777777777777';
const SHOTS = process.env.SHOTS ? 'docs/changes/NEW-334-335' : null;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(600); // let the toast finish animating in
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

type Doc = { id: string; type: string; status: string; uploadedAt: string; reviewedAt: string | null; rejectionReason: string | null };
const initial = () => ({
  docs: [] as Doc[],
  businessStatus: 'PENDING',
  kycStatus: 'NOT_SUBMITTED',
  missing: ['PROOF_OF_PREMISES'] as string[],
});
let state = initial();
test.beforeEach(() => { state = initial(); });

const business = () => ({
  id: BIZ, organizationId: ORG, name: 'Iron Works Gulberg', status: state.businessStatus, kycStatus: state.kycStatus,
  businessVerified: false, heldFirstBranch: true, missingForApproval: state.missing, genderType: 'MIXED',
  averageRating: '0', isFeatured: false,
});
const organization = () => ({
  id: ORG, organizationName: 'Iron Works', status: 'ACTIVE', kycStatus: 'APPROVED', email: 'owner@example.test',
  createdAt: '2026-11-29T09:00:00Z', approvalPhotos: [],
  businesses: [{ id: BIZ, name: 'Iron Works Gulberg', status: state.businessStatus, kycStatus: state.kycStatus, businessVerified: false }],
});

/** Engine.IO v4 / socket.io v4 over a routed WebSocket: open, connect, then events on demand. */
function fakeSocketServer(page: Page) {
  const sockets: WebSocketRoute[] = [];
  return {
    async install() {
      await page.routeWebSocket(/\/socket\.io\//, (ws) => {
        sockets.push(ws);
        ws.send(JSON.stringify({ sid: 'e2e', upgrades: [], pingInterval: 600000, pingTimeout: 600000, maxPayload: 1000000 }).replace(/^/, '0'));
        ws.onMessage((message) => {
          if (typeof message === 'string' && message.startsWith('40')) ws.send('40{"sid":"e2e-socket"}');
        });
      });
    },
    connected: () => sockets.length > 0,
    emit(event: string, payload: unknown) {
      for (const ws of sockets) ws.send(`42${JSON.stringify([event, payload])}`);
    },
  };
}

test('host uploads proof of premises → it appears live → admin approves the document, then the business', async ({ page }) => {
  const server = fakeSocketServer(page);
  await server.install();

  const calls: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const path = apiPath(route);
    const method = route.request().method();
    if (method !== 'GET') calls.push(`${method} ${path}`);
    if (path === `/admin/organizations/${ORG}`) return json(route, { organization: organization() });
    if (path === `/admin/organizations/${ORG}/subscriptions`) return json(route, { subscriptions: [] });
    if (path === `/organizations/${ORG}/kyc-documents`) return json(route, []);
    if (path === `/admin/businesses/${BIZ}`) return json(route, { business: business() });
    if (path === `/admin/businesses/${BIZ}/documents`) return json(route, { documents: state.docs });
    if (path === `/admin/businesses/${BIZ}/documents/${DOC}/approve` && method === 'POST') {
      state.docs = state.docs.map((d) => ({ ...d, status: 'APPROVED', reviewedAt: new Date().toISOString() }));
      state.kycStatus = 'APPROVED';
      return json(route, { document: state.docs[0] });
    }
    if (path === `/admin/businesses/${BIZ}/approve` && method === 'POST') {
      state.businessStatus = 'ACTIVE';
      return json(route, { business: business() });
    }
    if (path === '/review-queue' || path === '/admin/review-queue') return json(route, { items: [], page: 1, total: 0 });
    if (path === '/notifications/unread-count') return json(route, { unreadCount: 0 });
    if (path === '/notifications') return json(route, { notifications: [] });
    return json(route, {});
  });

  await signIn(page, 'PLATFORM_ADMIN');
  // Count every "Updated" toast that appears, even one that closes again.
  await page.addInitScript(() => {
    (window as unknown as { __updatedToasts: number }).__updatedToasts = 0;
    new MutationObserver((records) => {
      for (const r of records) r.addedNodes.forEach((n) => {
        if (n instanceof HTMLElement && [n, ...n.querySelectorAll('*')].some((e) => e.childElementCount === 0 && e.textContent === 'Updated')) {
          (window as unknown as { __updatedToasts: number }).__updatedToasts += 1;
        }
      });
    }).observe(document, { childList: true, subtree: true });
  });
  const updatedToasts = () => page.evaluate(() => (window as unknown as { __updatedToasts: number }).__updatedToasts);

  await page.goto(`/admin/organizations/${ORG}`);
  // The first business waits in the card at the top of the organization page.
  const panel = page.getByTestId('first-business-approval').getByTestId(`business-review-${BIZ}`);
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('review-missing')).toContainText('Proof of premises');
  await expect(panel.getByTestId(`business-doc-${DOC}`)).toHaveCount(0);
  await expect.poll(server.connected).toBe(true);
  await shot(page, '5-flow-1-waiting-for-proof');

  // The host uploads proof of premises (POST /host/businesses/:id/kyc-documents); the server emits K4.
  state.docs = [{ id: DOC, type: 'PROOF_OF_PREMISES', status: 'PENDING', uploadedAt: new Date().toISOString(), reviewedAt: null, rejectionReason: null }];
  state.kycStatus = 'PENDING';
  state.missing = [];
  server.emit('review_queue_updated', {
    kind: 'BUSINESS', change: 'document_uploaded', organizationId: ORG, businessId: BIZ,
    documentIds: [DOC], documentType: 'PROOF_OF_PREMISES', at: new Date().toISOString(),
  });

  // Realtime, not the 20 s fallback: it must show within 5 s.
  const doc = panel.getByTestId(`business-doc-${DOC}`);
  await expect(doc).toBeVisible({ timeout: 5000 });
  await expect(doc).toContainText('Proof of premises');
  await expect(doc).toContainText('Pending');
  await expect(page.getByText('Updated', { exact: true })).toBeVisible();
  await expect(panel.getByTestId('review-missing')).toHaveCount(0);
  await shot(page, '6-flow-2-document-arrived-live');

  // The admin approves the document; the server then emits document_reviewed.
  await doc.getByRole('button', { name: 'Approve Proof of premises' }).click();
  await expect(page.getByText('Document approved', { exact: true })).toBeVisible();
  await expect(doc).toContainText('Approved');
  server.emit('review_queue_updated', {
    kind: 'BUSINESS', change: 'document_reviewed', organizationId: ORG, businessId: BIZ,
    documentIds: [DOC], documentType: 'PROOF_OF_PREMISES', status: 'APPROVED', at: new Date().toISOString(),
  });

  // Then the business; the server emits approved.
  await panel.getByRole('button', { name: /approve business/i }).click();
  await expect(page.getByText('Business approved', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: /approve business/i })).toHaveCount(0);
  server.emit('review_queue_updated', {
    kind: 'BUSINESS', change: 'approved', organizationId: ORG, businessId: BIZ, status: 'ACTIVE', at: new Date().toISOString(),
  });
  await page.waitForTimeout(1500);
  await shot(page, '7-flow-3-document-and-business-approved');

  expect(calls).toEqual([
    `POST /admin/businesses/${BIZ}/documents/${DOC}/approve`,
    `POST /admin/businesses/${BIZ}/approve`,
  ]);
  // One "Updated": the host's upload. None for the admin's own two approvals or their server events.
  expect(await updatedToasts()).toBe(1);
});

test('an event for another organization does not refetch this organization page', async ({ page }) => {
  const server = fakeSocketServer(page);
  await server.install();
  let orgFetches = 0;
  await page.route('**/api/v1/**', async (route) => {
    const path = apiPath(route);
    if (path === `/admin/organizations/${ORG}`) { orgFetches += 1; return json(route, { organization: organization() }); }
    if (path === `/admin/businesses/${BIZ}`) return json(route, { business: business() });
    if (path === `/admin/businesses/${BIZ}/documents`) return json(route, { documents: [] });
    if (path === '/notifications/unread-count') return json(route, { unreadCount: 0 });
    if (path === '/notifications') return json(route, { notifications: [] });
    return json(route, {});
  });
  await signIn(page, 'PLATFORM_ADMIN');
  await page.goto(`/admin/organizations/${ORG}`);
  await expect(page.getByText('Iron Works').first()).toBeVisible();
  await expect.poll(server.connected).toBe(true);
  const before = orgFetches;

  server.emit('review_queue_updated', { kind: 'ORGANIZATION', change: 'submitted', organizationId: '99999999-9999-4999-8999-999999999999', at: new Date().toISOString() });
  await page.waitForTimeout(1500);
  expect(orgFetches).toBe(before);

  server.emit('review_queue_updated', { kind: 'ORGANIZATION', change: 'document_uploaded', organizationId: ORG, documentIds: ['d'], at: new Date().toISOString() });
  await expect.poll(() => orgFetches).toBeGreaterThan(before);
});
