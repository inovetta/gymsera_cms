import { test, expect, Page } from '@playwright/test';
import { BRANCH_ID, answerShell, contextFor, fail, json, signIn } from './support/api';

/**
 * NEW-429 (gymsera_be docs/changes/NEW-429.md). No backend is started: every /api/v1 call is
 * answered here with the contract's shapes. The "Freeze requests" tab shows only for a person the
 * queue answers; Approve / Reject / End early / direct freeze send the contract's bodies; the
 * server's coded errors are shown; the freeze dialog fits a 720px-high window.
 */

const SUB_ID = '33333333-3333-4333-8333-333333333333';
const REQ_ID = '55555555-5555-4555-8555-555555555555';
const FREEZE_ID = '66666666-6666-4666-8666-666666666666';
const yes = { allowed: true };
const no = { allowed: false, reason: 'permission_denied' };

const sub = {
  id: SUB_ID, userId: 'u1', branchId: BRANCH_ID, membershipPlanId: 'p1', status: 'ACTIVE', createdByRole: 'GYM_HOST',
  startDate: '2027-01-01', endDate: '2027-02-01', autoRenew: false,
  user: { fullName: 'Ali Raza', email: 'ali@example.test' }, plan: { name: 'Monthly', freezeLimitDays: 14 }, branch: { branchName: 'Uptown' },
};
const pending = {
  id: REQ_ID, subscriptionId: SUB_ID, branchId: BRANCH_ID, memberId: 'u1', memberName: 'Ali Raza', memberCode: 'GE-0042',
  branchName: 'Uptown', planName: 'Monthly', allowanceDays: 14, usedDays: 4, source: 'MEMBER', requestedAt: '2027-01-10T08:00:00.000Z',
  startDate: '2027-01-15', freezeEndDate: '2027-01-21', membershipStartDate: '2027-01-01', membershipEndDate: '2027-02-08',
  requestedDays: 7, approvedDays: null, reason: 'Travelling for work', status: 'PENDING',
};
const historyRow = {
  id: FREEZE_ID, status: 'APPROVED', source: 'MEMBER', startDate: '2027-01-15', endDate: '2027-01-21', requestedDays: 7,
  approvedDays: 7, actualDays: null, reason: 'Surgery', reviewNote: null, isActive: true,
};
const FREEZE_BLOCK = { allowanceDays: 14, usedDays: 4, remainingDays: 10 };

type Opts = {
  role: 'owner' | 'frontDesk' | 'oldServer';
  queue?: any[];
  decide?: (body: any) => { status: number; body: any } | null;
  directFreeze?: { status: number; body: any };
  history?: any[];
  /** the staff list's per-row allowedActions; default follows the role */
  listActions?: any;
  endEarly?: { status: number; body: any };
};
type Calls = { decisions: any[]; freezes: any[]; ends: any[]; queueUrls: string[] };

