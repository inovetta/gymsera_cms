import { test, expect, Page } from '@playwright/test';
import { BRANCH_ID, answerShell, contextFor, json, signIn } from './support/api';

/**
 * NEW-433 (gymsera_be docs/changes/NEW-433.md). No backend is started: every /api/v1 call is answered
 * here with the contract's shapes. Catalog create, option duplicate, reception sale and session use.
 * The staff purchase detail is the server's shape at e13f2dc (allowedActions on the purchase, sessionEvents at the top level).
 */

const opt = (over: Record<string, unknown> = {}) => ({
  id: 'o1', label: '10 sessions', durationType: null, durationValue: null, durationLabel: 'One-time', effectiveMonthly: null, price: '12000.00',
  currency: 'PKR', sessionCount: 10, trainerId: null, status: 'ACTIVE', ...over,
});
const service = {
  id: 's1', name: 'Personal training', description: 'One to one', serviceType: 'PACKAGE', branchId: BRANCH_ID, status: 'ACTIVE', visibility: 'PUBLIC',
  pricingOptions: [opt()],
  allowedActions: { edit: { allowed: true }, deactivate: { allowed: true }, duplicate: { allowed: true }, preview: { allowed: true } },
};
const quote = {
  quoteId: 'q1', expiresAt: '2027-01-01T00:00:00Z', currency: 'PKR', quantity: 1, subtotal: '12000.00', discountTotal: 0, taxLine: null, total: '12000.00',
  lines: [{ type: 'SERVICE', description: 'Personal training · 10 sessions', quantity: 1, unitAmount: '12000.00', amount: '12000.00' }],
};
const A = { allowed: true, reasonCode: null };
const purchase = { id: 'p1', userId: 'u1', branchId: BRANCH_ID, serviceId: 's1', optionId: 'o1', status: 'ACTIVE', amount: '12000.00', currency: 'PKR', remainingSessions: 8, serviceName: 'Personal training', optionName: '10 sessions', memberName: 'Ali Raza' };

type Calls = { creates: any[]; duplicates: any[]; sales: any[]; uses: any[]; previews: string[] };

async function serve(page: Page): Promise<Calls> {
  const calls: Calls = { creates: [], duplicates: [], sales: [], uses: [], previews: [] };
  await signIn(page);
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (await answerShell(route, path, contextFor(true, []))) return;
    if (path === '/actions/available') return json(route, { actions: [] });
    if (path === '/host/services' && method === 'GET') return json(route, { services: [service], pagination: { page: 1, limit: 20, total: 1 } });
    if (path === '/host/services' && method === 'POST') { calls.creates.push(route.request().postDataJSON()); return json(route, { service }, 201); }
    if (path === '/host/services/s1' && method === 'GET') return json(route, { service });
    if (path === '/host/services/s1/options/o1/duplicate' && method === 'POST') { calls.duplicates.push(route.request().postDataJSON()); return json(route, { option: opt({ id: 'o9', status: 'DRAFT' }) }, 201); }
    if (path === '/host/services/s1/pricing-preview') { calls.previews.push(url.search); return json(route, quote); }
    if (path === '/host/services/purchases' && method === 'POST') {
      calls.sales.push(route.request().postDataJSON());
      return json(route, {
        purchase, quote,
        payment: { id: 'pay1', paymentFor: 'SERVICE', amount: '12000.00', currency: 'PKR', method: 'CASH', status: 'STAFF_COLLECTED' },
        invoice: { id: 'inv1', invoiceNo: 'INV-77', status: 'ISSUED', currency: 'PKR', totalAmount: '12000.00', lines: quote.lines },
        paymentRequired: true,
      }, 201);
    }
    if (path === '/host/services/purchases/p1' && method === 'GET') return json(route, { purchase: { ...purchase, allowedActions: { view: A, recordPayment: A, useSession: A, restoreSession: A, cancel: A } }, payment: null, invoice: null, sessionEvents: [] });
    if (path === '/host/services/purchases/p1/sessions/use' && method === 'POST') { calls.uses.push(route.request().postDataJSON()); return json(route, { purchaseId: 'p1', status: 'ACTIVE', remainingSessions: 6, allowedActions: { use: A, restore: A } }); }
    if (path === '/organizations/me/members' && method === 'GET') return json(route, { members: [{ id: 'u1', fullName: 'Ali Raza', email: 'ali@example.test', status: 'ACTIVE' }] });
    if (path === '/trainers') return json(route, { trainers: [] });
    return json(route, {});
  });
  return calls;
}

