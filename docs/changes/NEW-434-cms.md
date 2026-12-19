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
| `GET /host/families`, `GET /host/families/:id` | Implemented at 99a5c13 | **real** (no "not available" fallback) |
| `POST /host/families/:id/members/add-quote`, `add`, `:memberId/remove-preview`, `remove`, `replace-preview`, `replace` | Planned | mocked |
| `GET /host/families/:id/members/:memberId/print-card` | Implemented at 99a5c13 | **real** |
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

Print card: name, plan, branch, valid-until and the desk code when the server sends one. No QR is drawn or printed (check-in codes are 60-second single-use); no token text is shown. Members page has a "Sell family plan" button for `members.create`; the sidebar item stays on `family.view`.

## Contract answers received (owner, after 39e0abf)
- Waiver: the contract at 99a5c13 names the family staff quote fields `waiveJoiningFee: true` + `waiverReason` (10-500 characters). The CMS now sends `waiverReason` (it sent `reason` before).
- Roster list rows carry `primaryName` (shown as the Payer column; "—" when absent or redacted).
- Quote success responses carry `familyId`: confirmed.
- Report rows grouped by status use `key` = status: confirmed.
- `complete-desk-identity`: not needed now.

## Still open
1. **`GET /host/family-plans?forSale=true`** is not in the contract text; built to the decision.

## Contract 99a5c13
Also marked Implemented there, and the CMS calls them as written (they were never reached through a fallback): `POST /host/families/staff/quote`,
`POST /host/families/staff`, `POST /actions/members.create` with `familyQuoteId`, `GET /host/family-plans?forSale=true`. The roster list and detail now carry
`primaryName`; the detail also carries a top-level `allowedActions`. Still Planned and unchanged: add/remove/replace, renew, freeze, cancel, refund quote, report, complete-desk-identity.

## Contract c51fa82 (add member, desk member, remove)

Now real (Implemented): `POST /host/families/:id/members/contactless`, `members/add-quote`, `members/add`, `POST /actions/members.create` with `payload.familyMemberAddQuoteId`, and `remove-preview` / `remove`.
Still mocked (Planned): replace-preview/replace, renew, freeze, cancel, refund-quote, the family report, complete-desk-identity.

What changed in the CMS:
- **No user ids.** An existing person is identified by verified `email` plus `slotNumber`; the old member picker is gone from the add and replace dialogs. Replace follows the same shape (it is mocked).
- **Add a member** picks the place (prefilled from the roster: `ACCEPTED` for an existing account, `DESK_CONSENTED` for a desk person), quotes, then applies directly (`/members/add`, 200) or, when the quote's `allowedActions.apply` is false and `request` is true, sends `/actions/members.create` (202 = sent for approval). A `409 family_members_not_ready` shows "not accepted yet".
- **Prepare a desk member** (new dialog, shown with `members.create` at the branch and the server's `invite` action): `POST .../members/contactless` with desk consent (`confirmed:true`, note of 10+ characters) and no phone or email; it holds the slot as `DESK_CONSENTED`.
- **Remove** shows the preview with the server's "no automatic refund" policy; the apply sends reason and idempotency key.

Contract gaps, for the owner:
1. **Staff-side invitations do not exist.** The doc lists only payer routes (`POST /me/families/:id/invitations`) for inviting an account into an active family's slot. There is no `/host/` route, so the CMS cannot send that invitation: for an existing account, the payer sends it in the app and staff then add them here. If staff should send it, the server needs a host invitation route.
2. `POST /actions/members.create` for `familyMemberAddQuoteId` returns 202 `{status:"PENDING",requestId}` flat, or 200 `{status:"EXECUTED",requestId:null,result}`; the CMS reads only the HTTP status.
3. `POST .../members/contactless` takes no idempotency key.

## Contract 9803004 (slot-occupied, request-tier 202)
- `409 family_slot_occupied` (a repeat of a contactless request): the message is "This slot already has a member. Refresh the family." and the roster is reloaded.
- Request-tier 202 `{status:"PENDING",requestId}` (family add and desk member, via `POST /actions/members.create`): the CMS reads `requestId` (flat or enveloped) and shows "Submitted for approval" with the request id. A direct call answers 200 `{status:"EXECUTED",requestId:null,result}`.
- The desk-member dialog picks direct or request from the `members.create` tier; the request payload is `{familyDraftId (the family id), slotNumber, relationship, fullName, dateOfBirth?, gender?, noContact:true, deskConsent}`.
- Staff-side invitations: no route, by decision. Payers invite in the app; staff add accepted or desk-consented members.

## Contract ec1c03c: everything is real (nothing is mocked any more)

Every family route is **Implemented** and the CMS calls it directly. The 404-means-"not available yet" fallback (`unavailableOn404`, the `NotAvailableYet` screens) is gone: a 404 is a real answer for that id.

| Area | Route | In the CMS |
|---|---|---|
| Replace | `POST .../members/:memberId/replace-preview`, `.../replace`; request tier `POST /actions/members.create` `{familyMemberReplaceQuoteId, reason}` | Existing account by verified `email`; a desk person by their printed **member code** (`contactlessMember:{memberCode}`). Quote's `allowedActions.apply/request` picks direct (200, payment/invoice, bank instructions) or request (202 with request id). Reason 10-500, key from `newIdempotencyKey`. |
| Renew | `POST .../renew-quote`, `.../renew`; request tier `POST /actions/subscriptions.create` `{subscriptionId:primarySubscriptionId, familySubscriptionId:familyId, quoteId}` | Tier from `subscriptions.create`. After a direct renew the page shows `bankInstructions` and says members are only extended once the payment is verified. |
| Freeze | `POST .../members/:memberId/freeze`; request tier `POST /actions/subscriptions.pause` with `{subscriptionId, familySubscriptionId, familyMemberId, freezeFrom, freezeTo, reason}` | Tier from `subscriptions.pause`. |
| Cancel | `POST /host/families/:id/cancel` | One route for both tiers: 200 `{status:"EXECUTED"}` or 202 `{status:"PENDING",requestId}`. The dialog says collected payments are kept and no refund is made. |
| Refund | `GET .../refund-quote`, then `POST /payments/:paymentId/refund` | Quote dialog, then "Go to Payments" (the existing refund screen). A full primary refund cancels the family (server). |
| Remove | `POST .../remove-preview`, `.../remove` | Preview first, as before. |
| Complete desk identity | `POST .../members/:memberId/complete-desk-identity` | "Finish desk details" on a `NEEDS_DESK_COMPLETION` place (needs `family.manage` + `members.create`): member code (`M-` + 6-9 digits), in-person consent tick, optional reference, fingerprint-intent tick. The result says nothing was enrolled and biometric consent is separate. |
| Report | `GET /host/reports/families` | Direct; `family.reports.view`. |
| Notifications | `/host/families/:id` | Opens `/gym/family/:id` (already mapped). |

Every button still follows the server's `allowedActions {allowed, reasonCode}`; "Finish desk details" has no action key in the contract, so it follows the place state and the permissions.

For the owner to confirm:
1. **`textVersion`** for complete-desk-identity: the contract requires it but does not say what it is. The CMS sends the constant `family-desk-consent-v1` and shows no consent text of its own beyond the tick sentence. Give me the real version string if there is one.
2. **Replace, desk person:** the doc says the person is identified "by its printable `memberCode`" but does not name the field. The CMS sends `replacement.contactlessMember.memberCode`.
3. Freeze request tier path `POST /actions/subscriptions.pause` is taken from the permissions table; the body is `{branchId, payload, idempotencyKey}` like the other action routes.
