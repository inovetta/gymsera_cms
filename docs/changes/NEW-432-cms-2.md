# NEW-432 (CMS, second pass): final contract, audience, staff quote and concession, lifecycle quotes, revenue report

Built against `docs/changes/NEW-432.md` and `docs/AGENT_HANDOFF.md` on `gymsera_be` `feat/new-432-pricing-options` @ `6da06b5`.
Nothing here was run against a real server: every vitest and Playwright test answers `/api/v1` with the contract's shapes.
The CMS prices nothing. Every amount, line, total, date and label on these screens is what the server sent.

## Issue → fix

| Issue | Root cause | Fix |
|---|---|---|
| `types.ts` guessed the option read shape | PR #85 was written before the shape was final: it assumed `label`, `currency`, `effectiveFrom/To`, discount rules | `src/lib/pricing/types.ts` rewritten to the final read shape (`durationLabel`, `audience`, `discountType/Value`, `maxDiscountAmount`, `effectiveMonthly`, `savings`, `allowedActions`). Option rows are titled by the server's `durationLabel`; nothing reads `label`/`currency` any more. |
| Option form edited removed fields | Same | Form sends `label` (required on create, optional on edit), duration, type, price, `discountType`, `discountValue`, `maxDiscountAmount`, `reason` when the price of a used option changes. No discount-rule editor. |
| No audience anywhere | New in the contract | See below. |
| Staff could not choose an option, or give a concession | Contract routes were missing in the first pass | `POST /host/subscriptions/quote`, `…/:id/renew-quote`, `…/change-plan-quote`, `…/upgrade-quote`. |
| No option/duration/audience reports | Same | `GET /reports/membership-revenue`; `audience` and `membershipType` filters on the Subscriptions list. |

## What changed

