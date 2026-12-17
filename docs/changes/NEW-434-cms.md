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

## Real vs mocked
The contract does not mark routes Implemented or Planned yet, so no route has been run against a server. Every call is the contract's route.
Staff reads (`GET /host/family-plans`, `/host/families`, `/host/families/:id`, `/host/reports/families`) go through `unavailableOn404`: a bare 404 is a calm
"not available yet" screen, a coded 404 (`family_*`) is a real answer. Writes are called as the contract says. Tests mock `familyApi`.

## Contract gaps (the exact field needed)
1. **Staff quote after an invitation.** Neither the staff quote body nor the 409 `family_members_not_ready` body carries a family/draft id. Needed: `familyId` in the 409 body and an optional `familyId` accepted by `POST /host/families/staff/quote`. Today the CMS re-sends the same body; what the server does with an already `INVITED` slot (a second invitation or `family_slot_occupied`) is unspecified.
2. **`allowedActions.apply` / `.request` on the staff quote**: boolean or `{allowed, reasonCode}`? The CMS reads both.
3. **Roster shapes.** List row needed: `id, status, branchId, planName, primaryName, memberCount, validUntil`. Detail `family` needed: `primarySubscriptionId` (renewal request payload), `familyPlanId`, `pricingOptionId`, `paymentId`, `branchId`. Member row needed: `familyMemberId, slotNumber, displayName, relationship, state, status, branchId` and `email`/`phone` only with `members.pii.view`.
4. **No `renew` key in family `allowedActions`** (the list is invite, add, remove, replace, freeze, activate, qr, regenerateQr, printCard, cancel, refund). The CMS uses `activate` for the Renew button. Needed: `allowedActions.renew`.
5. **QR rendering.** The CMS has no QR library, so the print card shows the card without the code. Needed: owner approval to add a QR dependency, or the server returning a ready image/SVG (`qrSvg` or `qrImageUrl`) on `GET .../print-card`.
6. **`relationship` values** are not listed; the CMS takes free text (max 40) with suggestions.
7. **Report `rows[]` shape** is not given; the CMS shows whatever scalar keys the rows carry. Needed: row key (`groupKey`, `planName` or `status`) and the counts per row.
8. **Reason rules** for remove, replace, freeze and cancel (minimum length) are not stated; the CMS requires a non-empty reason of at most 500 characters.
9. **Response shapes of freeze, cancel, remove, replace** (200 vs 202 `PENDING`): the CMS treats a 202 as "sent for approval" and anything else as done.
10. **Staff deep links** for family notifications are not given (only `/traveler/...`), so the CMS opens no page from them. Needed: a staff link such as `/host/families/{familyId}`.
11. **`GET /host/family-plans` needs `family.view`**, but reception sells with `members.create`. A desk user without `family.view` cannot pick a plan. Needed: a decision, or plan listing allowed with `members.create`.
12. **`collectionMethod` values** for `POST /host/families/staff` are not listed; the CMS offers CASH, CARD, BANK_TRANSFER, POS and sends them only when "payment collected" is ticked.
13. **Not built (not asked):** manual concession and joining-fee waiver on the staff family quote; per-member QR regenerate; member-side routes (`/me/families*`).
