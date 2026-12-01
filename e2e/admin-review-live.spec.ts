import { test, expect, Page } from '@playwright/test';
import { apiPath, json, signIn } from './support/api';

/**
 * NEW-334: the review queue and the organization page follow a host's upload / submission without a
 * manual refresh. Here the socket is aborted, so this checks the 20 s visible-tab fallback; the
 * realtime path (`review_queue_updated`) is in admin-document-flow.spec.ts. A small "Updated" toast
 * shows. NEW-335: the approve dialog shows each photo once (the server lists the cover once, contract
 * v2 A4 K2), and Remove makes one call; "already removed" (404 photo_not_found) is not an error.
 * Set SHOTS=1 to save the screenshots for the PR.
 */
const ORG = '33333333-3333-4333-8333-333333333333';
const SHOTS = process.env.SHOTS ? 'docs/changes/NEW-334-335' : null;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(600); // let the dialog / toast finish animating in
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
};

const item = (name: string, submittedAt: string) => ({
  kind: 'ORGANIZATION', organizationId: ORG, name, status: 'PENDING_REVIEW', kycStatus: 'PENDING', submittedAt,
});

const svg = (fill: string, text: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="${fill}"/><text x="300" y="215" font-family="sans-serif" font-size="48" fill="#fff" text-anchor="middle">${text}</text></svg>`)}`;
const COVER = svg('#0f766e', 'Main hall');
const LOGO = svg('#1e293b', 'Logo');
const WEIGHTS = svg('#7c3aed', 'Weights');
/** As the server lists them (A4 K2): the cover once, in its place among the photos. */
const PHOTOS = [
  { url: LOGO, kind: 'logo' },
  { url: COVER, kind: 'cover' },
  { url: WEIGHTS, kind: 'gallery' },
];
type State = { queue: unknown[]; kyc: string; photos: { url: string; kind: string }[] };
let state: State;
const organization = (kycStatus: string) => ({
  id: ORG, organizationName: 'Iron Works', businessName: 'Iron Works', status: 'PENDING_REVIEW', kycStatus,
  email: 'owner@example.test', createdAt: '2026-11-29T09:00:00Z', businesses: [],
  approvalPhotos: state.photos,
});

async function routeAdmin(page: Page, deletes: string[] = []) {
  await page.route('**/api/v1/**', async (route) => {
    const path = apiPath(route);
    if (path === `/admin/organizations/${ORG}/approval-photos` && route.request().method() === 'DELETE') {
      deletes.push(route.request().postDataJSON()?.imageUrl);
      // Someone else removed it first: today's server answers 404 photo_not_found.
      state.photos = state.photos.filter((p) => p.url !== COVER);
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'This photo is not on this application.', code: 'photo_not_found' }) });
    }
    if (path === '/admin/review-queue') return json(route, { items: state.queue, page: 1, total: state.queue.length });
    if (path === `/admin/organizations/${ORG}`) return json(route, { organization: organization(state.kyc) });
    if (path === `/admin/organizations/${ORG}/subscriptions`) return json(route, { subscriptions: [] });
    if (path === `/organizations/${ORG}/kyc-documents`) return json(route, []);
    if (path === '/notifications/unread-count') return json(route, { unreadCount: 0 });
    if (path === '/notifications') return json(route, { notifications: [] });
    return json(route, {});
  });
}

test.describe('Admin review pages stay current (NEW-334, NEW-335)', () => {
  test('the review queue shows a new submission without a refresh, with an "Updated" toast', async ({ page }) => {
    state = { queue: [item('Iron Works', '2026-11-29T09:00:00Z')], kyc: 'PENDING', photos: PHOTOS };
    await page.clock.install();
    await routeAdmin(page);
    await signIn(page, 'PLATFORM_ADMIN');
    await page.goto('/admin/review-queue');
    await expect(page.getByText('Iron Works')).toBeVisible();
    await shot(page, '1-review-queue-before');

    state.queue = [...state.queue, { ...item('Peak Fitness', '2026-11-30T10:00:00Z'), organizationId: '44444444-4444-4444-8444-444444444444' }];
    await page.clock.fastForward(20_000);
    await expect(page.getByText('Peak Fitness')).toBeVisible();
    await expect(page.getByText('Updated', { exact: true })).toBeVisible();
    await shot(page, '2-review-queue-updated');
  });

  test('the organization page follows a status change; the approve dialog shows each photo once', async ({ page }) => {
    state = { queue: [], kyc: 'PENDING', photos: PHOTOS };
    const deletes: string[] = [];
    await page.clock.install();
    await routeAdmin(page, deletes);
    await signIn(page, 'PLATFORM_ADMIN');
    await page.goto(`/admin/organizations/${ORG}`);
    await expect(page.getByRole('button', { name: /^approve$/i })).toBeVisible();

    let refetched = false;
    page.on('request', (r) => { if (r.url().includes(`/admin/organizations/${ORG}`)) refetched = true; });
    state.kyc = 'APPROVED';
    await page.clock.fastForward(20_000);
    await expect.poll(() => refetched).toBe(true);
    await expect(page.getByText('Updated', { exact: true })).toBeVisible();
    await shot(page, '3-organization-updated');

    await page.getByRole('button', { name: /^approve$/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('img')).toHaveCount(3);
    await expect(dialog.getByText('Cover', { exact: true })).toBeVisible();
    await shot(page, '4-approve-dialog-each-photo-once');

    // Remove the cover: ONE call; the 404 photo_not_found is "already removed", not an error.
    await dialog.getByRole('button', { name: 'Remove photo 2' }).click();
    await expect(dialog.locator('img')).toHaveCount(2);
    expect(deletes).toEqual([COVER]);
    await expect(dialog.getByText(/could not be removed/i)).toHaveCount(0);
  });
});
