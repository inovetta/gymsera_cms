import { test, expect, Page } from '@playwright/test';
import { BRANCH_ID, answerShell, contextFor, fail, json, signIn } from './support/api';

/**
 * NEW-425 (contract A13). No backend is started: every /api/v1 call is answered here with the
 * shapes of gymsera_be feat/new-425-parity. The Subscription Detail buttons follow the server's
 * `allowedActions` for each role; the collection dialog shows the server's collection preview,
 * the joining fee waiver starts OFF, and a past start date needs a reason.
 */

const SUB_ID = '33333333-3333-4333-8333-333333333333';
const PAY_ID = '44444444-4444-4444-8444-444444444444';
const yes = { allowed: true };
const no = (reason = 'permission_denied') => ({ allowed: false, reason });
const RANGE = { minStartDate: '2026-11-08', maxStartDate: '2026-12-08' };

const ROLES = {
  owner: {
    context: contextFor(true, []),
    actions: {
      recordCollection: yes, collectAndVerify: yes, verify: no('invalid_state'), reject: no('invalid_state'),
      activateWithoutPayment: yes, cancel: yes, waiveJoiningFee: yes, setStartDate: { ...yes, ...RANGE },
    },
    shown: ['Record collection', 'Collect and verify', 'Activate without payment', 'Cancel subscription'],
    hidden: [] as string[],
  },
  manager: {
    // payments.record + payments.verify + cancel, but not the waiver or the start date.
    context: contextFor(false, ['subscriptions.view', 'payments.view', 'payments.record', 'payments.verify', 'subscriptions.cancel']),
    actions: {
      recordCollection: yes, collectAndVerify: yes, verify: no('invalid_state'), reject: no('invalid_state'),
      activateWithoutPayment: yes, cancel: yes, waiveJoiningFee: no(), setStartDate: { ...no(), ...RANGE },
    },
    shown: ['Record collection', 'Collect and verify', 'Activate without payment', 'Cancel subscription'],
    hidden: [] as string[],
  },
  frontDesk: {
    context: contextFor(false, ['subscriptions.view', 'payments.view', 'payments.record']),
    actions: {
      recordCollection: yes, collectAndVerify: no(), verify: no(), reject: no(),
      activateWithoutPayment: no(), cancel: no(), waiveJoiningFee: no(), setStartDate: { ...no(), ...RANGE },
    },
    shown: ['Record collection'],
    hidden: ['Collect and verify', 'Activate without payment', 'Cancel subscription'],
  },
};

const sub = {
  id: SUB_ID, userId: 'u1', branchId: BRANCH_ID, membershipPlanId: 'p1', status: 'PENDING', createdByRole: 'GYM_HOST',
  startDate: '2026-12-08', endDate: '2027-01-08', autoRenew: false,
  user: { fullName: 'Ali Raza', email: 'ali@example.test' }, plan: { name: 'Monthly' }, branch: { branchName: 'Uptown' },
};
const payment = {
  id: PAY_ID, userId: 'u1', branchId: BRANCH_ID, status: 'PENDING', method: 'CASH', amount: 6500, currency: 'PKR',
  paymentFor: 'MEMBERSHIP', referenceEntityId: SUB_ID, createdAt: '2026-12-08T08:00:00.000Z',
};

type Calls = { previews: any[]; actions: any[]; activations: any[] };