test.describe('NEW-433: catalog', () => {
  test('creates a service with an option and sends the contract body', async ({ page }) => {
    const calls = await serve(page);
    await page.goto('/gym/services');
    await expect(page.getByTestId('service-row-s1')).toContainText('10 sessions');
    await page.getByRole('button', { name: /New service/ }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name *', { exact: true }).fill('Locker');
    await dialog.getByLabel('Type *').selectOption('ONE_TIME');
    await dialog.getByLabel('Option name *').fill('Season locker');
    await dialog.getByLabel('Price *').fill('1500');
    await dialog.getByRole('button', { name: 'Create service' }).click();
    await expect.poll(() => calls.creates.length).toBe(1);
    expect(calls.creates[0]).toEqual({ branchId: BRANCH_ID, name: 'Locker', serviceType: 'ONE_TIME', visibility: 'PUBLIC', status: 'DRAFT', options: [{ label: 'Season locker', price: 1500 }] });
  });

  test('duplicates an option as a draft and previews the server price with no tax row', async ({ page }) => {
    const calls = await serve(page);
    await page.goto('/gym/services/s1');
    await page.getByTestId('option-row-o1').getByRole('button', { name: 'Duplicate' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name').fill('10 sessions (summer)');
    await dialog.getByLabel('Price').fill('10000');
    await dialog.getByRole('button', { name: 'Create draft copy' }).click();
    await expect.poll(() => calls.duplicates).toEqual([{ label: '10 sessions (summer)', price: 10000 }]);
    await page.getByLabel('Option', { exact: true }).selectOption('o1');
    const preview = page.getByTestId('service-preview');
    await expect(preview).toContainText('Rs 12,000');
    await expect(preview.getByTestId('preview-line-TAX')).toHaveCount(0);
    expect(calls.previews[0]).toContain('optionId=o1');
  });
});

test.describe('NEW-433: reception sale and sessions', () => {
  test('sells a service: preview, then ids and an idempotency key only, then awaiting verification', async ({ page }) => {
    const calls = await serve(page);
    await page.goto('/gym/services/sell');
    await page.getByLabel('Find the member').fill('ali');
    await page.getByRole('option', { name: /Ali Raza/ }).click();
    await page.getByLabel('Service *').selectOption('s1');
    await page.getByLabel('Option *').selectOption('o1');
    await page.getByLabel('Payment method *').selectOption('CARD');
    await expect(page.getByTestId('service-preview')).toContainText('Rs 12,000');
    await page.getByRole('button', { name: 'Record sale' }).click();
    await expect.poll(() => calls.sales.length).toBe(1);
    expect(calls.sales[0]).toMatchObject({ memberId: 'u1', serviceId: 's1', optionId: 'o1', method: 'CARD' });
    expect(calls.sales[0].idempotencyKey).toBeTruthy();
    expect(calls.sales[0]).not.toHaveProperty('amount');
    await expect(page.getByTestId('awaiting-verification')).toBeVisible();
    await expect(page.getByTestId('sale-invoice')).toContainText('INV-77');
    await expect(page.getByTestId('sale-result')).toContainText('Personal training · 10 sessions');
  });

  test('uses sessions on a purchase with a quantity and a reason', async ({ page }) => {
    const calls = await serve(page);
    await page.goto('/gym/services/purchases/p1');
    await expect(page.getByTestId('sessions-left')).toHaveText('8');
    await page.getByRole('button', { name: 'Use sessions' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Number of sessions *').fill('2');
    await dialog.getByLabel('Reason').fill('Attended Tuesday');
    await dialog.getByRole('button', { name: 'Use sessions' }).click();
    await expect.poll(() => calls.uses).toEqual([{ quantity: 2, reason: 'Attended Tuesday' }]);
  });
});
