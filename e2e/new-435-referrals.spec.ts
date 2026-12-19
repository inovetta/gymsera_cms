import { test, expect, Page } from '@playwright/test';
import { answerShell, contextFor, fail, json, signIn } from './support/api';

/**
 * NEW-435 (gymsera_be docs/changes/NEW-435.md). No backend is started: every /api/v1 call is
 * answered here with the contract's shapes. The programme editor, the partner pages (email-only
 * invitation, Suspend with a reason) and the reception desk attach in Add Member.
 */

const PARTNER_ID = '88888888-8888-4888-8888-888888888888';
const counts = { totalLimit: 10, yearlyLimit: 4, totalUsed: 3, yearlyUsed: 2, totalRemaining: 7, yearlyRemaining: 2 };
const partner = (over: Record<string, unknown> = {}) => ({
  id: PARTNER_ID, memberId: 'm1', userId: 'm1', displayName: 'Sara K.', status: 'ACTIVE', discountOverride: null,
  totalLimit: 10, yearlyLimit: 4, validUntil: null, notes: null, createdAt: '2026-12-01T00:00:00Z', counts, ...over,
});
const programme = {
  id: 'pr1', businessId: 'g1', branchId: null, enabled: true, defaultDiscount: { type: 'PERCENT', value: 10, maxDiscountAmount: 500 },
  totalLimit: 20, yearlyLimit: 5, invitationValidityDays: 14, eligiblePricingOptionIds: ['o1'],
};
const option = { id: 'o1', status: 'ACTIVE', durationUnit: 'MONTH', durationValue: 1, durationLabel: '1 month', membershipType: 'INDIVIDUAL', price: '4000.00', displayName: 'Monthly' };
const plan = { id: 'p1', name: 'Monthly', status: 'ACTIVE', currency: 'PKR', price: 4000, pricingOptions: [option] };
const DESK_PERMS = ['members.view', 'members.create', 'subscriptions.create', 'payments.record', 'referrals.attach'];

type Calls = { puts: any[]; invites: any[]; transitions: any[]; quotes: any[]; enrolls: any[]; cancels: string[] };

async function serve(page: Page, context: unknown, opts: { programmeRefusal?: boolean } = {}): Promise<Calls> {
  const calls: Calls = { puts: [], invites: [], transitions: [], quotes: [], enrolls: [], cancels: [] };
  await signIn(page);
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (await answerShell(route, path, context)) return;
    if (path === '/host/referrals/programme' && method === 'GET') return json(route, { programme, effectiveSource: 'BUSINESS' });
    if (path === '/host/referrals/programme' && method === 'PUT') {
      calls.puts.push(route.request().postDataJSON());
      if (opts.programmeRefusal) return fail(route, 409, { message: 'limit_below_usage', code: 'referral_limit_below_usage' });
      return json(route, { programme, effectiveSource: 'BUSINESS' });
    }
    if (path === '/host/referrals/partners' && method === 'GET') return json(route, { partners: [partner()], nextCursor: null });
    if (path === `/host/referrals/partners/${PARTNER_ID}` && method === 'GET') {
      return json(route, { partner: partner(), counts, invitations: [{ id: 'i1', status: 'PENDING', createdAt: '2026-12-02T00:00:00Z', expiresAt: '2026-12-16T00:00:00Z' }], nextCursor: null });
    }
    if (path === `/host/referrals/partners/${PARTNER_ID}/invitations` && method === 'POST') {
      calls.invites.push(route.request().postDataJSON());
      return json(route, { invitation: { id: 'i2', status: 'PENDING', createdAt: '2026-12-03T00:00:00Z', expiresAt: '2026-12-17T00:00:00Z' }, counts });
    }
    if (path === '/host/referrals/invitations/i1/cancel' && method === 'POST') { calls.cancels.push('i1'); return json(route, { id: 'i1', status: 'CANCELLED', counts }); }
    if (path === `/host/referrals/partners/${PARTNER_ID}/suspend` && method === 'POST') {
      calls.transitions.push(route.request().postDataJSON());
      return json(route, { partner: partner({ status: 'SUSPENDED' }), counts, cancelledPendingCount: 2, releasedReservedCount: 1 });
    }
    if (path === '/membership-plans/host') return json(route, { plans: [plan] });
    if (path === '/host/subscriptions/quote' && method === 'POST') {
      const body = route.request().postDataJSON();
      calls.quotes.push(body);
      const withReferral = !!body.referralPartnerId;
      return json(route, {
        quoteId: withReferral ? 'q-ref' : 'q-plain', expiresAt: '2027-01-10T10:10:00Z', currency: 'PKR', joiningFeeIncluded: false, taxLine: null,
        total: withReferral ? '3600.00' : '4000.00',
        lines: [{ type: 'MEMBERSHIP', description: '1 month', amount: '4000.00' }, ...(withReferral ? [{ type: 'DISCOUNT', description: 'Referral discount (referred by Sara K.)', amount: '-400.00' }] : [])],
      });
    }
    if (path === '/organizations/me/members/enroll' && method === 'POST') {
      calls.enrolls.push(route.request().postDataJSON());
      return json(route, { status: 'PENDING', approvalRequestId: 'req-1' }, 202);
    }
    if (path === '/organizations/me/members/summary') return json(route, {});
    if (path === '/organizations/me/members/search') return json(route, { user: null });
    if (path === '/organizations/me/members' && method === 'GET') return json(route, { members: [{ id: 'u1', fullName: 'Ali Raza', email: 'ali@example.test', status: 'ACTIVE', membershipStatus: 'ACTIVE' }] }, 200, { pagination: { total: 1, page: 1, totalPages: 1 } });
    if (path === '/subscriptions/preview') return json(route, { price: 4000, joiningFee: 0, securityFee: 0, total: 4000 });
    if (path === '/ledger/today') return json(route, { businessDate: '2026-12-08', ledgerDay: { status: 'OPEN' } });
    return json(route, {});
  });
  return calls;
}