async function serve(page: Page, role: keyof typeof ROLES | 'oldServer', opts: { refuseStart?: string } = {}): Promise<Calls> {
  const calls: Calls = { previews: [], actions: [], activations: [] };
  const spec = role === 'oldServer' ? ROLES.owner : ROLES[role];
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (await answerShell(route, path, spec.context)) return;
    if (path === '/subscriptions/staff' && method === 'GET') {
      return json(route, { subscriptions: [{ ...sub, latestPayment: payment }] }, 200, { pagination: { total: 1, page: 1, totalPages: 1 } });
    }
    if (path === `/subscriptions/staff/${SUB_ID}` && method === 'GET') {
      return json(route, {
        subscription: sub, payments: [payment], invoice: null,
        ...(role === 'oldServer' ? {} : { allowedActions: spec.actions }),
      });
    }
    if (path === `/subscriptions/staff/${SUB_ID}/collection-preview` && method === 'POST') {
      const body = route.request().postDataJSON() ?? {};
      calls.previews.push(body);
      if (body.startDate && opts.refuseStart) {
        return fail(route, 422, { message: 'server text', code: opts.refuseStart });
      }
      const waived = body.waiveJoiningFee === true;
      return json(route, {
        planAmount: 5000, joiningFee: 1000, securityFee: 500, waivedAmount: waived ? 1000 : 0, total: waived ? 5500 : 6500,
        startDate: body.startDate ?? '2026-12-08', endDate: body.startDate === '2026-11-20' ? '2026-12-20' : '2027-01-08', currency: 'PKR',
      });
    }
    if (path === `/payments/${PAY_ID}/action` && method === 'POST') {
      calls.actions.push(route.request().postDataJSON());
      return json(route, { payment: { ...payment, status: 'STAFF_COLLECTED' } });
    }
    if (path === `/subscriptions/staff/${SUB_ID}/activate` && method === 'POST') {
      calls.activations.push(route.request().postDataJSON());
      return json(route, { subscription: { ...sub, status: 'ACTIVE' } });
    }
    if (path === '/ledger/today') return json(route, { businessDate: '2026-12-08', ledgerDay: { status: 'OPEN' } });
    if (path === '/subscriptions/preview') return json(route, { price: 5000, joiningFee: 1000, securityFee: 500, total: 6500 });
    return json(route, {});
  });
  await signIn(page, role === 'owner' || role === 'oldServer' ? 'GYM_HOST' : 'MEMBER');
  return calls;
}

async function openDetail(page: Page) {
  await page.goto('/gym/subscriptions');
  await page.getByText('Ali Raza').first().click();
  const detail = page.getByRole('dialog', { name: 'Subscription Detail' });
  await expect(detail).toBeVisible();
  return detail;
}

