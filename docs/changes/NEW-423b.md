# NEW-423b (CMS): the corrected server contract (2026-12-04)

Branch `feat/new-423b-cms` from `main` `033cd67` (#74). Server: `gymsera_be`
`feat/new-423-ledger-followups` `5ff1dbc`; latest retest first; contract: `docs/API_CONTRACT_V2.md` §21.1.

## Short final retest on server `4295624` (`fix/new-423-hotfix`), unpatched (2026-12-07)

CMS unchanged (`1623cf9`). Fresh MySQL 5.7 on port 3337; the server ran its migrations
(`payments.period_start_date` / `period_end_date` present). Fake data, removed afterwards.

**No server bug found. Bug G of `b11e5e0` is fixed.**

| Case | Result | Evidence |
|---|---|---|
| Paid early renewal, then freeze, pay again | Pass | Period 2026-12-27..2027-01-27 paid `201`; freeze `200` (end moves to 2027-01-30); owner and desk again `409 pending_payment_exists`, `details.paymentId` = the renewal payment |
| Same, after a plan change (same price, and to a Rs 1,500 plan), profile edit (`PUT /users/:id`, `members.update` action), check-in, nothing | Pass | Every second payment `409` with that `paymentId`, owner and desk. Stored period of the renewal payment stays 2026-12-27..2027-01-27 |
| Early renewal, three payments | Pass | Paid 10 days ago: `201`, `409`, `409` (owner); desk `201`, verify, `409`, `409`. Paid in the same second as the renewal: now also `201`, `409`, `409` (was all `409`) |
| Expired, no request, bursts 3 / 6 / 12 / 18 (desk and owner) | Pass | All `201`, slowest 0.8 s; right after and 30 s later all `ACTIVE` 2026-12-07..2027-01-07, one payment each, index equal; all 78 payments store period 2026-12-07..2027-01-07 |
| R7-1 | Pass | 200 / 35 days lapsed, with and without the reference: new period, check-in `201`, verify moves nothing |
| R7-5 (CMS UI) | Pass | Lapsed and host-renewed: "Payment recorded successfully", one new payment, check-in `201` |
| Regression subset (9 originals, 10 extras, rounds 6, 7, 8, host renewal × route, request records, member tab) | Pass | Normalised output equal to `b11e5e0` |

Test data note: my scripts backdate old payments by SQL. An old payment whose new period columns are
left at the enrolment day claims the renewed period, so the renewal payment is `409`. With the period
backdated as well, or `NULL` as on pre-035 rows, it is `201` and the next `409`.

## Retest on server `b11e5e0` (`fix/new-423-hotfix`), unpatched (2026-12-07)

CMS unchanged (`1623cf9`, no CMS fix needed). Local server from `b11e5e0`, own MySQL 5.7 on port 3337,
pool 3, fake data, removed afterwards.

**Bugs E and F of `3265ef0` are fixed for realistic data. One new server bug, G (below).**

| Case | Result | Evidence |
|---|---|---|
| Early renewal, three payments | Pass | Member paid 10 days ago (2026-11-27..2026-12-27), owner renews → 2026-12-27..2027-01-27; owner `POST /payments` ×3: `201`, `409 pending_payment_exists`, `409`. Desk: `201`, verify `200`, `409`, `409`. One Rs 1,000 payment for the renewed period, dates unchanged |
| Early renewal in the same second as the last payment | Edge | Payment verified and renewal within one second: all three `409` (the old payment counts as the new period's). 3 s apart: `201`. Test-data timing only |
| Expired, no request, burst 3 / 6 / 12 / 18 (desk and owner) | Pass | Before: all `EXPIRED` 2026-05-21..2026-06-20. All `201`, slowest 0.72 s (desk 18), 1.5 s (owner 18). Right after and 30 s later: all `ACTIVE` 2026-12-07..2027-01-07, exactly one Rs 1,000 payment each, platform index equal. No `ERR_HTTP_HEADERS_SENT` |
| R7-1 expired 200 / 35 days, no request | Pass | With and without the reference: new period at collection, check-in `201`, verify moves nothing |
| R7-5 CMS Payments page | Pass | Lapsed, no request: "Payment recorded successfully", new period, check-in `201`. After a host renewal: same toast, dates unchanged, one new payment |
| Host renewal × route (owner, manager, desk) | Pass | As on `3265ef0` (action / batch collect still not reachable: no open payment after a host renewal) |
| 6 / 18 after host renewals | Pass | All `201`, slowest 0.36 s |
| Rejected cash, take it again | Pass | Desk `201`; a second open one `409` |
| Request records (R8), `subscriptions.cancel`, notices, CMS names | Pass | As on `3265ef0` |
| Member Payments tab, non-owner | Pass | API and CMS for desk, manager, Branch Admin, no-PII manager |
| 9 originals, 10 extras, round 6, R7-2/3/4/6 | Pass | Normalised output equal to `3265ef0` (only ids, emails, QR codes, row counts and notice order differ) |

### Server bug (not patched)

G. **A later change to the subscription reopens a paid early-renewal period.** Freezable plan, member
   paid 10 days ago. Owner `POST /actions/subscriptions.create` → period 2026-12-27..2027-01-27; owner
   `POST /payments` `{"userId":U,"branchId":B,"paymentFor":"MEMBERSHIP","referenceEntityId":S,"method":"CASH","amount":1000}`
   → `201`. Two seconds later owner `POST /subscriptions/staff/S/freeze`
   `{"freezeFrom":"2026-12-09","freezeTo":"2026-12-12"}` → `200`. Owner `POST /payments` (same body) →
   **`201`**: two verified Rs 1,000 payments for one period. Cause: for a period that starts in the future
   the "already paid" check counts a payment only if `verifiedAt`/`collectedAt >= subscription.updatedAt`
   (`payment.service.js`, `42c2a38`); any later update of the subscription row moves `updatedAt`. A check-in
   does not move it; a freeze does.

### Checks

Lint 0 errors, type-check clean, unit tests 146 files / 964 tests, Playwright 56/56, clean `next build`
OK. Package files unchanged.

## Retest on server `3265ef0` (`fix/new-423-hotfix`), unpatched (2026-12-07)

CMS fix `1623cf9`. Local server from `3265ef0`, own MySQL 5.7 on port 3337, pool 3 (the server's
default `TENANT_POOL_MAX_CONNECTIONS`), fake data, removed afterwards. Corrected rules: a host-approved
staff renewal applies at once; a member's own renewal waits for its payment; the payment after a host
renewal attaches to the renewed period once and moves no dates; a lapsed member with no request is
renewed by the desk's cash.

**Not ready to release:** server bugs E and F below. Bugs A to D of `4930566` are fixed.

### CMS fix

The Payments page showed "Front Desk Officer" as the Member on money kept from a rejected or cancelled
member request. The server now marks these `isRequestRecord` and sends `requestedFor`; the CMS shows
that name with "Member request, not added · Requested by Front Desk Officer" under it (older records
without a name: "Member request, not added", "Requested by …"), the app's wording
(`payment_labels.dart`). Test: `tests/components/payments-money.test.tsx`.

### Host renewal, then the payment

Expired member, last paid 2026-05-21. Renewed by owner, manager, or desk (approved by the owner), each
with every route. Period after renewal 2026-12-07..2027-01-07 in every case.

| Route | Result |
|---|---|
| Desk `POST /payments` with `referenceEntityId` | Pass ×3: `201`, dates unchanged at collect and verify, one new payment Rs 1,000 `COMPLETED` after verify, second verify `409`, check-in `201` |
| Desk `POST /payments` without it (CMS Payments page) | Pass ×3, same. Also through the CMS UI: "Payment recorded successfully", dates unchanged, check-in `201` |
| Owner `POST /payments` (collect and verify at once) | Pass ×3: `201 COMPLETED`, dates unchanged |
| Action collect / batch collect | Not reachable: a host renewal creates no open payment, and the member's `POST /me/payment-request` answers `409 "There is no payment due for this membership"`. Batch collect of an unknown id: `200 "0 payment(s) marked as collected"` |
| Second payment after the verified one | Pass: `409 pending_payment_exists` (with and without `referenceEntityId`) |
| **Early renewal (member still active)** | **Fail, bug E** |

### Rounds 7 and 8

| # | Check | Result |
|---|---|---|
| R7-1 | Expired 200 / 35 days, no request, desk collects (with and without the reference) | Pass: new period 2026-12-07..2027-01-07 at collection, check-in `201`, verify moves nothing |
| R7-2 | Collect then verify, verify twice, batch collect | Pass (member renewal request: action collect, `collection-action`, `POST /payments`); second verify `409` |
| R7-3 | Yesterday closed / today closed | Pass: lands on 2026-12-07; today closed `409 ledger_day_closed` twice for owner and desk, row unchanged |
| R7-4 | Reject collected cash: notices | Pass: owner, org admin, branch manager, Branch Admin, no-PII manager |
| R7-5 | CMS Payments page, lapsed member, no request | Pass: "Payment recorded successfully", new period, check-in `201` |
| R7-6 | Desk verify | Pass: `403` |
| R8-7 | Add Member request, "Yes", rejected / cancelled | Pass: `FAILED` / `CANCELLED` record, collector and collection time kept, no member, not in ledger or Close Day blockers, never `COMPLETED`; verify / collect `409` |
| R8-7 | "Not yet", rejected / cancelled | Pass: no record (no money taken) |
| R8-7 | Assign-plan and `subscriptions.cancel` requests | Pass: "Yes" refused `400 … has no payment to collect`; no record after reject or cancel |
| R8-9 | Names and notices | Pass: API `requestedFor` = the member; CMS shows it (fixed above). Requester notified ("Your request — Add member: … — was rejected / cancelled"); owner notice uses the request summary, not an id; renewal titles "Renew — <member name>" |

Member Payments tab, non-owner (member with one verified, one rejected, one awaiting verification):
API with the branch `200`, 3 rows, none of another member, for manager, desk, Branch Admin and the
no-PII manager (without a branch `400`, which the CMS avoids). CMS page: all 3 rows for desk, manager
and Branch Admin; Verify / Reject only for the manager.

### Earlier cases

All 9 originals, 10 extras and 8 round-6 checks pass again. Same membership 3/5/10 at once: one `201`,
the rest `409`. Different memberships 3/5/10 at once, and 6 or 18 after host renewals: all `201`,
exactly one Rs 1,000 payment each, slowest 0.35 s. **Lapsed members with no request: bug F.**

### Server bugs (not patched)

E. **An early renewal accepts any number of payments.** Member enrolled and paid (verified) today,
   period 2026-12-07..2027-01-07. Owner `POST /actions/subscriptions.create`
   `{"branchId":B,"payload":{"subscriptionId":S,"memberUserId":U,"planId":P}}` → `200`, period
   2027-01-07..2027-02-07. Then owner `POST /payments`
   `{"userId":U,"branchId":B,"paymentFor":"MEMBERSHIP","referenceEntityId":S,"method":"CASH","amount":1000}`
   three times → `201 Payment recorded` `COMPLETED` each time: four Rs 1,000 payments for two periods.
   Same with the desk (collect, verify, collect again). Cause: the new "already paid" check only counts
   payments with `businessDate >= startDate` of the period (`payment.service.js`, `periodStartDate`);
   an early renewal starts in the future, so today's payment for it never counts.
F. **Lapsed-member payments queue behind each other and answer `408` while still being written.**
   Desk (or owner) `POST /payments` for expired members with no renewal request, different
   memberships, at once: 1 → 97 ms; 3 → 2.1 s each; 6 → 4.2 s; 12 or 18 → **every one `408
   request_timeout` at 15 s**. The writes go on after the `408` (rows created up to 26 s later): 4 of
   18 sat `ACTIVE` with the old expired dates and 1 with new dates in the tenant row but old ones in
   `member_subscription_index` until the late work finished (about 40 s); log
   `ERR_HTTP_HEADERS_SENT`; the next request on the server took 42 s. In the end each membership had
   exactly one payment and the right period, but the desk was told every one failed. The same counts
   after a host renewal, or on ordinary memberships, are all `201` in under 0.4 s, so the slow part is
   the lapsed-member path: payment and `ACTIVE` committed with the old dates, then `applyRenewal` and its
   notices run after the transaction (`payment.service.js:441-520`, index synced in `afterCommit` at
   `:77`). No lock-wait retries logged.

### Checks

Lint 0 errors (the same warnings as before), type-check clean, unit tests 146 files / 964 tests,
Playwright 56/56 (one devices cut-over test timed out in the first full run and passed in its spec
run and a second full run; unrelated), clean `next build` OK. Package files unchanged.

## Retest on server `4930566` (`fix/new-423-hotfix`), unpatched (2026-12-07)

CMS fix `a545fcd`. Local server from `4930566`, own MySQL 5.7 (default SQL mode), pool 3, fake data,
removed afterwards. Same roles as below. Browser: production build against that server.

**Not ready to release:** server bugs A to C below.

### CMS fix

Approvals said "Payment collected and verified" on every decided request with a collector: also on
requests rejected or withdrawn after the desk took the cash, and on approved ones whose cash was
rejected. Now "verified" only for `paymentStatus: COMPLETED`; rejected or withdrawn: "Payment was
collected — the request was rejected (withdrawn), so give the money back"; approved with rejected
cash: the app's "Payment rejected, membership still active. Cancel it if the money will not come."
Test: `tests/components/approvals-page.test.tsx`. **The app has the same wording bug**
(`approvals_inbox_screen.dart:425-426`), for Agent B.

### Round 7 and 8

| # | Check | Result |
|---|---|---|
| R7-1 | Expired, last paid long ago, desk collects | **Fail** without a renewal request (bug A). With one: pass, new period 2026-12-07..2027-01-07, check-in `201` |
| R7-1 | Host Renew screen (`/actions/subscriptions.create` then `POST /payments`) | **Fail:** renewal applies, payment `409` (bug B). Owner, manager, and desk after approval |
| R7-2 | Collect then verify, verify twice, batch collect | Pass: end date moves once (action collect, `collection-action`, `POST /payments` with and without `referenceEntityId`); second verify `409` |
| R7-3 | Yesterday's open payment, yesterday closed | Pass: lands on 2026-12-07 (desk and owner). Today closed: owner and desk `409 ledger_day_closed` twice; row unchanged (`PENDING`, no collector) |
| R7-4 | Reject collected cash: notices | Pass: owner, org admin, branch manager, Branch Admin (and no-PII manager) |
| R7-5 | Payments page renews an expired member | Pass with a renewal request ("Payment recorded successfully", new period). Without one: same toast, period not renewed (bug A) |
| R7-6 | Desk `POST /payments/:id/verify` | Pass: `403 permission_denied` |
| R8-7 | Add Member request, "Yes", rejected | Kept `FAILED`, Rs 1,000, today, reason; no member, no subscription; owner notified; not in ledger rows or totals, not a Close Day blocker, never `COMPLETED`; verify / collect on it `409`. **Fail:** collector and time lost (bug C) |
| R8-7 | Assign-plan request, "Yes", rejected | **Fail:** "Yes" refused, `400 "subscriptions.create" has no payment to collect`, yet the rejection writes a Rs 1,000 `FAILED` record (bug C) |
| R8-8 | Same requests, "Not yet", cancelled | Pass: `CANCELLED` (legacy `status: FAILED`), no collector, "Request cancelled" |
| R8-9 | How the CMS shows them | Payments: own rows, Rejected / Cancelled with the reason, **Member column "Front Desk Officer"** (bug D). Approvals: request status, reason, money note (fixed above). Not in Ledger, Members or Subscriptions |

### Earlier cases

All 9 originals, 10 extras and 8 round-6 checks pass again, except where bugs A and B apply (lapsed
renewal without a request). Concurrency: one `201`, the rest `409`, never `500` or `408`; slowest
3.2 s (10 on one open renewal).

### Server bugs (not patched)

A. **Collecting from an expired member with no renewal request does not start a period.** Member
   ended 2026-06-20 (or 2026-11-27); desk `POST /api/v1/payments`
   `{"userId":U,"branchId":B,"paymentFor":"MEMBERSHIP","method":"CASH","amount":1000}` (with or without
   `"referenceEntityId":S`): `201 Payment recorded`, `STAFF_COLLECTED` on today, subscription `ACTIVE`
   but dates unchanged; `POST /attendance/manual` `403 "Subscription has expired"`; lookup `EXPIRED`.
   Owner verify does not change the dates either. Contract A12.2 says collection starts a new period.
B. **Host Renew screen still `409`.** Owner `POST /actions/subscriptions.create`
   `{"branchId":B,"payload":{"subscriptionId":S,"memberUserId":U,"planId":P,"startDate":"2026-12-07"}}`
   → `200 Done`, period 2026-12-07..2027-01-07; then `POST /payments`
   `{"userId":U,"branchId":B,"paymentFor":"MEMBERSHIP","referenceEntityId":S,"method":"CASH","amount":1000}`
   → `409 pending_payment_exists`, `paymentId` of the verified payment of 2026-05-21. The member keeps
   access with no payment for the new period.
C. **Rejected-request records lose the collection.** `/approvals/:id/collect` stores
   `collected_by/collected_at/collection_method` on the request (`approval.service.js:452`); the
   rejection record reads only `payload.paymentCollected` (`:46`), so the record has no collector and
   no time. For an assign-plan request "Yes" is refused (`400`) but reject/cancel still writes a
   Rs 1,000 record.
D. The records are filed under the requester (`userId` = desk user), so Payments shows the desk
   officer as the member. The name the request was for is not on the record. Notice text uses the
   request id (`Payment request 6385a6ba-… was cancelled`); renew request titles show the member id.

### Checks

Lint 0 errors (2 earlier warnings). `tsc` clean. Vitest 146 files / 963 tests. Playwright 56 of 56.
Clean `next build` (placeholder API URL). Package files unchanged.

## Retest on server `2b80a8a` (`fix/new-423-hotfix`), unpatched (2026-12-07)

CMS `7dc21c6`, unchanged (no CMS fix needed this round). Local server from `2b80a8a`, own MySQL 5.7
(default SQL mode), default tenant pool (3), fake data, removed afterwards. Roles: Owner, Branch
Manager, Front Desk, Branch Admin (no `payments.verify`), Manager with `members.pii.view` denied.
HTTP for every case. In a browser (production build): Add Member as desk ("Yes" and "Not yet") and as
Branch Admin, Subscriptions list and detail, Members, Payments "Record Payment".

**Not ready to release:** server bugs 1 to 4 below.

### Round-6 checks

| # | Check | Result |
|---|---|---|
| 1 | Add Member request, cash, "Not yet" / "Yes" | Pass. Not yet: `PENDING`, `collectedBy` null (also with the app's `paymentMethod: CASH`). Yes: `STAFF_COLLECTED`, collector = desk user. Same through the CMS screen |
| 2 | Second `POST /payments` after verify; freeze | Pass: `409 pending_payment_exists` + `paymentId`, owner and desk, with or without `referenceEntityId`, while frozen and after the freeze ends (end set in SQL: no staff unfreeze route) |
| 3 | Expired member renews, desk takes cash | Pass with `referenceEntityId` (`POST /payments`): `ACTIVE` 2026-12-06..2027-01-06, check-in `201`, lookup `ACTIVE`, verify twice keeps the end date (second `409`). **Fail** through "Record collection" and batch collect (bug 1) and through the Payments page (bug 3) |
| 4 | 3, 5, 10 at once | Pass: one `201`, rest `409`, same membership; all `201` for different ones; double tap on 10 = 10 `201` + 10 `409`. No `500`, no `408`; slowest 6.2 s (10 on one open renewal). **Fail:** open payment dated yesterday, yesterday closed (bug 2) |
| 5 | Rejected uncollected request | Pass: `requestStatus: REJECTED`, `paymentRejected: true`, reason, list and detail. CMS: Payment "Rejected", "Rejected: Wrong plan chosen"; membership badge stays "Active" |
| 6 | Branch Admin without `payments.verify` | Pass: enroll (plain, `CASH`, `BANK_TRANSFER`), `POST /host/branches/:id/members`, `POST /subscriptions/staff`: none verified (0 rows) |
| 7 | Contacts on `/organizations/me/members` without `branchId` | Pass: Manager, Front Desk, Branch Admin 100/100; no-PII manager 0. Also 0 on subscriptions, payments, ledger entries, invoices, users, branch members |
| 8 | Reject collected cash | Pass: `ACTIVE`, check-in `201`, `paymentRejected: true`, owner notified. **Fail:** branch manager not notified (bug 4). CMS: list "Active" + Payment "Rejected"; detail "Rejected: Money not received", invoice "Cancelled" |

### Earlier cases

| # | Case | Result |
|---|---|---|
| 1 | Desk Add Member with cash | Pass (above) |
| 2 | Desk assign-plan with cash | Pass: `STAFF_COLLECTED`, desk as collector |
| 3 | Renewal with money | Paid: pass (`409`). Lapsed: bugs 1, 3, 5 |
| 4 | Collect and verify / record only | Pass |
| 5 | No contacts without `members.pii.view` | Pass |
| 6 | Members and requests statuses | Pass |
| 7 | Collected money on a cancelled membership | Pass: verified one (stays `CANCELLED`), rejected one |
| 8 | Ledger and Close Day | Pass: `totals.total` number, `409` with count 42 and amount 42000 (owner and manager) |
| 9 | Member Payments tab, non-owner | Pass with `branchId` |
| x1 | `/me/payment-request` reuse | Pass: same payment, amount 1 ignored |
| x2 | Renewal `POST /payments` paid / lapsed | Paid pass; lapsed bug 5 |
| x3 | Simultaneous | Pass (round-6 check 4) |
| x4 | Branch Admin Add Member with cash | Pass: `STAFF_COLLECTED`, not verified (CMS screen too) |
| x5 | `POST /payments` and collect activate | `POST /payments` pass; collect: bug 1 |
| x6 | Cash on today's business day | Fail: bug 2 |
| x7 | Desk direct routes | Pass: verify `403`, direct add `403`. `POST /payments/:id/verify` still `404` not `403` |
| x8 | Manager / desk contacts | Pass |
| x9 | `GET /invoices?branchId=` | Pass |
| x10 | Request status and reason | Pass |

### Server bugs (not patched)

1. **Collecting a renewal does not renew.** Expired member, `POST /subscriptions/:id/renew` (member),
   then desk `POST /payments/:id/action {"action":"collect","method":"CASH"}`: `200`, subscription
   `ACTIVE` with the old dates 2026-10-27..2026-11-26; check-in `403 "Subscription has expired"`;
   lookup `EXPIRED`. `POST /payments/collection-action {"paymentIds":[id],"method":"CASH"}`: stays
   `EXPIRED`. The new period appears only when the owner verifies. `payment.service.js:1052-1055`
   activates without `applyRenewal`; the batch route (`:1237`) does neither; `POST /payments`
   (`:484-491`) does it right. This is the CMS's "Record collection".
2. **Cash lands on a closed day (bug 1 of `ffb2df8`, still open).** Uncollected `PENDING` payment dated
   2026-12-05, that day closed, then desk `POST /payments`
   `{"userId":U,"branchId":B,"paymentFor":"MEMBERSHIP","referenceEntityId":S,"method":"CASH","amount":1000}`:
   `201`, `STAFF_COLLECTED`, `business_date` 2026-12-05; owner verify `409 ledger_day_closed`. Owner
   with the same body: `409 ledger_day_closed`, **but the row is left `STAFF_COLLECTED`** with the owner
   as collector. The reuse branch (`payment.service.js:339-347`) never writes the `businessDate` from
   `:306`; the owner's verify runs after the commit (`:480`).
3. **Payments page cannot take a renewal.** Same body without `referenceEntityId` (what the Payments
   page sends) for an expired member, renewal requested or not: `422 membership_required`. Lookup
   now finds the person (`exists: true`) but sends `subscriptions: []`, so the CMS has no id to send.
   The CMS shows "A unique open membership is required for a membership payment".
4. **Branch managers get no rejection notice.** Owner and org admin do. `payment.service.js:1167` looks
   for `roleKey` `BRANCH_MANAGER`; assignments are stored as `MANAGER`.
5. Lapsed member, no renewal requested, `POST /payments` with `referenceEntityId`:
   `409 pending_payment_exists` naming the verified payment of the ended period (2026-10-27). The
   period's `paid_at`/`verified_at` were moved back too. Was `201` on `ffb2df8`. Owner to say whether
   the desk may renew this way.

### Seen, not changed

- Cash marked collected on a request that is then cancelled or rejected leaves no payment row.
- A cancelled membership reads "Expired · Ended 6 Jan 2027" in Members (server `membershipStatus:
  EXPIRED`, `subscriptionStatus: CANCELLED`); as the app does (NEW-244), hover says cancelled.
- A rejected request or rejected cash keeps the membership "Active" (contract A12: access retained).

### Checks

Lint 0 errors (2 earlier warnings). `tsc` clean. Vitest 146 files / 962 tests. Playwright 56 of 56.
Clean `next build` (placeholder API URL). Package files unchanged.

## Retest on server `ffb2df8` (`fix/new-423-hotfix`), unpatched (2026-12-06)

CMS commit `f78af46`. Local server from `ffb2df8`, own MySQL 5.7, fake data. Roles: Owner, Branch
Manager, Front Desk, Branch Admin (no `payments.verify`), and Manager and Front Desk with
`members.pii.view` denied. Browser (Chromium) against a production build; "HTTP" marks steps with no
CMS screen.

**Not ready to release: the server bugs below include wrong money records.**

### CMS fixes

- Add Member by someone without `payments.verify` now asks the method received and sends
  `paymentMethod` and `paymentCollected`, so the money is Awaiting verification, not Verified.
- "Collect and verify" in one step; "Payment already collected?" on a request sent for approval.
- Member detail Payments tab asks by branch (was `400` for non-owners).
- Members list names the branch for someone who works at one, so contacts come back.
- Record Payment wording follows `payments.verify`.
- No Phone column or user-id fragment without contacts. Ledger and branch report dates formatted.

### Nine cases

| # | Case | Result |
|---|---|---|
| 1 | Front desk Add Member with cash | Pass: approved, `ACTIVE`, "Awaiting verification", check-in recorded |
| 2 | Front desk assign-plan with cash (HTTP) | Pass |
| 3 | Renewal with money | Pass for a paid member: one payment, second refused with a clear message. Lapsed: server bug 2 |
| 4 | Collect and verify / record only | Pass |
| 5 | No contacts without `members.pii.view` | Pass (only the person's own phone on `/me/context`) |
| 6 | Members and New Member Requests | Pass; legacy `status` values only. Rejected money: server bug 7 |
| 7 | Collected money on cancelled requests | Pass: verified one, rejected one |
| 8 | Ledger and Close Day | Pass: buckets right, `totals.total` a number, `409` shows count and amount, no "Variance" label |
| 9 | Member Payments tab, non-owner | Pass |

### Ten extra checks

| # | Check | Result |
|---|---|---|
| 1 | `/me/payment-request` reuses the open payment (HTTP) | Pass: client amount `1` ignored, `1000` kept |
| 2 | Renewal `POST /payments`, paid and lapsed | Paid pass. Lapsed fail: server bugs 2, 10 |
| 3 | 3, 5, 10 simultaneous (HTTP) | No `408`. Fail when no payment is open: `500` (server bug 4) |
| 4 | Branch admin without verify, Add Member with cash | CMS pass after fix. Server fail: bug 5 |
| 5 | `POST /payments` and `collect` activate | `collect` pass, including expired. `POST /payments` fails for expired: bug 2 |
| 6 | Cash lands on today's business day | `collect` pass. `POST /payments` fail: bug 1 |
| 7 | Front desk direct route `403`; request flow | Pass |
| 8 | Contacts for Manager and Front Desk | `users/:id` pass. Member list without `branchId` fail: bug 8 (CMS names the branch) |
| 9 | `GET /invoices?branchId=` | Pass |
| 10 | Requests show status and reason | Payment reads "Rejected" with the reason; the request's status stays "Pending": bug 9 |

### Server bugs (not patched)

1. `POST /api/v1/payments` on an uncollected payment dated 3 days ago, that day closed
   (`{"userId":U,"paymentFor":"MEMBERSHIP","referenceEntityId":S,"method":"CASH","amount":1000}`):
   `201 Payment recorded`, `STAFF_COLLECTED`, business date stays on the closed day. Owner
   `POST /payments/:id/action {"action":"verify"}` then answers `409 ledger_day_closed`.
2. Same body, member `EXPIRED` with a renewal requested: `201`, subscription stays `EXPIRED`,
   check-in `403`. After owner verify it reads `ACTIVE 2027-01-06..2027-02-06` on 2026-12-06.
3. **Second charge for a paid period.** `POST /subscriptions/staff/:id/freeze` on a paid member, then
   the same body: `201`, a second `STAFF_COLLECTED` payment. Before the freeze it answered `409`.
4. Same body sent at once for a lapsed member with no open payment: 5 requests gave one `201`, one
   `500 database_error`, three `409`; 10 gave one `201`, two `500`, seven `409` ("Lock wait timeout").
   Ten on an open request took up to 8 s.
5. `POST /api/v1/organizations/me/members/enroll` as Branch Admin
   (`{"email":E,"fullName":N,"planId":P,"branchId":B}`, or with `"paymentMethod":"BANK_TRANSFER"`):
   `201`, payment `COMPLETED` (Verified). The caller has no `payments.verify`. Any client that omits
   `paymentCollected` gets this.
6. The same route as Front Desk (`202`), never marked collected, then
   `POST /approvals/:id/approve`: without `paymentMethod` the payment is `COMPLETED`; with
   `"paymentMethod":"CASH"` (the app sends it) it is `STAFF_COLLECTED`. Neither can mean "not collected".
7. Rejecting collected money (`{"action":"reject","rejectedReason":"Money not received"}`) leaves the
   subscription `ACTIVE`; check-in `201`. Owner to confirm whether this is wanted.
8. `GET /api/v1/organizations/me/members` with no `branchId`: Manager, Front Desk and Branch Admin
   get no email or phone (12 members, 0 contacts). With `?branchId=` they do.
9. `{"action":"reject","rejectedReason":"Wrong plan chosen"}` on an uncollected request: `200`;
   `requestStatus` and the subscription stay `PENDING`.
10. Expired member: `GET /host/branches/:id/members/lookup?email=` reports no member, and
    `POST /payments` without `referenceEntityId` answers `422 membership_required`. The CMS Payments
    "Record Payment" therefore says "No member with the email … was found". Record it from the
    subscription's detail instead ("Record collection"), which passes.

### Playwright `e2e/ledger.spec.ts:69`

Not this change: with it in place the full run passes (56 of 56) and the file passes 20 of 20 over
five repeats. The failing run's output was not kept; the nearly full disk is the likely cause, not
a proven one.

### Checks

Lint: 0 errors. `tsc` clean. Vitest 146 files / 962 tests. Playwright 56 of 56. Clean `next build`
(placeholder API URL). Package files unchanged.

## Retest on server `c0f5b82`, unpatched

Local server, own MySQL 5.7, fake data, default settings.

### CMS fixes in this round

| Server change | CMS |
|---|---|
| Collected money is `status: "PENDING"`, exact value in `paymentStatus` | Reads "Awaiting verification" again; the Payments "Awaiting verification" tab was empty and lists it again |
| Cash stored by older code as `PENDING` with a collector | Reads "Awaiting verification", as the server counts it |
| Reject now asks for `payments.verify` | Payments, Subscriptions and the branch tab use that key |
| Member detail offered Verify and Reject on any `PENDING` payment | Follows the server flags and `payments.verify`; shows the same status words as elsewhere |

Tests: `tests/components/new-423-collected-reads-pending.test.tsx` (new). Four older tests expected the
front desk to see Reject; they now expect the server's rule.

### Confirmed

| Item | Result |
|---|---|
| Front desk cash is `STAFF_COLLECTED`, in the ledger and totals, blocks Close Day and a close approval until verified | Pass (cash, bank transfer, with and without `referenceEntityId`) |
| Second payment refused: uncollected, collected, desk cash, active paid, renewal; with and without `referenceEntityId` | Pass, `409 pending_payment_exists` |
| Subscription list, detail, payments list, by id and ledger agree on payment status | Pass (16 memberships, three roles) |
| Front desk verify and reject on `/payments/:id/action` | Pass, `403 permission_denied` |
| Owner verifies an old uncollected payment | Pass; lands on today; refused with `409 ledger_day_closed` when today is closed |
| Old `PENDING` row with a collector (set up by hand) | In the ledger, blocks close, owner can verify |

### Failed on the server

1. **Three payments recorded at once stall the server.** Default tenant pool (3 connections): three
   simultaneous `POST /payments`, same member or three different members, all answer
   `408 request_timeout` after 15 s. In the same-member runs one payment was still created afterwards.
   Cause: inside the transaction, `payment.service.js:331` (`branchCurrency`, no `transaction`) and
   `invoice-sequence.service.js:78` need a second connection. The same code is on `main` and `044f6fc`.
   With `TENANT_POOL_MAX_CONNECTIONS=20`, six at once gave one `201` and five `409`.
2. **Contacts without `members.pii.view`** (manager with a DENY override; no built-in role): email and
   phone in `GET /organizations/me/members` (no branch), `GET /organizations/me/members/search`,
   `GET /users`, `GET /users/:id`, `GET /invoices?branchId=`. The CMS Members, member detail and
   Invoices screens show them.
3. **A second payment is accepted without a membership link** (`201`, `paymentFor MEMBERSHIP`, no
   invoice) when the request omits `paymentFor`, or omits `branchId` (owner). The CMS sends both.
4. `POST /payments/:id/verify` as front desk answers `404 Payment not found`, not 403.

### Seen, not changed

- A paid active member's second membership payment is now refused: "An open payment already exists
  for this membership". The contract says so; confirm the wording and the behaviour are wanted.
- Front desk "Add Member" with cash waits for approval; nothing is in the ledger until then.
- CMS follows the flags, so an uncollected payment is verified in two steps (record collection, then
  verify), although the server still accepts a one-step verify from an owner.
- CMS member detail, Payments tab: `400` for non-owners (the request has no `branchId`). Older than
  this change.

### Checks

`tsc` clean; vitest 145 files / 950 tests; lint: the 2 earlier warnings; Playwright 56 of 56.
No build run. Package files unchanged. Migration 035 backfill not tested.

## Retest on server `ca51270` (`fix/new-423-hotfix`), unpatched

Local server, own temporary MySQL, fake data, no test-only patches. This replaces the `5ff1dbc`
results below: both defects found there (membership status overwritten, every flag false) are fixed.
Run first on `7a282f5`, then again in full on `ca51270`.

### Flags (`canRecordCollection`, `canVerify`, `canReject`; T = true, f = false)

| Payment | Owner / manager | Front desk |
|---|---|---|
| Not collected | T f f | T f f |
| Collected, awaiting verification | f T T | f f f |
| Verified, failed, cancelled | f f f | f f f |
| Ledger entries: weekly, monthly, `/entries` | as above | 403 |

A payment recorded by the desk: cash is stored with `collectedBy`, so it reads as collected (f T T
for the owner); a bank transfer reads as not collected (T f f).

On `7a282f5` only, `GET /subscriptions/staff/:id` sent `canVerify: null, canReject: null` for money not
yet collected, and the CMS offered Verify and Reject. `ca51270` sends `false`; the CMS also treats
`null` as "no" now.

### Scenarios

| Scenario | Result |
|---|---|
| Subscription `status` not overwritten | Pass |
| Subscription detail, uncollected request: boolean flags, no Verify / Reject | Pass (failed on `7a282f5`) |
| `membershipStatus` on the branch member list and lookup | Pass |
| Second payment while an uncollected one is pending (also two at once) | Pass: 409 `pending_payment_exists` |
| Second payment while a **staff-recorded** one is pending | **Fail:** `201 "Payment recorded"` |
| Staff-recorded pending payment reaches the ledger | **Fail:** see below |
| `/ledger/entries` contacts without `members.pii.view` | **Fail:** nested `user.email/phone`, `creator.email/phone`, `verifier.email`, `collector.email` |
| `/ledger/today`, `/ledger/day` contacts without it | Pass |
| Subscription and payment responses contacts without it | **Fail:** nested `creator`, `user`, `collector`, `verifier` |
| CMS screens without it | Pass: no contact shown |
| Requests: pending, collected, rejected, failed, cancelled, old cancelled | Pass |
| Verify money on a cancelled membership (stays cancelled) | Pass |
| Reject (after collection) then record again | Pass |
| Renewal, expired, staff-created, Add Member "Verified by" | Pass |
| Collection on a new business day; into a closed day | Pass |
| Cancel with collected money, and paid active: no reason, ledger unchanged | Pass |
| Members statuses and filter | Pass |
| Record Payment lookup of a never-activated person | Pass |
| All-branch totals; mixed-day close; close requested; approval after a new collection | Pass |
| Receipt after Verify; week and month paging with names | Pass |
| Payments tabs, actions and wording; voided row reads Cancelled | Pass |

### Server problems open on `ca51270`

1. **Desk-recorded cash can be left out of the ledger for good.** It is stored `PENDING` with
   `collectedBy`. It is not in ledger rows or totals and does not block a close. Once the day is closed,
   verify answers `409 ledger_day_closed`. The flags call it collected (`canRecordCollection: false`), so
   the CMS offers no way to move it into the ledger first, and it still reads "Not collected".
2. A second payment is accepted (`201 "Payment recorded"`) while that desk-recorded cash is pending.
3. Contacts in nested objects (above). No built-in role is affected; tested with a manager whose
   `members.pii.view` was denied by override.
4. Flags and routes disagree: an owner can still reject an uncollected payment (flag false, 200), and a
   desk user can reject a collected one (flag false, 200). The CMS follows the flags, so an
   uncollected request can now only be cancelled, not rejected.
5. The Payments page records without `referenceEntityId`, so the duplicate check does not apply there.

### Checks

`tsc` clean; vitest 144 files / 943 tests; lint: the 2 earlier warnings; Playwright 56 of 56.
No build run. Package files unchanged.

## Earlier: server `5ff1dbc`

Two defects made Subscriptions and Payments unusable on it (status overwritten; every flag false).
The scenarios below were run with a throwaway local patch for those two.

## What changed in the CMS

| Server change | CMS |
|---|---|
| `totals.total` is a number again; bucket is `totalBucket` | Ledger totals read `totalBucket`, then `total` |
| `status` legacy, exact value `paymentStatus` | Payment badges read the exact value (a voided payment says Cancelled) |
| Flags on every payment payload | Subscriptions, Payments, branch payments tab and ledger follow them, then the person's permissions |
| Cancelling is never blocked | The void-reason box is removed |
| Collected money on a closed request can be verified or rejected | The CMS's narrowing of Reject is removed |
| Entries carry member and collector names | The fallbacks to nested `user` / `collector` are removed |
| Approval-time close refusal is structured | Approvals shows the direct close's dialog |
