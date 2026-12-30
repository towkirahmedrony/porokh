# Offline = online, one exam flow

Branch `feat/offline-download`, commits `4c7906d` + `da3fd7e` (2026-12-30).

## What changed

| Area | Change |
| --- | --- |
| `features/offline-content/components/UnitDownloadControl.tsx` | The download card is download state only (progress, status, update, delete). The separate offline paper list and its `/offline/exam/:id` navigation are gone. |
| `shared/i18n/messages.ts` | `offline.paperCount` / `offline.questionCount` used `{{count}}`; `t()` interpolates `{count}`. The literal `{10}` / `{885}` braces are fixed. |
| `features/offline-content/offlineExamSource.ts` (new) | The data layer: downloaded paper → `Question[]` (body, options, comprehension, subject), paper metadata, local attempt (`AdmissionAttempt` shape), locally graded result payload. |
| `features/offline-content/offlineAttempt.ts` | `resumeOrStartOfflineAttempt` — one open attempt per paper, device UUID. |
| `features/admission/hooks/useAdmissionExamSession.ts` | Falls back to the downloaded store when the attempt request is unreachable (no response or 5xx). A 4xx answer (quota, premium, window, already taken) is never replaced. Submit offline = `submitOfflineAttemptLocally` + local result; online unchanged. |
| `features/admission/hooks/useAdmissionCatalog.ts` | `useAdmissionExamPaper` falls back to the downloaded paper's own title/duration/negative marks. |
| `features/admission/pages/AdmissionExamPage.tsx` | Mounts `useOfflineSync`; answers go to the right store through `session.saveAnswer`. |
| `features/exam/pages/Analysis.tsx` | A result id that the server cannot answer is rebuilt from the locally graded attempt. |
| `features/offline-content/pages/OfflineExamPage.tsx` | Deleted, with its route. |
| `features/admission/components/AdmissionExamCard.tsx`, `pages/AdmissionExamListPage.tsx` | The offline-only "prepare offline" button is gone (it fed a second offline store the exam no longer reads). |

## Attempt → server

Offline submission stores the attempt as `submitted`; `useOfflineSync` pushes it to
`POST /exams/user/offline-attempts`, which is idempotent on the device `attempt_id`
and grades from its own copy. That endpoint awards no XP and never touches the
leaderboard.

## Not covered / to decide

- Leaderboard and XP for offline attempts: by design the offline endpoint gives none.
- Retake of a past paper offline goes through the practice engine (`Arena`), which
  needs a server-issued attempt — not covered.
- Offline lists depend on the persisted react-query cache (unit hub, past-paper
  catalogue) having been loaded once while online.
- `features/exam/offline` (the "prepared exam" store) is still used by `Arena` and
  the app-update activation gate, but no longer by the admission exam session.
