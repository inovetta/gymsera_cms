# NEW-432 (CMS): pricing options, full-page plan form, Manage Pricing, invoice lines

Built against `docs/changes/NEW-432.md` on `gymsera_be` `feature/new-432-434-contracts` (`fc83676`). The
server had no Phase 2 code when this was written (no `pricing-options` route in `src/`), so nothing here
was run against a real server. Every screen works when the server sends none of the new fields.

## What changed

| Area | Files | Behaviour |
|---|---|---|
| Plan card | `gym/plans/page.tsx`, `lib/pricing/options.ts` | Price is the server's `startingPrice` with "From" when more than one option is ACTIVE; `savings` shown only above zero; up to four non-archived options listed. No `pricingOptions` = the plan's own price, as before. |
| Plan form | `components/features/plans/plan-form-page.tsx`, `gym/plans/new`, `gym/plans/[id]/edit`, `lib/plans/plan-form.ts` | Full page in sections (Basics, Default price, Fees, Rules, Visibility); the Save bar is sticky. Fields and request bodies are unchanged (NEW-400). The dialog is gone. |
| Manage Pricing | `gym/plans/[id]/pricing/page.tsx`, `components/features/pricing/*`, `lib/api/pricing.ts` | Add, edit, deactivate, duplicate, archive and preview per option. Offered only when `allowedActions.pricingOptions.<action>.allowed` (the option's own entry wins). Presets daily, weekly, monthly, quarterly (3 months), half-yearly (6), annual (12 months) plus custom. A price change on a non-draft option asks for a reason. Discount rules are not edited here (see open points). |
| Price preview | `components/features/pricing/preview-dialog.tsx` | `GET /membership-plans/host/:planId/pricing-preview`, lines shown as sent. |
| Lines | `components/features/pricing/price-lines.tsx` | Shared by the preview, `ChargeBreakdown` and the invoice dialog. A discount is the server's negative `amount`; a tax row only when the server sent a tax line; the total is always the server's. The CMS adds nothing up. |
| ChargeBreakdown | `components/features/payments/charge-breakdown.tsx`, `lib/payments/charge.ts` | Shows `lines[]` if `POST /subscriptions/preview` sends them; otherwise the three fixed rows as before. |
| Invoices | `gym/invoices/page.tsx`, `gym/subscriptions/page.tsx` | `lines[]` shown in the invoice dialog and in the subscription detail when present; otherwise subtotal and total as before. |
| Dialog pattern | `components/ui/scroll-dialog.tsx` | Fixed header and footer, scrolling body, `max-h-[calc(100dvh-2rem)]`, sizes sm to xl. Used by every new dialog and by the invoice dialog. The subscription detail dialog got `max-h` plus scrolling. |

## Tests

New: `tests/components/new-432-plans-pricing.test.tsx` (17), `tests/components/new-432-lines-and-dialog.test.tsx` (14), `e2e/new-432-plans.spec.ts` (5, including 1280x720 and 375x667).
Edited because create and edit moved from a dialog to a page: `new-400-plan-form-fields` (same expectations, new mount), `p9b-plans-visibility` (the two form tests), `new-405-inactive-plan-actions` (router mock only).

## Not built, and why (needs Agent A or the owner)

1. **Manual concession dialog (`subscriptions.discount.apply`).** The contract says "manual concession fields" on `GET /subscriptions/quote` without naming them, and says nothing about the staff routes the CMS uses (`POST /subscriptions/preview`, collection-preview, enrol member). Without the wire names the dialog would send guesses.
2. **Reports with option and duration filters.** The contract gives `{branchId?, from?, to?, groupBy: "option"|"duration"}` but not which route, nor the response shape.
3. **Option choice when staff enrol a member or collect a payment.** The contract adds `pricingOptionId` and `membershipType` to the traveller routes only. The staff Add member dialog still sells the plan's own price.
4. **Discount rules on an option.** `eligibility` is `{...}` in the contract, so the form does not edit rules. It sends no `discountRules` on PATCH, so existing rules are left alone.
5. **Plan-level Duplicate and Archive.** The contract defines these for options only.
6. **Option read shape.** Field names in `lib/pricing/types.ts` are the create body's plus `id`, `status`, `durationLabel`, `effectiveMonthly`, `allowedActions`. If the server names them differently, `types.ts` is the one place to change.
