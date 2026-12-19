# NEW-433 (CMS): additional services

Contract: `docs/changes/NEW-433.md` (server branch `feature/new-433-services`) and NEW-432.md.
The server decides all money; the CMS shows `lines[]` as returned, no tax row when `taxLine` is null.

| Issue | Root cause | Pattern reused | Fix | Test |
|---|---|---|---|---|
| No way to manage services | No CMS screens | Phase 2 pages, `holdsAtBranch`, action tiers | `/gym/services` catalog, detail, options (add, edit, deactivate with reason, duplicate), `service_option_required`, price preview | `new-433-services-catalog.test.tsx`, e2e catalog and duplicate |
| Reception cannot sell a service | No sale flow | Quote panel, idempotency key | `/gym/services/sell` and member profile button; fresh key per attempt, reused on retry; invoice lines, payment state, awaiting verification | `new-433-services-sales.test.tsx`, e2e sale |
| Purchases not visible or actionable | No screens | Payments and refund screens | Purchases list and detail (behind `servicePurchasesApi`, empty state on 404), record payment at the exact amount, use/restore sessions, cancel with reason; refunds stay on Payments | sales tests, e2e session use |
| No service revenue view | No report | Reports pages | `/gym/services/report` | catalog tests |
| SERVICE payments unreadable | Generic For cell | Payments table | `PaymentForCell` shows service, option, purchase link and invoice lines | sales tests |
| Raw error codes | No mapping | Referral error map | `lib/services/errors.ts` (all contract codes) | catalog tests |

## Contract alignment (server commit a916dbf, branch feature/new-433-services)

Real calls (contract **Implemented**): catalog list/detail/create/update, options add/edit/deactivate/duplicate, pricing preview,
reception sale, session use and restore, cancel, service revenue report.
Still mocked behind `servicePurchasesApi` (contract **Planned**): `GET /host/services/purchases` and `/:purchaseId`
(`quoteId`, `paymentId`, `memberName`, `serviceName`, `optionName`, `allowedActions {view, recordPayment, useSession, restoreSession, cancel}`,
`sessionEvents`), and the staff `GET /payments` SERVICE context (`servicePurchase`, `invoice`).

Applied from the owner's answers: services have no request tier (the tier lookup and notes are gone; buttons follow permission and the
server's `{allowed, reasonCode}`); `service_option_in_use` (409) copy; option `trainerName`; new codes `service_option_inactive`,
`branch_inactive`, `trainer_not_available`, `service_purchase_not_cancellable`, `service_payment_decision_required`;
Record payment stays disabled until the purchase carries `quoteId`.

## Contract e13f2dc (staff purchase routes)
Now **real**: `GET /host/services/purchases` and `GET /host/services/purchases/:purchaseId` (no "not available yet" fallback; every error is shown).
The detail page shows the invoice, payment state and `sessionEvents` history as sent. Buttons come only from the purchase's `allowedActions`
`{view, recordPayment, useSession, restoreSession, cancel}` (each `{allowed, reasonCode}`): an action the server omits is not shown, `allowed:false` is
shown off with the reason. The client computes no permission (the old status and permission checks are gone). Session use and restore answer
`allowedActions {use, restore}` as objects (typed; the detail is refetched after each change).
Still **mocked/unchanged** (Planned): staff `GET /payments` SERVICE context (`servicePurchase`, `invoice`) and renew.

## Contract 52e7c3f (Phase 3 fully implemented)
Staff `GET /payments` and `GET /payments/:id` SERVICE context (`servicePurchase`, `invoice`) is read as sent, with no mock: the Payments screen shows service, option, trainer,
a link to the purchase and the invoice lines on each SERVICE row; the receipt names what was paid for and the invoice number; the member profile uses the same cell;
the purchase page shows the trainer and the payment method. `null` context (broken links) shows "Service" with no link.
Renewal: the contract's `renew-quote` and `renew` are member routes (`/me/services/:purchaseId/...`) for the purchase owner only, and the staff purchase `allowedActions`
have no `renew`. The CMS has no renew flow, so nothing was switched.

## Contract gaps
1. Nothing tells the CMS before saving that an option has purchases (no `inUse` flag), so the locked fields are only refused with `409 service_option_in_use` after save.
2. Purchase `paymentId` is documented, but `payment.method` and who may record are not tied to `allowedActions.recordPayment`'s reasonCodes (reasonCode values are not enumerated for any service action).
3. Session use/restore returns `allowedActions:{use:boolean,restore:boolean}` while purchase detail uses `{allowed,reasonCode}` objects (different shapes).
