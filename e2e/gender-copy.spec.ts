import { test, expect, Page } from '@playwright/test';
import { BRANCH_ID, answerShell, contextFor, json, signIn } from './support/api';

/**
 * ACCOUNT-GENDER copy. No backend: every /api/v1 call is answered here. The plan form explains audience;
 * the member's Gym record shows the app-account hint only when genderManagedByAccount is exactly true.
 */
const USER_ID = '55555555-5555-4555-8555-555555555555';
const OUT = process.env.SHOTS_DIR ?? '';
const ctx = contextFor(false, ['members.view', 'members.create', 'subscriptions.view', 'payments.view', 'plans.view', 'plans.create', 'plans.edit', 'members.gender.view', 'members.gender.manage']);
const VIEWPORTS = [{ name: '375', width: 375, height: 800 }, { name: '1280', width: 1280, height: 900 }];

async function serve(page: Page, user: Record<string, unknown>) {
  await signIn(page);
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (await answerShell(route, path, ctx)) return;
    const flags = { canViewGender: true, canEditGender: true };
    if (path === '/membership-plans/host') return json(route, { plans: [], meta: { genderScope: null } });
    if (path === '/organizations/me/branches') return json(route, { branches: [{ id: BRANCH_ID, branchName: 'Uptown', status: 'ACTIVE', currency: 'PKR' }] });
    if (path === '/organizations/me/members') return json(route, { members: [{ id: USER_ID, fullName: 'Ali Raza', email: 'ali@example.test', status: 'ACTIVE', gymGender: 'FEMALE', ...flags }], callerCapabilities: flags }, 200, { pagination: { total: 1, page: 1, totalPages: 1 } });
    if (path === `/users/${USER_ID}`) return json(route, { user: { id: USER_ID, fullName: 'Ali Raza', email: 'ali@example.test', status: 'ACTIVE', memberSince: '2026-01-01', ...user } });
    if (path === '/subscriptions/staff') return json(route, { subscriptions: [{ id: 's1', userId: USER_ID, branchId: BRANCH_ID, membershipPlanId: 'p1', status: 'ACTIVE', updatedAt: '2026-12-01', startDate: '2026-12-01', endDate: '2027-01-01', plan: { name: 'Monthly' }, branch: { branchName: 'Uptown' }, gymGender: 'FEMALE' }] });
    return json(route, {});
  });
}
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
const shot = async (page: Page, name: string) => { if (OUT) await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };

for (const vp of VIEWPORTS) {
  test.describe(`${vp.name}px`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('plan form: the Audience hint explains who can buy', async ({ page }) => {
      await serve(page, {});
      await page.goto('/gym/plans/new');
      await expect(page.getByTestId('audience-hint')).toHaveText("Everyone is open to all members. Women and Men plans need the member's gender; members who prefer not to say can only buy Everyone plans.");
      await noOverflow(page);
      await page.getByTestId('audience-hint').scrollIntoViewIfNeeded();
      await shot(page, `plan-form-${vp.name}`);
    });

    test('member detail: genderManagedByAccount true shows the hint and keeps Edit gender', async ({ page }) => {
      await serve(page, { profile: { gender: 'FEMALE', genderManagedByAccount: true } });
      await page.goto(`/gym/members/${USER_ID}`);
      const card = page.getByTestId('member-gym-record');
      await expect(card).toContainText("Your gym's own record. A member with an app account also has a gender on that account, which is used for plan eligibility in the app and website.");
      await expect(card.getByTestId('linked-account-note')).toHaveText('This member has an app account. Their account gender decides which plans they can buy, in the app, the website and at the desk. The gym record only applies to members without an account.');
      await noOverflow(page);
      await shot(page, `member-linked-${vp.name}`);
      await card.getByRole('button', { name: 'Edit gender' }).click();
      const dialog = page.getByRole('dialog', { name: 'Edit gender' });
      await expect(dialog.getByTestId('linked-account-note')).toBeVisible();
      await shot(page, `member-linked-dialog-${vp.name}`);
    });

    test('member detail: flag absent shows no hint and still works', async ({ page }) => {
      await serve(page, {});
      await page.goto(`/gym/members/${USER_ID}`);
      const card = page.getByTestId('member-gym-record');
      await expect(card.getByTestId('member-detail-gender')).toHaveText('Female');
      await expect(page.getByTestId('linked-account-note')).toHaveCount(0);
      await noOverflow(page);
      await shot(page, `member-plain-${vp.name}`);
    });
  });
}