test.describe('NEW-425 Subscription Detail follows allowedActions', () => {
  for (const role of ['owner', 'manager', 'frontDesk'] as const) {
    test(`${role}: buttons are the server's allowed actions`, async ({ page }) => {
      await serve(page, role);
      const detail = await openDetail(page);
      for (const label of ROLES[role].shown) await expect(detail.getByRole('button', { name: label, exact: true })).toBeVisible();
      for (const label of ROLES[role].hidden) await expect(detail.getByRole('button', { name: label, exact: true })).toHaveCount(0);
      await expect(detail.getByRole('button', { name: 'Activate (No Payment)' })).toHaveCount(0);
    });
  }

  test('owner: waiver is OFF by default, the total follows it, and one collectAndVerify call is sent', async ({ page }) => {
    const calls = await serve(page, 'owner');
    const detail = await openDetail(page);
    await detail.getByRole('button', { name: 'Collect and verify', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Collect and verify' });
    await expect(dialog.getByTestId('collection-total')).toContainText('6,500');
    for (const label of ['Plan', 'Joining fee', 'Security fee']) await expect(dialog.getByText(label, { exact: true })).toBeVisible();
    const waive = dialog.getByRole('switch', { name: 'Waive joining fee' });
    await expect(waive).toHaveAttribute('aria-checked', 'false');
    // With the switch off nothing about a waiver is sent.
    expect(calls.previews[0]).toEqual({});

    await waive.click();
    const confirm = dialog.getByRole('button', { name: 'Collect and verify', exact: true });
    await expect(confirm).toBeDisabled();
    // The server refuses a waiver without its reason, so the waived amount is asked for once there is one.
    await dialog.getByLabel(/Reason/).fill('Returning member, fee waived');
    await expect(confirm).toBeEnabled();
    await expect(dialog.getByTestId('collection-total')).toContainText('5,500');
    await expect(dialog.getByTestId('collection-waived')).toContainText('1,000');
    await waive.click();
    await expect(dialog.getByTestId('collection-total')).toContainText('6,500');
    await waive.click();
    await expect(dialog.getByTestId('collection-total')).toContainText('5,500');
    await confirm.click();
    await expect(dialog).toBeHidden();
    expect(calls.actions).toEqual([{ action: 'collectAndVerify', method: 'CASH', waiveJoiningFee: true, reason: 'Returning member, fee waived' }]);
  });

  test('owner: a past start date needs a reason and shows the server end date', async ({ page }) => {
    const calls = await serve(page, 'owner');
    const detail = await openDetail(page);
    await detail.getByRole('button', { name: 'Record collection', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Record collection' });
    const start = dialog.getByLabel(/Start date/);
    await expect(start).toHaveAttribute('min', '2026-11-08');
    await expect(start).toHaveAttribute('max', '2026-12-08');
    await start.fill('2026-11-20');
    const confirm = dialog.getByRole('button', { name: 'Record collection', exact: true });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/Reason/).fill('Started training on the 20th');
    await expect(dialog.getByTestId('collection-period')).toContainText('2026');
    await expect(dialog.getByTestId('collection-period')).toContainText('20');
    await expect(confirm).toBeEnabled();
    expect(calls.previews.at(-1)).toEqual({ startDate: '2026-11-20', reason: 'Started training on the 20th' });
    await confirm.click();
    await expect(dialog).toBeHidden();
    expect(calls.actions).toEqual([{ action: 'collect', method: 'CASH', startDate: '2026-11-20', reason: 'Started training on the 20th' }]);
  });

  test('owner: the server refusal of a start date is shown in plain words', async ({ page }) => {
    await serve(page, 'owner', { refuseStart: 'start_date_too_old' });
    const detail = await openDetail(page);
    await detail.getByRole('button', { name: 'Record collection', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Record collection' });
    await dialog.getByLabel(/Start date/).fill('2026-11-10');
    await dialog.getByLabel(/Reason/).fill('Started training on the 10th');
    await expect(dialog.getByTestId('collection-preview-error')).toHaveText('That start date is too far back. Choose a date within the allowed range.');
    await expect(dialog.getByRole('button', { name: 'Record collection', exact: true })).toBeDisabled();
  });

  test('manager: no waiver and no start date when the server does not allow them', async ({ page }) => {
    await serve(page, 'manager');
    const detail = await openDetail(page);
    await detail.getByRole('button', { name: 'Collect and verify', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Collect and verify' });
    await expect(dialog.getByTestId('collection-total')).toContainText('6,500');
    await expect(dialog.getByRole('switch')).toHaveCount(0);
    await expect(dialog.getByLabel(/Start date/)).toHaveCount(0);
  });

  test('front desk: Record collection sends collect only', async ({ page }) => {
    const calls = await serve(page, 'frontDesk');
    const detail = await openDetail(page);
    await detail.getByRole('button', { name: 'Record collection', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Record collection' });
    await expect(dialog.getByTestId('collection-total')).toContainText('6,500');
    await expect(dialog.getByRole('button', { name: 'Collect and verify' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Record collection', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(calls.actions).toEqual([{ action: 'collect', method: 'CASH' }]);
  });

  test('owner: Activate without payment with a past start date', async ({ page }) => {
    const calls = await serve(page, 'owner');
    const detail = await openDetail(page);
    await detail.getByRole('button', { name: 'Activate without payment', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Activate without payment' });
    await dialog.getByLabel(/Start date/).fill('2026-11-20');
    await dialog.getByLabel(/Reason/).fill('Started training on the 20th');
    await dialog.getByRole('button', { name: 'Activate without payment', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(calls.activations).toEqual([{ startDate: '2026-11-20', reason: 'Started training on the 20th' }]);
  });

  test('old server without allowedActions keeps today\'s buttons', async ({ page }) => {
    const calls = await serve(page, 'oldServer');
    const detail = await openDetail(page);
    await expect(detail.getByRole('button', { name: 'Activate (No Payment)' })).toBeVisible();
    await expect(detail.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await expect(detail.getByRole('button', { name: 'Cancel subscription' })).toHaveCount(0);
    await detail.getByRole('button', { name: 'Record collection', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Record collection' });
    await expect(dialog.getByRole('button', { name: 'Collect and verify' })).toBeVisible();
    await expect(dialog.getByText(/record the collection first, then verify/)).toHaveCount(0);
    expect(calls.previews).toEqual([]);
  });
});