test.describe('NEW-435: programme editor', () => {
  test('shows where the programme comes from and saves the business-wide programme', async ({ page }) => {
    const calls = await serve(page, contextFor(true, []));
    await page.goto('/gym/referrals/programme');
    await expect(page.getByTestId('effective-source')).toContainText('business-wide programme');
    await expect(page.getByLabel('Monthly · Monthly')).toBeChecked();
    await page.getByLabel('Percent off *').fill('12');
    await page.getByRole('button', { name: 'Save programme' }).click();
    await expect.poll(() => calls.puts.length).toBe(1);
    expect(calls.puts[0]).toMatchObject({ branchId: null, enabled: true, defaultDiscount: { type: 'PERCENT', value: 12, maxDiscountAmount: 500 }, totalLimit: 20, yearlyLimit: 5, invitationValidityDays: 14 });
  });

  test('a limit below usage is explained in plain words', async ({ page }) => {
    await serve(page, contextFor(true, []), { programmeRefusal: true });
    await page.goto('/gym/referrals/programme');
    await page.getByRole('button', { name: 'Save programme' }).click();
    await expect(page.getByTestId('programme-error')).toContainText('lower than the invitations already used');
  });

  test('view-only staff see no editor; staff without referrals.view see no access', async ({ page }) => {
    await serve(page, contextFor(false, ['referrals.view']));
    await page.goto('/gym/referrals/programme');
    await expect(page.getByTestId('programme-readonly')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save programme' })).toHaveCount(0);
  });

  test('without referrals.view the page says so and the menu has no Referrals entry', async ({ page }) => {
    await serve(page, contextFor(false, ['members.view']));
    await page.goto('/gym/referrals');
    await expect(page.getByTestId('no-access')).toBeVisible();
    await page.goto('/gym/members');
    await expect(page.getByRole('link', { name: 'Referrals' })).toHaveCount(0);
  });
});

test.describe('NEW-435: partners and invitations', () => {
  test('the list shows invitations used; the detail sends an email-only invitation and never shows it back', async ({ page }) => {
    const calls = await serve(page, contextFor(true, []));
    await page.goto('/gym/referrals');
    await expect(page.getByTestId(`partner-row-${PARTNER_ID}`)).toContainText('3 of 10');
    await page.getByRole('link', { name: 'Sara K.' }).click();
    await expect(page.getByTestId('count-total')).toContainText('3 of 10');
    const form = page.getByTestId('invite-form');
    await expect(form.locator('input')).toHaveCount(1);
    await form.getByLabel('Invite a friend by email').fill('friend@example.test');
    await form.getByRole('button', { name: 'Send invitation' }).click();
    await expect.poll(() => calls.invites.length).toBe(1);
    expect(calls.invites[0]).toEqual({ contact: { email: 'friend@example.test' } });
    await expect(page.getByTestId('invite-sent')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('friend@example.test');
  });

  test('cancels a pending invitation, then Suspend needs a reason and shows what the server released', async ({ page }) => {
    const calls = await serve(page, contextFor(true, []));
    await page.goto(`/gym/referrals/partners/${PARTNER_ID}`);
    await page.getByTestId('invitation-i1').getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => calls.cancels).toEqual(['i1']);
    await page.getByRole('button', { name: 'Suspend', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', { name: 'Suspend partner' });
    await dialog.getByLabel('Reason *').fill('too short');
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel('Reason *').fill('Left the gym last week');
    await confirm.click();
    await expect.poll(() => calls.transitions).toEqual([{ reason: 'Left the gym last week' }]);
    await expect(page.getByTestId('cancelled-pending')).toHaveText('2');
    await expect(page.getByTestId('released-reserved')).toHaveText('1');
  });
});

test.describe('NEW-435: reception desk attach', () => {
  async function openAddMember(page: Page) {
    await page.goto('/gym/members');
    await expect(page.getByText('Ali Raza')).toBeVisible();
    await page.getByRole('button', { name: 'Add Member' }).click();
    const dialog = page.getByRole('dialog', { name: 'Enroll Member' });
    await dialog.getByPlaceholder('member@example.com').fill('new@example.test');
    await dialog.getByRole('button', { name: 'Lookup' }).click();
    await expect(dialog.getByText(/a new one will be created/)).toBeVisible();
    await dialog.getByPlaceholder('John Doe').fill('Hina Qureshi');
    await dialog.getByRole('combobox', { name: /Membership Plan/ }).click();
    await page.getByRole('option', { name: 'Monthly' }).click();
    await dialog.getByRole('combobox', { name: /Branch/ }).click();
    await page.getByRole('option', { name: 'Uptown' }).click();
    return dialog;
  }

  test('the picker and required reason send both fields to the quote; the discount line is shown as sent; enroll sends the quote id', async ({ page }) => {
    const calls = await serve(page, contextFor(false, DESK_PERMS));
    const dialog = await openAddMember(page);
    await expect(dialog.getByTestId('desk-referral')).toBeVisible();
    await dialog.getByLabel('Referral partner').selectOption(PARTNER_ID);
    await expect(dialog.getByTestId('referral-pending')).toBeVisible();
    await dialog.getByLabel('Reason for the referral *').fill('Referred by Sara at the front desk');
    await expect(dialog.getByTestId('charge-breakdown')).toContainText('Referral discount (referred by Sara K.)');
    await expect(dialog.getByTestId('charge-breakdown')).toContainText('3,600');
    const withReferral = calls.quotes.filter((q) => q.referralPartnerId);
    expect(withReferral).toHaveLength(1);
    expect(withReferral[0]).toMatchObject({ referralPartnerId: PARTNER_ID, referralReason: 'Referred by Sara at the front desk' });
    await dialog.getByRole('button', { name: 'Enroll Member' }).click();
    await expect.poll(() => calls.enrolls.length).toBe(1);
    expect(calls.enrolls[0]).toMatchObject({ quoteId: 'q-ref', pricingOptionId: 'o1', membershipType: 'INDIVIDUAL' });
    expect(calls.enrolls[0]).not.toHaveProperty('referralPartnerId');
    // Sent for approval (REQUEST tier): the toast says so.
    await expect(page.getByText('Sent for approval', { exact: true })).toBeVisible();
  });

  test('staff without referrals.attach see no referral fields', async ({ page }) => {
    const calls = await serve(page, contextFor(false, DESK_PERMS.filter((p) => p !== 'referrals.attach')));
    const dialog = await openAddMember(page);
    await expect(dialog.getByTestId('staff-quote-panel')).toBeVisible();
    await expect(dialog.getByTestId('desk-referral')).toHaveCount(0);
    expect(calls.quotes.every((q) => !('referralPartnerId' in q) && !('referralReason' in q))).toBe(true);
  });
});
