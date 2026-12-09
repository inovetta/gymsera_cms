# NEW-426 CMS retest

Retest date: 2026-12-09 (Asia/Karachi)

The CMS branch was tested at the pending NEW-426 implementation. The final server smoke was run against server commit `0cec4c2` (CI #564 green).

| Case | Result | Evidence |
|---|---|---|
| NEW-426 unit coverage | PASS | Focused Vitest: 17/17 in `tests/lib/new-426-gym-gender.test.ts`, including `422 validation_error` with `error.details[].code = invalid_gender`. |
| Full unit suite | 1033/1034 PASS | One unrelated pre-existing failure in `tests/components/admin-verify-payment.test.tsx`: the test timed out while the component remained in its loading state; no NEW-426 test failed. |
| TypeScript | PASS | `npx tsc --noEmit`. |
| Lint | PASS with existing warnings | `npm run lint`; only the existing `no-img-element` and `react-hooks/exhaustive-deps` warnings. |
| Production build | PASS | `NEXT_PUBLIC_API_URL=http://127.0.0.1:4326 npm run build`; compiled, typechecked, generated pages and traces. |
| NEW-426 Playwright | PASS | 28/28 in `e2e/new-426-member-gender.spec.ts`, including owner/manager/front-desk/custom-role visibility, edits, counts, filters, request review, validation/permission errors and old-server compatibility. |
| Full Playwright suite | PASS | 94/94. |
| Final-server smoke: owner positive control | PASS | Against `0cec4c2`, owner list returned 200 with `gymGender`. |
| Final-server smoke: activate with `{}` as no-gender caller | PASS | Returned 200 and did not echo `gymGender`. |
| Final-server smoke: manual member create with `gymGender` as no-gender caller | PASS | Returned 403 `permission_denied`; no member was created. |
| Final-server smoke: `members.create` approval with `gymGender` by approver without `members.gender.manage` | PASS | Returned 403 `permission_denied`; no member was created. |

No server bug was found in this retest. No production database, deployment, merge, push to main, or force push was used.
