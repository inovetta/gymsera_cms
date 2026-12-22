import { test, expect, Page } from '@playwright/test';
import { BRANCH_ID, answerShell, contextFor, fail, json, signIn } from './support/api';

/**
 * NEW-426 (contract "NEW-426" on gymsera_be feat/new-426-member-gender). No backend is started:
 * every /api/v1 call is answered here with that branch's shapes. The gym's own record of a
 * member's gender: shown with members.gender.view, set / changed / cleared with
 * members.gender.manage, counts only from GET /organizations/me/members/summary, and nothing new
 * on an older server.
 */

const USER_ID = '55555555-5555-4555-8555-555555555555';
const SUB_ID = '66666666-6666-4666-8666-666666666666';
const PAY_ID = '77777777-7777-4777-8777-777777777777';
const VIEW = 'members.gender.view';
const MANAGE = 'members.gender.manage';
const BASE = ['members.view', 'members.create', 'subscriptions.view', 'payments.view', 'payments.record', 'payments.verify'];

const ROLES = {
  owner: { context: contextFor(true, []), view: true, manage: true },
  manager: { context: contextFor(false, [...BASE, VIEW, MANAGE]), view: true, manage: true },
  frontDesk: { context: contextFor(false, [...BASE, VIEW]), view: true, manage: false },
  /** A custom role with manage only: may set it on create / approval, sees nothing. */
  manageOnly: { context: contextFor(false, [...BASE, MANAGE]), view: false, manage: true },
  /** A custom role with neither. */
  neither: { context: contextFor(false, BASE), view: false, manage: false },
};
type Role = keyof typeof ROLES;

/** One page of a bigger list: the cards must show the server's counts, not these two rows. */
const row = (id: string, fullName: string, email: string, gymGender: string | null, flags: Record<string, unknown>, withField: boolean) => ({
  id, fullName, email, status: 'ACTIVE', membershipStatus: 'ACTIVE', planName: 'Monthly', endDate: '2027-01-08', branchName: 'Uptown', createdAt: '2026-01-01',
  ...(withField ? { gymGender } : {}), ...flags,
});
const SUMMARY = { male: 40, female: 35, notSet: 25, total: 100 };

type Calls = { listQueries: URLSearchParams[]; enrolls: any[]; patches: { path: string; body: any }[]; actions: any[]; activations: any[] };

