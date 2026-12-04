# NEW-423b (CMS): the corrected server contract (2026-12-04)

Branch `feat/new-423b-cms` from `main` `033cd67` (#74). Server: `gymsera_be`
`feat/new-423-ledger-followups` `5ff1dbc`; contract: `docs/API_CONTRACT_V2.md` §21.1.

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
