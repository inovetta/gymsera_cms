# NEW-434 (CMS): family membership

Contract: `docs/changes/NEW-434.md` (server branch `feature/new-434-family`, commit 7f85543 or newer).
The server decides every price, proration, capacity, audience check and permission. The CMS shows `lines[]`, `amountDelta` and `total`
as sent, no tax row when `taxLine` is null, and never works out a family price.

| Issue | Fix | Test |
|---|---|---|
| No family plan screens | Full-page create/edit (`/gym/family/plans/new`, `/:id/edit`), list and detail; method-specific rule rows; server validation shown under the field or rule row | `new-434-family-plans.test.tsx` |
| Reception cannot sell a family | `/gym/family/sell`: payer, additional members by verified email (invitation) or contactless with desk consent and a note of 10+ characters; staff quote; apply (direct) or request (approval) from the quote's `allowedActions`; `family_members_not_ready` lists the slots | `new-434-family-sale.test.tsx`, `e2e/new-434-family.spec.ts` |
| No roster | `/gym/family` list, `/gym/family/:id` detail: per-member status, add / remove / replace with the server's `amountDelta`, freeze, print card, renew (quote then apply or request), cancel, refund quote; every button follows `allowedActions {allowed, reasonCode}` | sale test file |
| No family report | `/gym/family/report` (branch, from, to required) | sale test file |
| Raw codes | `lib/family/errors.ts` covers every code of the contract table | plans test file |
| PII | Contact fields only with `members.pii.view` and only when the server sent them; no QR token or PIN is written as text, logged or put in a notification; family deep links map to no CMS page | sale and plans test files |

## Real vs mocked (against the labels of contract commit 37ab843)

"Real" = the route is marked **Implemented**: the CMS calls it and it should answer. "Mocked" = marked **Planned**: the CMS calls the contract's
route, a bare 404 shows a calm "not available yet" state, and the tests mock the API layer.

| Call | 37ab843 label | CMS |
|---|---|---|
| `GET/POST/PATCH /host/family-plans[/:id]` | Implemented | real |
| `GET /host/family-plans?branchId=&forSale=true` (desk picker) | not in the doc (decided with the owner) | mocked |
| `POST /host/families/staff/quote`, `POST /host/families/staff` | Planned | mocked |
| `POST /actions/members.create` with `payload.familyQuoteId` | Planned | mocked |
| `GET /host/families`, `GET /host/families/:id` | Planned | mocked |
| `POST /host/families/:id/members/add-quote`, `add`, `:memberId/remove-preview`, `remove`, `replace-preview`, `replace` | Planned | mocked |
| `GET /host/families/:id/members/:memberId/print-card` | Planned | mocked |
| `POST /host/families/:id/renew-quote`, `renew`, `POST /actions/subscriptions.create` (family payload) | Planned | mocked |
| `POST /host/families/:id/members/:memberId/freeze` | Planned | mocked |
| `POST /host/families/:id/cancel` | Planned | mocked |
| `GET /host/families/:id/refund-quote` | Planned (family refund integration) | mocked |
| `GET /host/reports/families` | Planned | mocked |
| `POST /host/families/:id/members/contactless` | Implemented | not called: contactless people are added through the staff quote and the add flow |
| `/me/families*`, `/me/family-invitations*`, `POST /families/quote`, `POST /families` | Implemented / Planned | member-side, not part of the CMS |

## Decisions applied (owner, after 37ab843)
Staff quote `familyId` reused on re-quote (read from `error.details.familyId` of the 409); `allowedActions` always `{allowed, reasonCode}` with a `renew` key on the family;
roster family and member shapes; desk plan picker `forSale=true`; relationship `SPOUSE|CHILD|PARENT|SIBLING|OTHER`; reasons of at least 10 characters (remove, replace, freeze, cancel);
200 or 202 handled on every action; `collectionMethod` CASH|CARD|BANK_TRANSFER|ONLINE|POS; report rows `{key,label,...}`; staff link `/host/families/:familyId`;
manual concession (`subscriptions.discount.apply`) and joining-fee waiver (`payments.waive_joining_fee` with a reason) on the staff family quote.

QR: `qrcode` 1.5.4 (MIT) draws the print-card code in the browser. The token is held in memory only to draw it: it is not written as text, logged, or sent anywhere.
`npm audit` on the lockfile: 20 vulnerabilities before and after (14 moderate, 4 high, 2 critical), none in `qrcode` or its dependencies; a fresh install of `qrcode` alone reports 0.

## Contract gaps still open
1. **Waiver field names on the family staff quote.** The contract says a waiver "requires `payments.waive_joining_fee` and a reason" but names no body fields. The CMS sends `waiveJoiningFee: true` and `reason`, as the individual staff quote does. Please confirm.
2. **Payer name on the roster list.** The decided family shape has `primaryUserId` but no name, so the list shows plan, people, state and start date. Needed on each list row: `primaryName` (redacted without `members.pii.view`).
3. **Staff quote response `familyId`.** The CMS reads `familyId` from a successful quote as well as from the 409 details. Please confirm the success response carries it.
4. **`GET /host/family-plans?forSale=true`** is not in the contract text; built to the decision.
5. **Sidebar for the desk.** The Family menu item needs `family.view`; a desk user with only `members.create` can open `/gym/family/sell` by link but sees no menu item. Needed: a decision (a Sell family link on the Members page, or a second menu permission).
6. **Report `rows[]` when `groupBy=status`:** `key` is assumed to be the status.
7. **Complete-desk-identity** (`POST .../complete-desk-identity`) is Planned and not built (no screen was requested).