async function serve(page: Page, role: Role, opts: { oldServer?: boolean; refusePatch?: { status: number; code: string; message: string }; gender?: 'MALE' | 'FEMALE' | null } = {}): Promise<Calls> {
  const calls: Calls = { listQueries: [], enrolls: [], patches: [], actions: [], activations: [] };
  const spec = ROLES[role];
  const sendsField = !opts.oldServer && spec.view;
  const gender = opts.gender === undefined ? 'MALE' : opts.gender;
  // Contract NEW-426: flags on every row, callerCapabilities on lists, allowedActions on a review.
  const flags = opts.oldServer ? {} : { canViewGender: spec.view, canEditGender: spec.manage };
  const rows = () => [
    row(USER_ID, 'Ali Raza', 'ali@example.test', gender, flags, sendsField),
    row('u2', 'Sara Khan', 'sara@example.test', null, flags, sendsField),
  ];
  const sub = {
    id: SUB_ID, userId: USER_ID, branchId: BRANCH_ID, membershipPlanId: 'p1', status: 'ACTIVE', updatedAt: '2026-12-01',
    startDate: '2026-12-01', endDate: '2027-01-01', plan: { name: 'Monthly' }, branch: { branchName: 'Uptown' },
    user: { fullName: 'Ali Raza', email: 'ali@example.test' }, ...(sendsField ? { gymGender: gender } : {}),
  };
  const request = { ...sub, status: 'PENDING', createdByRole: 'MEMBER', newMemberRequest: true, ...(sendsField ? { gymGender: null } : {}) };
  const payment = {
    id: PAY_ID, userId: USER_ID, branchId: BRANCH_ID, status: 'PENDING', method: 'CASH', amount: 5000, currency: 'PKR',
    paymentFor: 'MEMBERSHIP', referenceEntityId: SUB_ID, createdAt: '2026-12-08T08:00:00.000Z',
  };
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (await answerShell(route, path, spec.context)) return;
    if (path === '/organizations/me/members/summary') {
      if (opts.oldServer) return fail(route, 404, { message: 'Not found', code: 'not_found' });
      return json(route, spec.view ? { byGender: SUMMARY } : {});
    }
    if (path === '/organizations/me/members' && method === 'GET') {
      calls.listQueries.push(url.searchParams);
      return json(route, { members: rows(), ...(opts.oldServer ? {} : { callerCapabilities: flags }) }, 200, { pagination: { total: 100, page: 1, totalPages: 50 } });
    }
    if (path === '/organizations/me/members/search') return json(route, { user: null });
    if (path === '/organizations/me/members/enroll' && method === 'POST') {
      calls.enrolls.push(route.request().postDataJSON());
      return json(route, { status: 'EXECUTED', user: { id: 'u3' }, subscription: { id: 's3' }, userCreated: true });
    }
    if (path === '/membership-plans/host') return json(route, { plans: [{ id: 'p1', name: 'Monthly', status: 'ACTIVE', currency: 'PKR', price: 5000 }] });
    if (path === '/subscriptions/preview') return json(route, { price: 5000, joiningFee: 0, securityFee: 0, total: 5000 });
    if (path === `/users/${USER_ID}`) return json(route, { user: { id: USER_ID, fullName: 'Ali Raza', email: 'ali@example.test', status: 'ACTIVE', memberSince: '2026-01-01' } });
    if (path === '/subscriptions/staff' && method === 'GET') {
      if (url.searchParams.get('userId')) return json(route, { subscriptions: [sub] });
      return json(route, { subscriptions: [{ ...request, latestPayment: payment }] }, 200, { pagination: { total: 1, page: 1, totalPages: 1 } });
    }
    if (path === `/subscriptions/staff/${SUB_ID}` && method === 'GET') {
      const yes = { allowed: true };
      return json(route, {
        subscription: request, payments: [payment], invoice: null,
        allowedActions: {
          recordCollection: yes, collectAndVerify: yes, verify: { allowed: false }, reject: { allowed: false }, activateWithoutPayment: yes, cancel: yes,
          ...flags,
        },
      });
    }
    if (path === `/subscriptions/staff/${SUB_ID}/collection-preview`) {
      return json(route, { planAmount: 5000, joiningFee: 0, securityFee: 0, waivedAmount: 0, total: 5000, startDate: '2026-12-08', endDate: '2027-01-08', currency: 'PKR' });
    }
    if (path === `/payments/${PAY_ID}/action` && method === 'POST') {
      calls.actions.push(route.request().postDataJSON());
      return json(route, { payment: { ...payment, status: 'VERIFIED' } });
    }
    if (path === `/subscriptions/staff/${SUB_ID}/activate` && method === 'POST') {
      calls.activations.push(route.request().postDataJSON());
      return json(route, { subscription: { ...request, status: 'ACTIVE' } });
    }
    if (path === `/host/branches/${BRANCH_ID}/members/${USER_ID}/gender` && method === 'PATCH') {
      const body = route.request().postDataJSON();
      calls.patches.push({ path, body });
      if (opts.refusePatch) return fail(route, opts.refusePatch.status, { message: opts.refusePatch.message, code: opts.refusePatch.code });
      return json(route, { gymGender: body.gymGender }, 200, { message: 'Member gender updated' });
    }
    if (path === '/attendance') return json(route, { logs: [] });
    if (path === '/payments') return json(route, { payments: [] });
    if (path === '/ledger/today') return json(route, { businessDate: '2026-12-08', ledgerDay: { status: 'OPEN' } });
    return json(route, {});
  });
  await signIn(page, role === 'owner' ? 'GYM_HOST' : 'MEMBER');
  return calls;
}

