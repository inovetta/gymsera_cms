import { test, expect, Page } from '@playwright/test';
import { BRANCH_ID, answerShell, contextFor, json, signIn } from './support/api';

/**
 * NEW-432 (gymsera_be docs/changes/NEW-432.md). No backend is started: every /api/v1 call is
 * answered here with the contract's shapes. The plan card shows "From" and the savings; Manage
 * Pricing adds an option with the contract's body; the dialog and the full-page form keep their
 * buttons on screen in a 720px-high window and on a phone; a server without pricing options keeps
 * the old card.
 */

const PLAN_ID = '77777777-7777-4777-8777-777777777777';
const allow = { add: { allowed: true }, edit: { allowed: true }, deactivate: { allowed: true }, duplicate: { allowed: true }, archive: { allowed: true } };
const option = (over: Record<string, unknown>) => ({
  id: 'o1', durationUnit: 'MONTH', durationValue: 1, membershipType: 'INDIVIDUAL', price: '4000.00',
  status: 'ACTIVE', durationLabel: '1 month', effectiveMonthly: '4000.00', audience: 'WOMEN', ...over,
});
const legacyPlan = {
  id: PLAN_ID, businessId: 'g1', branchId: BRANCH_ID, name: 'Premium', durationType: 'MONTHLY', durationValue: 1,
  price: '4000.00', joiningFee: '1500.00', securityFee: '0.00', freezeLimitDays: 7, isTrial: false, status: 'ACTIVE',
  isPublic: true, currency: 'PKR', branch: { branchName: 'Uptown' },
};
const newPlan = {
  ...legacyPlan,
  audience: 'WOMEN',
  activeSubscriptionCount: 4,
  startingPrice: '3800.00',
  savings: { amount: '600.00', percent: '5.00', comparisonLabel: 'against 3 monthly payments' },
  allowedActions: { pricingOptions: allow },
  pricingOptions: [option({ id: 'o1' }), option({ id: 'o3', durationValue: 3, durationLabel: '3 months', price: '11400.00', effectiveMonthly: '3800.00' })],
};

async function serve(page: Page, plan: unknown) {
  const created: any[] = [];
  await signIn(page);
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (await answerShell(route, path, contextFor(true, []))) return;
    if (path === '/membership-plans/host') return json(route, { plans: [plan] });
    if (path === `/membership-plans/host/${PLAN_ID}/pricing-options` && method === 'POST') {
      created.push(route.request().postDataJSON());
      return json(route, { pricingOption: option({ id: 'o4' }) });
    }
    return json(route, {});
  });
  return created;
}

// A dialog slides and zooms in for 200ms; measure it only once it has settled.
const settled = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));

const inViewport = async (page: Page, locator: ReturnType<Page['locator']>) => {
  await settled(page);
  const box = await locator.boundingBox();
  const size = page.viewportSize()!;
  expect(box, 'element has a box').not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(size.height + 1);
};

test.describe('NEW-432: plans and pricing options', () => {
  test('the card shows From, the savings and the options', async ({ page }) => {
    await serve(page, newPlan);
    await page.goto('/gym/plans');
    await expect(page.getByTestId(`plan-price-${PLAN_ID}`)).toContainText('From');
    await expect(page.getByTestId(`plan-price-${PLAN_ID}`)).toContainText('3,800');
    await expect(page.getByTestId(`plan-savings-${PLAN_ID}`)).toContainText('against 3 monthly payments');
    await expect(page.getByTestId(`plan-options-${PLAN_ID}`)).toContainText('3 months');
  });

  test('the card shows the audience badge and the list can be filtered by audience', async ({ page }) => {
    await serve(page, newPlan);
    await page.goto('/gym/plans');
    await expect(page.getByTestId(`plan-audience-${PLAN_ID}`)).toHaveText('Women only');
    await page.getByRole('combobox', { name: 'Filter by audience' }).click();
    await page.getByRole('option', { name: 'Men only', exact: true }).click();
    await expect(page.getByTestId(`plan-card-${PLAN_ID}`)).toHaveCount(0);
  });

  test('changing the audience of a plan with members shows the warning and the dialog-free form fits', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await serve(page, newPlan);
    await page.goto(`/gym/plans/${PLAN_ID}/edit`);
    await expect(page.getByLabel(/plan name/i)).toHaveValue('Premium');
    await page.getByRole('combobox', { name: 'Audience' }).click();
    await page.getByRole('option', { name: 'Everyone', exact: true }).click();
    await expect(page.getByTestId('audience-warning')).toContainText('Existing members are not affected; it only changes who can buy from now on.');
    await inViewport(page, page.getByRole('button', { name: 'Save Changes' }));
  });

  test('a server without pricing options keeps the old card', async ({ page }) => {
    await serve(page, legacyPlan);
    await page.goto('/gym/plans');
    await expect(page.getByTestId(`plan-price-${PLAN_ID}`)).toContainText('4,000');
    await expect(page.getByTestId(`plan-price-${PLAN_ID}`)).not.toContainText('From');
    await expect(page.getByTestId(`plan-options-${PLAN_ID}`)).toHaveCount(0);
    await page.goto(`/gym/plans/${PLAN_ID}/pricing`);
    await expect(page.getByTestId('pricing-unsupported')).toBeVisible();
  });

  test('Manage Pricing adds a custom option; the dialog fits 1280x720 and its buttons stay visible', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const created = await serve(page, newPlan);
    await page.goto(`/gym/plans/${PLAN_ID}/pricing`);
    await expect(page.getByTestId('pricing-options')).toBeVisible();
    await page.getByRole('button', { name: /add option/i }).click();
    const dialog = page.getByTestId('scroll-dialog');
    await expect(dialog).toBeVisible();
    await inViewport(page, dialog);
    await dialog.getByLabel(/name \*/i).fill('4 months');
    await dialog.getByRole('combobox', { name: 'Duration' }).click();
    await page.getByRole('option', { name: 'Custom' }).click();
    await dialog.getByLabel(/length/i).fill('4');
    await dialog.getByLabel(/^price/i).fill('15000.50');
    await inViewport(page, dialog.getByRole('button', { name: 'Add option' }));
    await dialog.getByRole('button', { name: 'Add option' }).click();
    await expect.poll(() => created.length).toBe(1);
    expect(created[0]).toEqual({ label: '4 months', membershipType: 'INDIVIDUAL', durationUnit: 'MONTH', durationValue: 4, price: 15000.5 });
  });

  test('on a phone the option dialog still fits and keeps its footer', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await serve(page, newPlan);
    await page.goto(`/gym/plans/${PLAN_ID}/pricing`);
    await page.getByRole('button', { name: /add option/i }).click();
    const dialog = page.getByTestId('scroll-dialog');
    await inViewport(page, dialog);
    await inViewport(page, dialog.getByRole('button', { name: 'Add option' }));
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  });

  test('the plan form is a page and its Save bar stays on screen at 1280x720', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await serve(page, newPlan);
    await page.goto(`/gym/plans/${PLAN_ID}/edit`);
    await expect(page.getByLabel(/plan name/i)).toHaveValue('Premium');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await inViewport(page, page.getByRole('button', { name: 'Save Changes' }));
    await page.getByTestId('section-visibility').scrollIntoViewIfNeeded();
    await inViewport(page, page.getByRole('button', { name: 'Save Changes' }));
  });
});