async function serve(page: Page, o: Opts): Promise<Calls> {
  const calls: Calls = { decisions: [], freezes: [], ends: [], queueUrls: [] };
  let queue = o.queue ?? [pending];
  const owner = o.role === 'owner';
  const context = owner ? contextFor(true, []) : contextFor(false, ['subscriptions.view']);
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (await answerShell(route, path, context)) return;
    if (path === '/subscriptions/staff/freeze-requests' && method === 'GET') {
      calls.queueUrls.push(url.search);
      if (!owner) return fail(route, o.role === 'oldServer' ? 404 : 403, { code: o.role === 'oldServer' ? 'not_found' : 'permission_denied', message: 'no' });
      const status = url.searchParams.get('status');
      return json(route, { requests: queue.filter((r) => !status || r.status === status) });
    }
    const decide = path.match(/^\/subscriptions\/staff\/freeze-requests\/([^/]+)\/decide$/);
    if (decide && method === 'POST') {
      const body = route.request().postDataJSON();
      calls.decisions.push(body);
      const forced = o.decide?.(body);
      if (forced) return fail(route, forced.status, forced.body);
      queue = queue.filter((r) => r.id !== decide[1]);
      return json(route, { request: { ...pending, status: body.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED' } });
    }
    if (path === `/subscriptions/staff/${SUB_ID}/freeze` && method === 'POST') {
      calls.freezes.push(route.request().postDataJSON());
      if (o.directFreeze && o.directFreeze.status >= 400) return fail(route, o.directFreeze.status, o.directFreeze.body);
      return json(route, { status: 'EXECUTED', subscription: sub });
    }
    if (path === `/subscriptions/staff/${SUB_ID}/freezes/${FREEZE_ID}/end-early` && method === 'POST') {
      calls.ends.push(route.request().postDataJSON());
      if (o.endEarly && o.endEarly.status >= 400) return fail(route, o.endEarly.status, o.endEarly.body);
      return json(route, { subscription: sub });
    }
    if (path === '/subscriptions/staff' && method === 'GET') {
      const listActions = o.listActions ?? (o.role === 'oldServer' ? undefined : { cancel: yes, freezeReview: owner ? yes : no });
      return json(route, { subscriptions: [{ ...sub, ...(listActions ? { allowedActions: listActions } : {}) }] }, 200, { pagination: { total: 1, page: 1, totalPages: 1 } });
    }
    if (path === `/subscriptions/staff/${SUB_ID}` && method === 'GET') {
      return json(route, {
        subscription: sub, payments: [], invoice: null,
        ...(o.role === 'oldServer' ? {} : { allowedActions: { cancel: yes, freezeReview: owner ? yes : no } }),
        ...(o.role === 'oldServer' ? {} : { freezes: o.history ?? [], freeze: FREEZE_BLOCK }),
      });
    }
    if (path === '/ledger/today') return json(route, { businessDate: '2027-01-10', ledgerDay: { status: 'OPEN' } });
    return json(route, {});
  });
  await signIn(page, owner || o.role === 'oldServer' ? 'GYM_HOST' : 'MEMBER');
  return calls;
}

const openQueue = async (page: Page) => {
  await page.goto('/gym/subscriptions');
  await page.getByTestId('freeze-requests-tab').click();
  return page.getByTestId('freeze-requests-panel');
};

test.describe('NEW-429 freeze review queue', () => {
  test('owner: the tab shows pending requests with member, plan, days and allowance', async ({ page }) => {
    const calls = await serve(page, { role: 'owner' });
    await page.goto('/gym/subscriptions');
    await expect(page.getByTestId('pending-freezes-badge')).toHaveText('1');
    const panel = await openQueue(page);
    await expect(panel.getByText('Ali Raza')).toBeVisible();
    await expect(panel.getByText('GE-0042')).toBeVisible();
    await expect(panel.getByText('Uptown')).toBeVisible();
    // freeze start and end, and the membership's own end date, each under its own heading
    const row = panel.getByRole('row', { name: /Ali Raza/ });
    const cells = await panel.getByRole('columnheader').allInnerTexts();
    const cell = (h: string) => row.getByRole('cell').nth(cells.indexOf(h));
    await expect(cell('Freeze starts')).toHaveText('Jan 15, 2027');
    await expect(cell('Freeze ends')).toHaveText('Jan 21, 2027');
    await expect(cell('Membership ends')).toHaveText('Feb 08, 2027');
    await expect(panel.getByText('Monthly')).toBeVisible();
    await expect(panel.getByText('Travelling for work')).toBeVisible();
    await expect(panel.getByText('4 used · 10 left of 14')).toBeVisible();
    expect(calls.queueUrls.some((u) => u.includes('status=PENDING'))).toBe(true);
  });

  test('front desk (list says not allowed) and an older server (list says nothing): no tab, and no queue call', async ({ page }) => {
    const calls = await serve(page, { role: 'frontDesk' });
    await page.goto('/gym/subscriptions');
    await expect(page.getByRole('tab', { name: 'Subscriptions' })).toBeVisible();
    await expect(page.getByTestId('freeze-requests-tab')).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(calls.queueUrls).toHaveLength(0);
  });

  test('older server: no tab either', async ({ page }) => {
    await serve(page, { role: 'oldServer' });
    await page.goto('/gym/subscriptions');
    await expect(page.getByText('Ali Raza').first()).toBeVisible();
    await expect(page.getByTestId('freeze-requests-tab')).toHaveCount(0);
  });

  test('approve as asked sends no approvedDays; adjusted days are limited to what is left', async ({ page }) => {
    const calls = await serve(page, { role: 'owner', queue: [pending, { ...pending, id: 'r-2', memberName: 'Sara Khan' }] });
    const panel = await openQueue(page);
    await panel.getByRole('button', { name: 'Approve' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Approve freeze' });
    await expect(dialog).toContainText('10 days of the allowance left');
    await dialog.getByLabel(/Approve for/).fill('11');
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('Only 10 days');
    expect(calls.decisions).toHaveLength(0);
    await dialog.getByLabel(/Approve for/).fill('3');
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(calls.decisions).toEqual([{ decision: 'APPROVE', approvedDays: 3 }]);
    await expect(panel.getByText('Ali Raza')).toHaveCount(0);

    await panel.getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('dialog', { name: 'Approve freeze' }).getByRole('button', { name: 'Approve', exact: true }).click();
    await expect.poll(() => calls.decisions.length).toBe(2);
    expect(calls.decisions[1]).toEqual({ decision: 'APPROVE' });
  });

  test('reject needs a reason, and sends it', async ({ page }) => {
    const calls = await serve(page, { role: 'owner' });
    const panel = await openQueue(page);
    await panel.getByRole('button', { name: 'Reject' }).click();
    const dialog = page.getByRole('dialog', { name: 'Reject freeze' });
    await dialog.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('A reason is required when declining a freeze request');
    expect(calls.decisions).toHaveLength(0);
    await dialog.getByLabel('Reason').fill('Peak season');
    await dialog.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(calls.decisions).toEqual([{ decision: 'REJECT', reason: 'Peak season' }]);
  });

  test('the server refusing a blank reason is shown as freeze_review_reason_required', async ({ page }) => {
    await serve(page, { role: 'owner', decide: () => ({ status: 422, body: { code: 'freeze_review_reason_required' } }) });
    const panel = await openQueue(page);
    await panel.getByRole('button', { name: 'Reject' }).click();
    const dialog = page.getByRole('dialog', { name: 'Reject freeze' });
    await dialog.getByLabel('Reason').fill('x');
    await dialog.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(page.getByText('A reason is required when declining a freeze request.').first()).toBeVisible();
  });

  test('409 freeze_request_decided and 404 not_found are explained and the queue reloads', async ({ page }) => {
    let n = 0;
    const calls = await serve(page, {
      role: 'owner',
      decide: () => (++n === 1
        ? { status: 409, body: { code: 'freeze_request_decided', message: 'Freeze request is no longer pending' } }
        : { status: 404, body: { code: 'not_found', message: 'Not found' } }),
    });
    const panel = await openQueue(page);
    await panel.getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('dialog', { name: 'Approve freeze' }).getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText('Freeze request is no longer pending').first()).toBeVisible();
    const before = calls.queueUrls.length;
    await panel.getByRole('button', { name: 'Approve' }).click();
    await page.getByRole('dialog', { name: 'Approve freeze' }).getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText('This freeze request is no longer available.').first()).toBeVisible();
    await expect.poll(() => calls.queueUrls.length).toBeGreaterThan(before);
  });

  test('the queue offers no End early (only the detail knows which freeze is active)', async ({ page }) => {
    await serve(page, { role: 'owner', queue: [{ ...pending, status: 'APPROVED' }] });
    await page.goto('/gym/subscriptions');
    await page.getByTestId('freeze-requests-tab').click();
    await page.getByRole('combobox', { name: 'Status' }).click();
    await page.getByRole('option', { name: 'Approved' }).click();
    await expect(page.getByTestId('freeze-requests-panel').getByText('Ali Raza')).toBeVisible();
    await expect(page.getByRole('button', { name: /End/ })).toHaveCount(0);
  });
});

test.describe('NEW-429 direct freeze and history in the detail', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  const openDetail = async (page: Page) => {
    await page.goto('/gym/subscriptions');
    await page.getByText('Ali Raza').first().click();
    const detail = page.getByRole('dialog', { name: 'Subscription Detail' });
    await expect(detail).toBeVisible();
    return detail;
  };

  test('owner: new body, no reason needed, allowance shown, dialog fits 720px', async ({ page }) => {
    const calls = await serve(page, { role: 'owner' });
    const detail = await openDetail(page);
    await detail.getByRole('button', { name: 'Freeze', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Freeze Subscription' });
    await expect(dialog.getByTestId('freeze-allowance')).toContainText('4 of 14 freeze days used · 10 left');
    const box = await dialog.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(720);
    await dialog.getByRole('button', { name: 'Freeze', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('Enter the number of days');
    expect(calls.freezes).toHaveLength(0);
    await dialog.getByLabel('Days').fill('7');
    await dialog.getByRole('button', { name: 'Freeze', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(calls.freezes).toHaveLength(1);
    expect(calls.freezes[0]).toEqual({ startDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), days: 7 });
  });

  test('a coded server refusal is shown as the server sent it', async ({ page }) => {
    await serve(page, { role: 'owner', directFreeze: { status: 422, body: { code: 'freeze_allowance_exceeded', message: 'Freeze days exceed the remaining allowance (3 left)' } } });
    const detail = await openDetail(page);
    await detail.getByRole('button', { name: 'Freeze', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Freeze Subscription' });
    await dialog.getByLabel('Days').fill('9');
    await dialog.getByLabel(/Reason/).fill('Injury');
    await dialog.getByRole('button', { name: 'Freeze', exact: true }).click();
    await expect(page.getByText('Freeze days exceed the remaining allowance (3 left)').first()).toBeVisible();
  });

  test('no freeze permission: the Freeze button is hidden by allowedActions; an older server keeps it', async ({ page }) => {
    await serve(page, { role: 'frontDesk' });
    const detail = await openDetail(page);
    await expect(detail.getByRole('button', { name: 'Freeze', exact: true })).toHaveCount(0);
  });

  test('older server (no allowedActions): the Freeze button is still there', async ({ page }) => {
    await serve(page, { role: 'oldServer' });
    const detail = await openDetail(page);
    await expect(detail.getByRole('button', { name: 'Freeze', exact: true })).toBeVisible();
  });

  test('history in the detail: End early only on the freeze the server marks isActive', async ({ page }) => {
    const calls = await serve(page, {
      role: 'owner',
      history: [
        historyRow,
        { ...historyRow, id: 'future', startDate: '2027-03-01', endDate: '2027-03-07', isActive: false },
        { ...historyRow, id: 'old', status: 'COMPLETED', actualDays: 5, isActive: false },
      ],
    });
    const detail = await openDetail(page);
    const history = detail.getByTestId('freeze-history');
    await expect(history).toContainText('Approved');
    await expect(history).toContainText('Completed');
    await expect(history).toContainText('Jan 15, 2027 → Jan 21, 2027');
    await expect(detail.getByRole('button', { name: 'End early' })).toHaveCount(1);
    await detail.getByRole('button', { name: 'End early' }).click();
    const dialog = page.getByRole('dialog', { name: 'End freeze early' });
    await dialog.getByLabel(/Reason/).fill('Back early');
    await dialog.getByRole('button', { name: 'End freeze', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(calls.ends).toEqual([{ reason: 'Back early' }]);
  });

  test('409 freeze_not_active is explained', async ({ page }) => {
    await serve(page, { role: 'owner', history: [historyRow], endEarly: { status: 409, body: { code: 'freeze_not_active', message: 'Only an active approved freeze can end early' } } });
    const detail = await openDetail(page);
    await detail.getByRole('button', { name: 'End early' }).click();
    await page.getByRole('dialog', { name: 'End freeze early' }).getByRole('button', { name: 'End freeze', exact: true }).click();
    await expect(page.getByText('Only an active approved freeze can end early').first()).toBeVisible();
  });
});