test.describe('NEW-426 Members list per role', () => {
  for (const role of Object.keys(ROLES) as Role[]) {
    test(`${role}: Gender column and the server's counts ${ROLES[role].view ? 'shown' : 'hidden'}`, async ({ page }) => {
      await serve(page, role);
      await page.goto('/gym/members');
      await expect(page.getByText('Ali Raza')).toBeVisible();
      if (ROLES[role].view) {
        await expect(page.getByRole('columnheader', { name: 'Gender' })).toBeVisible();
        await expect(page.getByTestId('member-gender')).toHaveText(['Male', 'Not set']);
        await expect(page.getByTestId('gender-count-male')).toHaveText('40');
        await expect(page.getByTestId('gender-count-female')).toHaveText('35');
        await expect(page.getByTestId('gender-count-not-set')).toHaveText('25');
        await expect(page.getByTestId('gender-count-total')).toHaveText('100');
        await expect(page.getByRole('combobox', { name: 'Gender filter' })).toBeVisible();
      } else {
        await expect(page.getByRole('columnheader', { name: 'Gender' })).toHaveCount(0);
        await expect(page.getByTestId('gender-summary')).toHaveCount(0);
        await expect(page.getByRole('combobox', { name: 'Gender filter' })).toHaveCount(0);
      }
    });
  }

  test('owner: the filter asks the server for female, then unset; All sends nothing', async ({ page }) => {
    const calls = await serve(page, 'owner');
    await page.goto('/gym/members');
    await expect(page.getByText('Ali Raza')).toBeVisible();
    await page.getByRole('combobox', { name: 'Gender filter' }).click();
    await page.getByRole('option', { name: 'Female' }).click();
    await expect.poll(() => calls.listQueries.at(-1)?.get('gymGender')).toBe('female');
    await page.getByRole('combobox', { name: 'Gender filter' }).click();
    await page.getByRole('option', { name: 'Not set' }).click();
    await expect.poll(() => calls.listQueries.at(-1)?.get('gymGender')).toBe('unset');
    // "All genders" (the first load) sends no gymGender at all.
    expect(calls.listQueries[0].has('gymGender')).toBe(false);
  });

  test('older server: no column, counts or filter, even for the owner', async ({ page }) => {
    await serve(page, 'owner', { oldServer: true });
    await page.goto('/gym/members');
    await expect(page.getByText('Ali Raza')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Gender' })).toHaveCount(0);
    await expect(page.getByTestId('gender-summary')).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Gender filter' })).toHaveCount(0);
  });
});

async function openAddMember(page: Page) {
  await page.goto('/gym/members');
  await expect(page.getByText('Ali Raza')).toBeVisible();
  await page.getByRole('button', { name: 'Add Member' }).click();
  const dialog = page.getByRole('dialog', { name: 'Enroll Member' });
  await dialog.getByPlaceholder('member@example.com').fill('new@example.test');
  await dialog.getByRole('button', { name: 'Lookup' }).click();
  await expect(dialog.getByText(/a new one will be created/)).toBeVisible();
  await dialog.getByRole('combobox', { name: /Membership Plan/ }).click();
  await page.getByRole('option', { name: 'Monthly' }).click();
  await dialog.getByRole('combobox', { name: /Branch/ }).click();
  await page.getByRole('option', { name: 'Uptown' }).click();
  return dialog;
}

test.describe('NEW-426 Add member', () => {
  test('manager: Gender empty by default; the chosen value is sent as gymGender', async ({ page }) => {
    const calls = await serve(page, 'manager');
    const dialog = await openAddMember(page);
    const field = dialog.getByLabel(/^Gender/);
    await expect(field).toHaveValue('');
    await expect(dialog.getByTestId('gym-gender-field')).toContainText("Your gym's own record. A member with an app account also has a gender on that account");
    await field.selectOption('FEMALE');
    await dialog.getByRole('button', { name: 'Enroll Member' }).click();
    await expect.poll(() => calls.enrolls.length).toBe(1);
    expect(calls.enrolls[0]).toMatchObject({ gymGender: 'FEMALE', branchId: BRANCH_ID, planId: 'p1' });
  });

  test('manager: left empty, no gymGender is sent', async ({ page }) => {
    const calls = await serve(page, 'manager');
    const dialog = await openAddMember(page);
    await dialog.getByRole('button', { name: 'Enroll Member' }).click();
    await expect.poll(() => calls.enrolls.length).toBe(1);
    expect(calls.enrolls[0]).not.toHaveProperty('gymGender');
  });

  test('manage-only custom role: may set it, and it is sent', async ({ page }) => {
    const calls = await serve(page, 'manageOnly');
    const dialog = await openAddMember(page);
    await dialog.getByLabel(/^Gender/).selectOption('MALE');
    await dialog.getByRole('button', { name: 'Enroll Member' }).click();
    await expect.poll(() => calls.enrolls.length).toBe(1);
    expect(calls.enrolls[0]).toMatchObject({ gymGender: 'MALE' });
  });

  for (const role of ['frontDesk', 'neither'] as const) {
    test(`${role}: no Gender field`, async ({ page }) => {
      const calls = await serve(page, role);
      const dialog = await openAddMember(page);
      await expect.poll(() => calls.listQueries.some((q) => q.get('limit') === '1')).toBe(true);
      await expect(dialog.getByTestId('gym-gender-field')).toHaveCount(0);
    });
  }

  test('older server: no Gender field for the owner and the body is unchanged', async ({ page }) => {
    const calls = await serve(page, 'owner', { oldServer: true });
    const dialog = await openAddMember(page);
    await expect(dialog.getByTestId('gym-gender-field')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Enroll Member' }).click();
    await expect.poll(() => calls.enrolls.length).toBe(1);
    expect(calls.enrolls[0]).not.toHaveProperty('gymGender');
  });
});

test.describe('NEW-426 Member detail', () => {
  test('manager: set, change and clear through the host route', async ({ page }) => {
    const calls = await serve(page, 'manager', { gender: null });
    await page.goto(`/gym/members/${USER_ID}`);
    const card = page.getByTestId('member-gym-record');
    await expect(card.getByTestId('member-detail-gender')).toHaveText('Not set');
    await expect(card).toContainText("Your gym's own record");
    await card.getByRole('button', { name: 'Edit gender' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit gender' });
    await dialog.getByLabel(/^Gender/).selectOption('MALE');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    expect(calls.patches.at(-1)).toEqual({ path: `/host/branches/${BRANCH_ID}/members/${USER_ID}/gender`, body: { gymGender: 'MALE' } });
  });

  test('manager: clearing sends null', async ({ page }) => {
    const calls = await serve(page, 'manager', { gender: 'FEMALE' });
    await page.goto(`/gym/members/${USER_ID}`);
    await expect(page.getByTestId('member-detail-gender')).toHaveText('Female');
    await page.getByRole('button', { name: 'Edit gender' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit gender' });
    await dialog.getByLabel(/^Gender/).selectOption('');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => calls.patches.at(-1)?.body).toEqual({ gymGender: null });
  });

  test('a refused edit (403 permission_denied) is shown in plain words', async ({ page }) => {
    await serve(page, 'manager', { refusePatch: { status: 403, code: 'permission_denied', message: 'You do not have permission to manage gym gender at this branch' } });
    await page.goto(`/gym/members/${USER_ID}`);
    await page.getByRole('button', { name: 'Edit gender' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit gender' });
    await dialog.getByLabel(/^Gender/).selectOption('FEMALE');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByRole('alert')).toContainText("You don't have permission to set a member's gender");
  });

  test('a refused value (422 invalid_gender) is shown in plain words', async ({ page }) => {
    await serve(page, 'manager', { refusePatch: { status: 422, code: 'invalid_gender', message: 'gymGender must be MALE, FEMALE, or null' } });
    await page.goto(`/gym/members/${USER_ID}`);
    await page.getByRole('button', { name: 'Edit gender' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit gender' });
    await dialog.getByLabel(/^Gender/).selectOption('FEMALE');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Gender must be Male, Female or Not set');
  });

  test('front desk (view only): sees it, no Edit', async ({ page }) => {
    await serve(page, 'frontDesk');
    await page.goto(`/gym/members/${USER_ID}`);
    await expect(page.getByTestId('member-detail-gender')).toHaveText('Male');
    await expect(page.getByRole('button', { name: 'Edit gender' })).toHaveCount(0);
  });

  for (const role of ['manageOnly', 'neither'] as const) {
    test(`${role}: no Gym record card`, async ({ page }) => {
      await serve(page, role);
      await page.goto(`/gym/members/${USER_ID}`);
      await expect(page.getByRole('heading', { name: 'Ali Raza', level: 2 })).toBeVisible();
      await expect(page.getByText('Monthly').first()).toBeVisible();
      await expect(page.getByTestId('member-gym-record')).toHaveCount(0);
    });
  }

  test('older server: no Gym record card for the owner', async ({ page }) => {
    await serve(page, 'owner', { oldServer: true });
    await page.goto(`/gym/members/${USER_ID}`);
    await expect(page.getByText('Monthly').first()).toBeVisible();
    await expect(page.getByTestId('member-gym-record')).toHaveCount(0);
  });
});

async function openRequest(page: Page) {
  await page.goto('/gym/subscriptions');
  await page.getByText('Ali Raza').first().click();
  const detail = page.getByRole('dialog', { name: 'Subscription Detail' });
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Collect and verify', exact: true })).toBeVisible();
  return detail;
}

test.describe('NEW-426 New Member Requests', () => {
  test('owner: Gender empty by default and sent with Collect and verify', async ({ page }) => {
    const calls = await serve(page, 'owner');
    const detail = await openRequest(page);
    const field = detail.getByLabel(/^Gender/);
    await expect(field).toHaveValue('');
    await field.selectOption('MALE');
    await detail.getByRole('button', { name: 'Collect and verify', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Collect and verify' });
    await expect(dialog.getByTestId('collection-total')).toContainText('5,000');
    await dialog.getByRole('button', { name: 'Collect and verify', exact: true }).click();
    await expect.poll(() => calls.actions.length).toBe(1);
    expect(calls.actions[0]).toMatchObject({ action: 'collectAndVerify', gymGender: 'MALE' });
  });

  test('manager: Activate without payment carries the chosen gender', async ({ page }) => {
    const calls = await serve(page, 'manager');
    const detail = await openRequest(page);
    await detail.getByLabel(/^Gender/).selectOption('FEMALE');
    await detail.getByRole('button', { name: 'Activate without payment', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Activate without payment' });
    await dialog.getByRole('button', { name: 'Activate without payment', exact: true }).click();
    await expect.poll(() => calls.activations.length).toBe(1);
    expect(calls.activations[0]).toEqual({ gymGender: 'FEMALE' });
  });

  test('manage-only custom role: picker shown, the value is sent', async ({ page }) => {
    const calls = await serve(page, 'manageOnly');
    const detail = await openRequest(page);
    await detail.getByLabel(/^Gender/).selectOption('MALE');
    await detail.getByRole('button', { name: 'Activate without payment', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Activate without payment' });
    await dialog.getByRole('button', { name: 'Activate without payment', exact: true }).click();
    await expect.poll(() => calls.activations.length).toBe(1);
    expect(calls.activations[0]).toEqual({ gymGender: 'MALE' });
  });

  for (const role of ['frontDesk', 'neither'] as const) {
    test(`${role}: no picker`, async ({ page }) => {
      await serve(page, role);
      const detail = await openRequest(page);
      await expect(detail.getByTestId('gym-gender-field')).toHaveCount(0);
    });
  }

  test('older server (no flags): no picker and an unchanged body', async ({ page }) => {
    const calls = await serve(page, 'owner', { oldServer: true });
    const detail = await openRequest(page);
    await expect(detail.getByTestId('gym-gender-field')).toHaveCount(0);
    await detail.getByRole('button', { name: 'Activate without payment', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Activate without payment' });
    await dialog.getByRole('button', { name: 'Activate without payment', exact: true }).click();
    await expect.poll(() => calls.activations.length).toBe(1);
    expect(calls.activations[0] ?? {}).toEqual({});
  });
});

test.describe('NEW-426 Team permissions screen', () => {
  test('both gender permissions read clearly and say it is the gym record', async ({ page }) => {
    const deskDetail = {
      id: 'desk-1', userId: 'user-desk-1', email: 'desk@example.test', fullName: 'Sana Malik', profileImageUrl: null,
      role: { key: 'DESK', name: 'Front Desk', level: 20 }, scopeType: 'BRANCH', status: 'ACTIVE',
      branches: [{ id: BRANCH_ID, name: 'Uptown' }], hasCustomAccess: false, overrideCount: 0, version: 1,
      overrides: [], effectivePermissions: [VIEW], effectiveScopes: {},
    };
    await page.route('**/api/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      if (await answerShell(route, path, contextFor(true, []))) return;
      if (path === '/team/meta/roles') {
        return json(route, { roles: [{ key: 'DESK', level: 20, name: 'Front Desk', displayName: 'Front Desk', assignable: true, assignableByMe: true, charter: '', defaultScope: 'BRANCH', permissionCount: 1, preset: [] }], myLevel: 100, isOwner: true });
      }
      if (path === '/team/meta/permissions') {
        return json(route, {
          modules: [{
            module: 'members', label: 'Members',
            permissions: [
              { key: VIEW, label: 'View gym-managed member gender', approvable: false, dangerous: false, orgOnly: false, scopes: ['ALL'], note: null },
              { key: MANAGE, label: 'Manage gym-managed member gender', approvable: false, dangerous: false, orgOnly: false, scopes: ['ALL'], note: null },
            ],
          }],
        });
      }
      if (path === '/team') return json(route, { team: [deskDetail], counts: {}, total: 1 });
      if (path === '/team/desk-1') return json(route, deskDetail);
      return json(route, {});
    });
    await signIn(page, 'GYM_HOST');
    await page.goto('/gym/team');
    await page.getByText('Sana Malik').click();
    const panel = page.getByRole('complementary', { name: 'Team member access' });
    await expect(panel.getByText('See member gender (gym record)')).toBeVisible();
    await expect(panel.getByText('Set or change member gender (gym record)')).toBeVisible();
    await expect(panel.getByText(/This is the gym's own record\. A member with an app account also has a gender on that account/)).toBeVisible();
    await expect(panel.getByText(/Changes only the gym's record, not the gender on the member's app account/)).toBeVisible();
  });
});
