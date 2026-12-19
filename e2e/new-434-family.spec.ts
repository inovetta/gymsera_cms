import { test, expect, Page } from '@playwright/test';
import { BRANCH_ID, answerShell, contextFor, json, signIn } from './support/api';

/**
 * NEW-434 (gymsera_be docs/changes/NEW-434.md). No backend is started: every /api/v1 call is answered here with the
 * contract's shapes. The reception sale: payer, a contactless member with desk consent, a member invited by email that
 * is not ready yet (409 family_members_not_ready), then the quote, and the apply with the quote id and a key only.
 */

const PLAN = { id: 'fp1', branchId: BRANCH_ID, name: 'Family of 4', pricingOptionId: 'po1', pricingMethod: 'PERCENT_BY_SIZE', pricingRules: [], capacity: 4, status: 'ACTIVE' };
const lines = [
  { type: 'MEMBERSHIP', memberName: 'Ali Raza', slotNumber: 1, description: 'Gold, 1 month', quantity: 1, unitAmount: '10800.00', amount: '10800.00' },
  { type: 'MEMBERSHIP', memberName: 'Sara Raza', slotNumber: 2, description: 'Gold, 1 month', quantity: 1, unitAmount: '10800.00', amount: '10800.00' },
];
const quote = {
  quoteId: 'q1', expiresAt: '2027-01-01T00:00:00Z', currency: 'PKR', lines, subtotal: '21600.00', discountTotal: 0, taxLine: null, total: '21600.00',
  memberCount: 2, activation: { requiredMembers: 4, minimumMembers: 2, maximumMembers: 4, filledMembers: 2, canActivate: true },
  allowedActions: { apply: { allowed: true }, request: { allowed: false } },
};

type Calls = { quotes: any[]; applies: any[] };

async function serve(page: Page, notReadyFirst = false): Promise<Calls> {
  const calls: Calls = { quotes: [], applies: [] };
  await signIn(page);
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (await answerShell(route, path, contextFor(false, ['family.view', 'members.create', 'members.view']))) return;
    if (path === '/actions/available') return json(route, { actions: [{ actionKey: 'members.create', tier: 'DIRECT' }] });
    if (path === '/host/family-plans') return json(route, { plans: [PLAN] });
    if (path === '/organizations/me/members') return json(route, { members: [{ id: 'u1', fullName: 'Ali Raza', email: 'ali@example.test', status: 'ACTIVE' }] });
    if (path === '/host/families/staff/quote' && method === 'POST') {
      calls.quotes.push(route.request().postDataJSON());
      if (notReadyFirst && calls.quotes.length === 1) {
        return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ success: false, error: { code: 'family_members_not_ready', details: { familyId: 'draft-1', slots: [{ slotNumber: 2, state: 'INVITED' }] } } }) });
      }
      return json(route, quote);
    }
    if (path === '/host/families/staff' && method === 'POST') {
      calls.applies.push(route.request().postDataJSON());
      return json(route, {
        family: { id: 'f1' }, invoice: { id: 'i1', invoiceNo: 'INV-9', totalAmount: '21600.00', currency: 'PKR', lines },
        activation: { requiredMembers: 4, minimumMembers: 2, maximumMembers: 4, filledMembers: 2, paymentVerified: false }, paymentRequired: true,
      }, 201);
    }
    return json(route, {});
  });
  return calls;
}

async function pickPlanAndPayer(page: Page) {
  await page.goto('/gym/family/sell');
  await expect(page.getByLabel('Family plan *').locator('option', { hasText: 'Family of 4' })).toHaveCount(1);
  await page.getByLabel('Family plan *').selectOption('fp1');
  await page.getByLabel('Find the member').fill('ali');
  await page.getByRole('option', { name: /Ali Raza/ }).click();
}

test.describe('NEW-434: reception family sale', () => {
  test('contactless member with desk consent: the quote body has no contact fields, apply sends the quote id and a key', async ({ page }) => {
    const calls = await serve(page);
    await pickPlanAndPayer(page);
    await page.getByRole('button', { name: /Add a member/ }).click();
    await page.getByLabel('How to add them').selectOption('CONTACTLESS');
    await page.getByLabel('Full name *').fill('Sara Raza');
    await page.getByLabel('Relationship *').selectOption('SPOUSE');
    await expect(page.getByRole('button', { name: 'Get price' })).toBeDisabled();
    await page.getByRole('checkbox').check();
    await page.getByLabel(/^Consent note/).fill('Here at the desk, agrees');
    await page.getByRole('button', { name: 'Get price' }).click();

    const view = page.getByTestId('family-quote');
    await expect(view).toContainText('Ali Raza: Gold, 1 month');
    await expect(view).toContainText('Sara Raza: Gold, 1 month');
    await expect(view.getByTestId('line-TAX')).toHaveCount(0);
    await expect(page.getByTestId('act-filled')).toHaveText('2');
    expect(JSON.stringify(calls.quotes[0])).not.toMatch(/phone|email|mobile/i);
    expect(calls.quotes[0].members[0]).toMatchObject({ slotNumber: 2, identityType: 'CONTACTLESS', contactlessMember: { fullName: 'Sara Raza', noContact: true }, deskConsent: { confirmed: true } });

    await page.getByRole('button', { name: 'Create family' }).click();
    await expect(page.getByTestId('awaiting-verification')).toBeVisible();
    expect(calls.applies).toHaveLength(1);
    expect(Object.keys(calls.applies[0]).sort()).toEqual(['idempotencyKey', 'quoteId']);
    expect(calls.applies[0].quoteId).toBe('q1');
  });

  test('a member invited by email who has not accepted is listed, then Check again prices the family', async ({ page }) => {
    const calls = await serve(page, true);
    await pickPlanAndPayer(page);
    await page.getByRole('button', { name: /Add a member/ }).click();
    await page.getByLabel('Verified email *').fill('sara@example.test');
    await page.getByLabel('Relationship *').selectOption('SPOUSE');
    await page.getByRole('button', { name: 'Get price' }).click();
    await expect(page.getByTestId('slot-2')).toContainText('Place 2: Invited, waiting');
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(page.getByTestId('family-quote')).toBeVisible();
    expect(calls.quotes).toHaveLength(2);
    expect(calls.quotes[0].members[0]).toEqual({ slotNumber: 2, identityType: 'EXISTING_USER', relationship: 'SPOUSE', email: 'sara@example.test' });
    expect(calls.quotes[1].familyId).toBe('draft-1');
  });
});
