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

## Contract gaps
1. `GET /host/services/purchases` and `/:purchaseId` are not on the server branch yet; the CMS mocks them and shows an empty state on 404.
2. The purchase shape lacks `quoteId` and `paymentId`, which Record payment needs; the button is disabled with a note when `quoteId` is absent.
3. No approval request type or action keys for services; a REQUEST tier shows a note only.
4. Staff `GET /payments` SERVICE context (`servicePurchase`, `invoice`) is documented for member routes only; read if present.
5. `durationType` values are not enumerated (DAY/WEEK/MONTH/YEAR assumed).
6. Error codes for editing an option already in use are unspecified.
7. Staff list has no `memberName`, `serviceName`, `optionName`.
8. Staff purchase `allowedActions` are not defined.
