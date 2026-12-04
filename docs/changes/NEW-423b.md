# NEW-423b (CMS): the corrected server contract (2026-12-04)

Branch `feat/new-423b-cms` from `main` `033cd67` (#74). Server: `gymsera_be`
`feat/new-423-ledger-followups` `5ff1dbc`; contract: `docs/API_CONTRACT_V2.md` §21.1.

## Do not deploy with server `5ff1dbc`

Two server defects break this build and the current one:

1. **Membership status is overwritten.** `GET /subscriptions/staff` and `/subscriptions/staff/:id`
   spread the payment's flags, `status` included, over the subscription row
   (`src/services/subscription.service.js`, `listForStaff` and `getForStaff`). An active membership
   reads `COMPLETED`; a row with no payment loses its status.
2. **Every flag is false on subscription and payment responses**, for the owner too. The controllers
   read `req.grants`, which only the `can()` middleware sets; those routes do not use it. No Verify,
   Reject or Record collection appears in Subscriptions or Payments.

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

## Scenarios

Browser, local server, fake data. Run twice: on `5ff1dbc` as pushed (a short check that confirmed the
two defects above), and in full on the same commit with a **throwaway local patch** for those two
defects only (never committed). The results below are from the patched run; **they do not pass on the
server as pushed** where they involve Subscriptions or Payments actions or statuses.

| Scenario | Result |
|---|---|
| Pending first request, owner / desk without verify | Pass |
| Submitted not collected; collected not verified | Pass |
| Rejected; failed; cancelled uncollected request | Pass |
| Old cancelled request still holding an uncollected payment | **Fail** (server flags allow all three) |
| Cancelled with collected money: verify (membership stays cancelled) | Pass |
| Reject then record again | Pass |
| Renewal; expired; staff-created; Add Member ("Verified by" filled) | Pass |
| Collection on a new business day; into a closed day | Pass |
| Cancel with collected money, and paid active: no reason, ledger unchanged | Pass |
| Members statuses and filter | Pass |
| All-branch totals; mixed-day close; close requested; close approved after a new collection | Pass |
| Receipt after Verify; week and month paging with names | Pass |
| Record Payment for a never-activated person with a pending request | Pass |
| Payments tabs and wording; voided row reads Cancelled | Pass |

## Server problems still open (not changed here)

- The two above.
- `canRecordCollection` is false for a payment recorded by staff, but `collect` on it succeeds. The CMS
  follows the flag, so "Mark as Collected" is not offered on those rows (it is on the live CMS).
- Flags ignore the membership: an old cancelled request with an uncollected payment still offers
  Record collection, Verify and Reject.
- `/ledger/entries`: top-level `email` / `phone` are gated on `members.pii.view`, but the nested `user`
  and `creator` objects carry them regardless (read from code and the response; no built-in role has
  the ledger without that permission, so only a custom grant would be exposed).
- No server test calls the two broken routes' controllers with a caller (the added regression test
  covers `mergeBranchLedgers` only).

## Checks

`tsc` clean; vitest 143 files / 941 tests; lint: the 2 earlier warnings; build compiled; Playwright 55
of 56, the one device test passed on rerun (10/10). Package files unchanged.
