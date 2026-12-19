# Porokh

## Question import: duplicate pre-check

Every question import MUST run the duplicate pre-check **before** writing, and no
import may skip it. The full procedure (RPC shape, decision rules, report, last
line of defence) lives in
[`porokh-backend/docs/QUESTION_IMPORT_DUPLICATE_PRECHECK.md`](../porokh-backend/docs/QUESTION_IMPORT_DUPLICATE_PRECHECK.md).

Summary:

1. Send **all** questions of one paper in **one** call to
   `check_question_duplicates(p_items)` (≤200 items per call). Never search
   question by question and never loop `ILIKE` queries.
2. Print the report first: `N new, X exact duplicates (linked to existing),
   Y same-stem-different-options (need decision), Z malformed`, with the existing
   ids.
3. Only after the user approves: insert `new`, link the existing id for
   `exact_duplicate` (and stop on an answer conflict), ask the user for
   `same_stem_diff_options`, drop `no_text`.
4. A residual SQLSTATE `23505` from `trg_questions_content_identity_guard` is an
   exact duplicate: link `canonical_question_id` from the error DETAIL.

Never change the `questions` table, its fingerprint column or the existing
triggers as part of an import.

## Release retention

- Every successful push-to-main build publishes a GitHub Release in this repo (tag `v<pkg-version>-r<commit-count>`, created by the "Publish GitHub Release" step in `.github/workflows/build-apk.yml`).
- Only the latest 10 GitHub Releases are kept. On each successful main build, the "Prune old GitHub Releases" step in the same workflow deletes every release beyond the latest 10 by `createdAt`, together with its tag. Drafts, prereleases, and manually created releases count toward the 10 and are pruned the same way; bare tags without a release are not touched.
- Do not manually create releases outside this scheme without noting they will be pruned once older than the latest 10.
- This repo (porokh) is private; porokh-ota stays public and untouched.
- OTA_AUTO_PUBLISH remains unset/off; OTA publishing is manual via `workflow_dispatch`.
