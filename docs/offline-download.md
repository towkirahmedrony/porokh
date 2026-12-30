# Offline = reading a downloaded paper

Branch `feat/offline-download`. Offline **exam taking is not part of this**: an
exam needs the server (attempt, deadline, grading), and starting one offline
says so.

## The flow

```
admin publishes a paper
  → porokh-backend builds the JSON payload            (r2.publisher.ts)
  → PUT /v1/admin/paper on the porokh-content Worker  (Cloudflare R2)
  → the app downloads the file for a unit             (unitDownload.ts)
  → the file is stored on the device (SQLite/IndexedDB)
  → the reader opens it from the device, no request    (downloadedPaper.ts)
```

## Source of truth: the Worker only

`paperContent.ts` reads the published file and nothing else. The per-question
Supabase path (`get_student_question_bank_v3` per paper) is gone: that is what
made a unit download hit statement timeouts. A paper that is not in the cache
is not downloadable, and the download card says which step failed.

## Reading

`/question-bank/read/:paperId` asks the device first. When the paper is
downloaded, the same reader screen renders the stored questions through the same
mapper (`mapQuestion`), so body, options, explanation, passage, images and math
look exactly as they do online. Bookmarks are a server write and do nothing
offline.

## What is never public

`isPubliclyCacheable` (backend) drops a paper that is a draft, premium, or inside
a live/scheduled window, and drops premium questions by taxonomy. Anything that
stops qualifying is deleted from the cache on the next publish.

## Failure reporting

A downloaded paper that will not open (or a download that fails) shows the real
step, paper id and error, with **Copy log** — build id, paper, step, error, and
nothing else (no token, no user).

## Not done here

- Offline exam taking: removed. `OfflineExamPage` and `features/exam/offline`
  still exist from `main`; they are unreachable and awaiting a decision.
