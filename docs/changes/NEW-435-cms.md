# NEW-435 (CMS): referral partners, Phase 5

Built against `docs/changes/NEW-435.md` on `gymsera_be` `origin/feature/new-435-referral`, plus `NEW-432.md`.
Nothing here was run against a real server: every vitest and Playwright test answers `/api/v1` with the contract's shapes.
The CMS never works out a discount, a limit or an eligibility. Every count, line, total and status on these screens is what the server sent.

## What changed

| Area | Files | Behaviour |
|---|---|---|
| Menu and access | `components/layout/sidebar.tsx`, `hooks/use-referral-access.ts` | "Referrals" appears with `referrals.view` at any branch. `manage` shows the change buttons. Without `view` a page shows "no access" and makes no referral call. Branch pickers list only branches where the person holds the key (restricted staff see only their own). |
| Programme | `gym/referrals/programme/page.tsx` | Whole business or one branch. Enabled, discount type, value, optional maximum, total and yearly limit (blank = none), invitation days, eligible options (individual options only; none ticked = all). `PUT /host/referrals/programme`. Shows the server's `effectiveSource`; a branch showing the business-wide programme says saving creates its own. `referral_limit_below_usage` in plain words. View-only staff see the state and no form. |
| Partners | `gym/referrals/page.tsx`, `partners/[id]/page.tsx`, `partner-form-dialog.tsx` | List with branch and status filters and cursor "Load more". Add by an existing member (`memberId`) or a user found by email (`userId`): exactly one. Detail with counts labelled "Invitations used", invitation statuses, edit (override, limits, valid until, notes), Suspend and End with a reason of 10 to 500 characters, then `cancelledPendingCount` and `releasedReservedCount` as the server returned them. |
| Invitations | `invite-form.tsx` | Email only: one input, `{contact:{email}}`. No phone, OTP or SMS. The address is cleared as soon as it is sent and never shown back. Cancel is offered on PENDING rows only. |
| Report | `gym/referrals/report/page.tsx` | `GET /host/referrals/report` with branch, partner, from, to and status filters; rows and totals as sent. A backwards date range is not requested. |
| Desk attach | `desk-referral.tsx`, `staff-quote-panel.tsx` | With `referrals.attach` at the branch, Add Member's quote panel shows a Referral partner picker (active partners of the branch) and a required Reason (10+ characters). `referralPartnerId` and `referralReason` go together to `POST /host/subscriptions/quote`, or neither does. A partner without a valid reason holds the quote back instead of pricing without the referral. The returned `DISCOUNT` line is shown as sent. Enrol sends the quote id only (the server binds the referral to the quote). |
| Errors | `lib/referrals/errors.ts` | Plain words for every §5 code; 404 is "not found"; 403 says which permission to ask for. The invitation-unavailable copy says nothing about accounts. |
| Notifications | `lib/notifications/links.ts` | `/host/referrals/partners/:id` opens the partner page. |
| Test | `tests/components/new-435-desk-attach.test.tsx` | The Phase 2 follow-up: an Add Member that goes for approval (REQUEST tier, 202 `PENDING`) carries `pricingOptionId`, `membershipType`, `quoteId` (and the waiver reason), sends no price, and asks whether the cash was collected. |

## Contract gaps (not guessed)

1. **No approval path for `referrals.manage`.** The contract gives no action-request `actionType` or action key for referral changes. The CMS therefore applies programme, partner and invitation changes directly for holders of `referrals.manage`, and shows a plain message if the server refuses (403). REQUEST-tier referral changes are not built.
2. **Partner reads have no name.** `GET /host/referrals/partners` and the detail return `memberId` / `userId` but no display name (only the report has `partnerName`). The CMS shows `displayName` when the server sends one and otherwise "Partner `<first 8 of id>`". The server's current implementation does not send one.
3. **The desk picker needs `referrals.view`.** The partner list route needs `referrals.view`, but desk attach needs only `referrals.attach`. Staff with attach but not view get an empty picker and a message, and can still add the member without a referral. The contract should either add a name-bearing list for `referrals.attach` or require both.
4. **`memberId` versus `userId`.** The contract says exactly one of them; the server treats `memberId` as a user who already holds a membership. The CMS sends the picked member's user id as `memberId`, and a user found by email as `userId`.
5. **`totals` of the report is unspecified** (`{...}`). The CMS shows totals for the count and money keys named on the rows when present.
6. **Partner branch.** A partner read carries no `branchId`, so the invitation form cannot send one; it omits it and the server decides.
7. **Renewal, change plan and upgrade** never carry a referral (contract §4), so those quote dialogs have no referral fields.
8. A plan with no active individual option uses the older charge preview, which has no quote, so a desk referral cannot be attached to it.