| Area | Files | Behaviour |
|---|---|---|
| API | `lib/api/pricing.ts`, `lib/api/plans.ts`, `lib/api/organizations.ts`, `lib/api/payments.ts`, `lib/api/subscriptions.ts` | `staffQuoteApi.{firstPayment,renew,changePlan,upgrade}`, `revenueApi.membershipRevenue`; `audience` on plan create/update; `getHostPlans(branchId?, audience?)`; filter params on subscriptions and payments; `pricingOptionId`, `membershipType`, `quoteId` on enrol. |
| Audience | `lib/pricing/audience.ts`, `plan-form-page.tsx`, `gym/plans/page.tsx`, `lib/plans/plan-form.ts` | Selector (Everyone, Women only, Men only) in its own "Who can buy" section; badge on cards (none for Everyone); list filter. Restricted staff (NEW-427 scope from the member list's `genderScope`) are offered only their own audience to write, and only their audience + Everyone to filter by. The selector stays disabled until the scope is known. The create/update body carries `audience` only when it is not the default (create) or when it changed (edit), so an older server sees today's body. |
| Audience warning | same | Editing the audience of a plan with `activeSubscriptionCount > 0` (or unknown) shows "Existing members are not affected; it only changes who can buy from now on." After the save, the toast repeats it with the count from the PATCH reply. |
| Not found | `lib/pricing/errors.ts` | A 404 on the plan list or an out-of-scope plan is a normal "Not found" state, not an error screen. |
| Error text | `lib/pricing/errors.ts` | Plain sentences for `plan_audience_mismatch`, `profile_gender_required`, `plan_audience_incompatible_with_gym_gender`, `stale_quote`, `quote_amount_mismatch`, `quote_already_used`, `discount_not_eligible`, `manual_concession_reason_required`, `duplicate_active_pricing_option`, `pricing_option_inactive`, `plan_not_found`, `pricing_option_not_found`; anything else falls back to the shared reader. |
| Add Member | `gym/members/page.tsx`, `staff-quote-panel.tsx`, `concession-dialog.tsx` | When the chosen plan has more than one ACTIVE INDIVIDUAL option, staff pick a duration and the server quotes it (`POST /host/subscriptions/quote`, existing member by `memberId`, new member by `newMember{fullName, gymGender?}` once the name settles). The server's lines and total replace the old breakdown; enrol sends `pricingOptionId`, `membershipType`, `quoteId`. A stale, used or mismatched quote re-quotes and tells staff to check the new amount. |
| Concession | `concession-dialog.tsx` | Shown only to holders of `subscriptions.discount.apply` at the branch. Type (percent or fixed amount), value, reason (required, checked before sending). It is only a candidate in the quote request; the server picks the highest eligible discount and checks the role. Uses `ScrollDialog`. |
| Lifecycle quotes | `lifecycle-quote-dialog.tsx`, `gym/subscriptions/page.tsx`, `lib/subscriptions/allowed-actions.ts` | Read-only "Renewal price", "Change-plan price", "Upgrade price" buttons, shown only when the subscription's `allowedActions.renew/changePlan/upgrade` allow them. |
| Reports | `membership-revenue.tsx`, `gym/reports/page.tsx` | "Membership revenue" section: group by option, duration or audience; filters option, duration unit and length, type, audience, branch, dates. Legacy rows show as "Before pricing options". |
| Subscriptions list | `gym/subscriptions/page.tsx` | Audience and type filters, sent only when chosen. |

## Tests

New: `tests/components/new-432-cms-2.test.tsx` (20). Updated: `new-432-plans-pricing` (fixtures use the final read shape), `e2e/new-432-plans.spec.ts` (+2: audience badge and filter; audience warning, form still fits 1280×720). `new-400`, `p9b`, `new-405` pass unchanged.

## Findings for Agent A / the owner

1. **Enrol allow-list.** `POST /organizations/me/members/enroll` (`gyms.routes.js:326` on `be-432`) does not list `pricingOptionId`, `membershipType`, `quoteId`. It works only while stage-2 strict routes merely log unknown fields. Please add them.
2. **Route text vs code.** The contract text puts plan create/update under `/membership-plans/host…`; the code (and this CMS, unchanged) uses `POST /membership-plans` and `PATCH /membership-plans/:id`. I followed the code.
3. **No joining-fee waiver on the quote path.** `POST /host/subscriptions/quote` has no `waiveJoiningFee`. Because every active plan is backfilled with a Default option, forcing the quote path everywhere would remove the NEW-407 waiver. The CMS therefore shows the option picker and quote only when a plan has more than one ACTIVE INDIVIDUAL option; a one-option plan keeps the old breakdown and its waiver. Decision needed if the waiver must also work on quoted purchases.
4. **No staff apply routes for renew, change plan, upgrade.** The contract has only the three quote routes, so these dialogs are read-only.
5. **Option read shape has no `label`, `currency`, `effectiveFrom/To`.** A name typed when editing an option is sent, but cannot be shown back; a blank name leaves it unchanged.
6. **Restricted-staff scope detection** uses `genderScope` on `GET /organizations/me/members`, which needs `members.view`. Staff without it are treated as unrestricted (the server still refuses and returns 404).
7. **Mixed-family quote** is listed as not implemented in the contract: Phase 4, not built.

## Not verified

- No real-server run. The concession and quote dialogs are covered by vitest; only the option dialog, plan form and plan list are checked in a 720px-high browser window.

## Round 3: Agent A's fixes (`gymsera_be` `feat/new-432-pricing-options` @ `2c86592`, contract §11)

| Change | Where | Behaviour |
|---|---|---|
| Apply routes | `lib/api/pricing.ts` (`staffQuoteApi.apply`), `lifecycle-quote-dialog.tsx` | Renew, Change plan and Upgrade are now actionable: get the price, check it, apply. Apply sends `{planId?, pricingOptionId, membershipType, quoteId, reason?}` (the three quote fields come from the quote reply), to `POST /host/subscriptions/:id/renew | change-plan | upgrade`. The result is a pending payment for exactly the quoted total, so the dialog says the change happens when it is collected/verified. `409 stale_quote` re-quotes and says to check the new amount. A quote without an option or quote id cannot be applied. Buttons still follow `allowedActions.renew/changePlan/upgrade`. |
| Quote path for every plan | `gym/members/page.tsx`, `staff-quote-panel.tsx` | Any plan with an ACTIVE individual option is sold through the quote, even with one option (the picker shows it; the option named "Default" is preselected, else the first). Only a plan or server with no options keeps the old breakdown. |
| Waiver on quoted purchases | `waiver-dialog.tsx`, `staff-quote-panel.tsx` | Shown to holders of `payments.waive_joining_fee`. Reason required (at least 10 characters: the enrol validator's minimum). The quote is re-requested with `waiveJoiningFee: true` and `reason`; enrol then sends `waiveJoiningFee: true` and the same `reason` with the quote id. |
| Collection | `charge-breakdown.tsx`, `collection-choices.tsx`, `lib/payments/charge.ts` (`quotedFrom`), subscription detail, member page, verify dialog | When `quotedTotal`/`quotedLines` are present (detail, payment row, collection preview) the quoted lines and total are shown, no new amount is asked for, no waiver switch is offered (the quote already carries it), and Record Cash Payment uses `quotedTotal`. |
| Option name | `option-form-dialog.tsx`, `pricing/page.tsx`, `lib/pricing/options.ts` (`optionName`) | Edit shows `displayName`; rows show it with the duration beneath. An emptied (or 0) discount on an option that had one sends `discountType: null, discountValue: null`. |
| Gender scope | `lib/pricing/audience.ts` (`scopeFromPlanList`), plan list, plan form, revenue report | Audience selector and filters read `meta.genderScope` (WOMEN, MEN, null) of `GET /membership-plans/host`; the member-list lookup is gone. |

Plan create and edit were already on `POST /membership-plans` and `PATCH /membership-plans/:id`. Findings 1, 2, 3, 4 and 5 above are closed; finding 6 now applies to nothing; finding 7 (mixed-family quote) is unchanged and not built.

Not covered: the real server was not run. The quoted-lines display on the verify dialog and the Record Cash Payment amount are covered only by the shared component test and by type checking, not by a screen-level test.

## Round 4: direct or approval tier (`gymsera_be` @ `64340a1`)

The three host apply routes now need the `.direct` twin of their permission. The lifecycle dialogs therefore ask the server which tier the person has before offering an action.

| Rule | Where |
|---|---|
| `GET /actions/available?branchId=<the subscription's branch>` gives a tier per action key. Renew reads `subscriptions.create`; Change plan and Upgrade read `subscriptions.plan.change` (the app's mapping). | `lib/pricing/approval-tier.ts` |
| `DIRECT` → `POST /host/subscriptions/:id/renew | change-plan | upgrade`. | `lifecycle-quote-dialog.tsx` |
| `REQUEST` → `POST /staff/branches/:branchId/action-requests` with `actionType` `renew`, `change_plan` or `upgrade` and a payload of `{branchId, subscriptionId, memberUserId, planId (renew) or newPlanId, pricingOptionId, membershipType, quoteId, reason?}`. The user is told it was sent for approval and nothing is applied. | same |
| The lookup is loading, failed, has no such key or an unknown tier → approval, never direct. While it loads, the button is off. `OFF` → the price is shown and nothing can be applied. | `routeFor` |
| A direct apply that comes back 403 (nothing was applied) is sent for approval instead. | same |

**Add Member** needed no change: `POST /organizations/me/members/enroll` already decides the tier on the server (DIRECT enrols at once; REQUEST files an approval request, answered as PENDING with an `approvalRequestId`, which the CMS already reads), and it carries the quote fields and the waiver in that request.

**Open question for Agent A.** The tier keys above (`subscriptions.create`, `subscriptions.plan.change`) are what Agent B uses, but the renew apply route checks `subscriptions.extend.direct`. Someone with `subscriptions.create.direct` but not `subscriptions.extend.direct` gets a 403 on the direct route; the CMS then falls back to an approval request. If the two should agree, one of them needs to change.
