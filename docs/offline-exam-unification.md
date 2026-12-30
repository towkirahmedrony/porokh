# Offline = online, one exam flow

Branch `feat/offline-download`.

## Requests on the exam path, and where each one is answered offline

| Step | Request | Offline source |
| --- | --- | --- |
| Intro lists | `get_admission_unit_hub`, `get_past_paper_catalog`, `get_my_attempted_papers`, `get_my_paper_attempts` | persisted react-query cache (read once online) |
| Exam header | `exam_papers` select (`useAdmissionExamPaper`) | downloaded paper's own title / duration / negative marks — read **first** when offline |
| Start attempt | `POST /exams/user/attempts/start` | device attempt (`resumeOrStartOfflineAttempt`, device UUID). Not sent at all when offline. Online: 12s timeout, then the downloaded paper answers |
| Attempt questions | `GET /exams/user/attempts/:id/questions` | the downloaded payload's questions |
| Answering | `PATCH /exams/user/attempts/:id/answers` | local `saveOfflineAnswer` on every tap; the server draft autosave is skipped offline |
| Submit | `POST /exams/user/submit` | `submitOfflineAttemptLocally` + `buildOfflineResult`; the queued attempt is pushed later by `POST /exams/user/offline-attempts`, idempotent on `attempt_id` |
| Result / review | `GET /exams/user/result/:id`, `GET /history/exams` | the locally graded attempt, rebuilt into the same `ExamResultPayload` shape |
| Bookmarks | `GET /exams/bookmark` | disabled offline; the result's own bookmark list stands in |
| Report a question | `POST /reports` | not available offline (toast) |

Nothing on this path is left waiting on the network: a paper on the device is
read before any request, and every request that is made has a timeout, so a
missing paper ends on an error state ("This paper is not downloaded") instead of
a skeleton.

## Attempt → server

Offline submission stores the attempt as `submitted`; `useOfflineSync` pushes it
to `POST /exams/user/offline-attempts` (one run at a time, idempotent on the
device `attempt_id`), which grades from the server's own copy. That endpoint
awards no XP and never touches the leaderboard.

## Files

- `features/offline-content/offlineExamSource.ts` — downloaded paper → `Question[]`,
  paper meta, `readDownloadedExam`, `openDownloadedExam`, local result payload.
- `features/offline-content/offlineAttempt.ts` — local attempt lifecycle and the
  injectable single-flight sync.
- `features/admission/hooks/useAdmissionExamSession.ts` — server or downloaded
  source; the local attempt is created only when it is used.
- `features/admission/hooks/useAdmissionCatalog.ts` — paper meta, local first.
- `features/exam/pages/Analysis.tsx` — local result first when offline.
- `features/offline-content/offlineExamFlow.test.ts` — the whole path, intro to
  result, with the network blocked.

## Not covered / to decide

- Leaderboard and XP for offline attempts: the offline endpoint gives none.
- Retake of a past paper offline goes through the practice engine (`Arena`),
  which needs a server-issued attempt.
- Report-a-question and the practice actions on the review screen need the server.
