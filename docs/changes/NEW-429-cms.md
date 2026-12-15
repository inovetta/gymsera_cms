# NEW-429 — CMS: freeze requests, direct freeze, end freeze early

Contract: `gymsera_be` `docs/changes/NEW-429.md` (branch `feat/new-429-traveller-lifecycle`). CMS only; no member-facing screen here.

| Change | Where |
|---|---|
| Tab "Freeze requests" in Subscriptions. Shown once `GET /subscriptions/staff/freeze-requests` answers the person (403 or an older server's 404: no tab). Pending count on the tab. Filters: branch, status (default PENDING). | `subscriptions/page.tsx`, `features/subscriptions/freeze-requests-panel.tsx` |
| Approve (optional days, limited to the allowance left), Reject (reason required; server code `freeze_review_reason_required` worded). 409 `freeze_request_decided` and 404 `not_found` ("no longer available") reload the queue. | same panel |
| Direct freeze dialog sends `{startDate, days, reason?}`; reason optional; allowance shown; server's coded errors shown as sent. Button hidden when `allowedActions.freezeReview` is false; an older server keeps it. | `features/subscriptions/staff-freeze-dialog.tsx` |
| End freeze early: `POST /subscriptions/staff/:id/freezes/:freezeId/end-early`, from an APPROVED queue row and from the detail history. 409 `freeze_not_active` shown. | panel, detail |
| Freeze history in the detail: shown only if the staff detail carries `freezes` (the contract lists none). | `lib/subscriptions/freeze.ts` |

Tests: `tests/lib/new-429-freeze.test.ts`, `tests/api/new-429-freeze-api.test.ts`, `e2e/new-429-freeze.spec.ts` (13 cases, includes a 720px-high window).

Not verified: nothing was run against a real server.
