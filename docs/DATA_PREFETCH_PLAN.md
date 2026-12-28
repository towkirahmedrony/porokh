# Porokh data audit and background prefetch plan

Scope: startup and navigation performance for the Android/web app.
Status: audit + proposal only, nothing implemented.

---

## 1. Audit

### 1.1 Cache layers that exist today

| Layer | File | Holds | Invalidation | Limit |
|---|---|---|---|---|
| IndexedDB `porokh-content-cache` | `src/shared/lib/contentCache.ts` | collections + items, scope `global` or `user:<id>` | `meta.version` from `get_content_version(entity)` | 40 MB LRU by `savedAt` |
| React-Query persisted snapshot (localStorage) | `shared/lib/queryClient.ts`, `queryPersistence.ts` | every non-heavy query (home grids, banners, home exams, streak, profile stats, admission hub, system configs) | `staleTime` per query, 7 day max age | synchronous storage, must stay small |
| localStorage per-user caches | `AUTH_PROFILE_CACHE_PREFIX`, `STAGE_CACHE_PREFIX`, `DYN_THEME_CONFIG` | profile row, server stage, theme config | overwritten on the next successful read | small |
| SQLite (native only) | `features/offline-content/*` | downloaded unit papers and their questions | user deletes, version of the download | device |
| R2 static content | `question-bank/services/r2ContentService.ts` | published question payloads + manifest | manifest `revision` | CDN |

Only five collections actually use the IndexedDB layer: `global:subjects`,
`global:chapters:<subjectId>`, `global:papers`, `global:hub:<mode>`,
`questions:<scope>:paper:<filters>`. Everything else rides the localStorage
snapshot, which has no version check — its freshness is only `staleTime`.

### 1.2 Datasets per screen

| Screen / mount point | Dataset | Source | Cache today |
|---|---|---|---|
| Boot (all screens) | maintenance + update policy | `GET /system/configs` | RQ persisted, 2 min stale, 5 min poll |
| Boot | theme config | `GET /app-builder/theme-config` | RQ persisted |
| Boot | profile row | `supabase.from('profiles')` | localStorage `porokh_profile_cache_<id>` |
| Boot | role + permissions | 3 reads: `getUser`, `user_roles`, `role_permissions` | none |
| Boot | stage | `GET /profiles/stage` | localStorage `porokh_stage_<id>` |
| Boot | notifications page 1 + unread count | `get_my_notifications`, `get_my_unread_notification_count` | RQ persisted (shared keys) |
| Boot | access / premium | `GET /me/access` | RQ, 60 s |
| Home | home grid cards | `GET /app-builder/home-grids?active=true` | RQ, 2 min, refetch on focus |
| Home | banners | `supabase.from('home_banners')` | RQ persisted |
| Home | theme config (again) | `supabase.from('app_configs')` | RQ, second query key |
| Home | daily quote | `GET /app-builder/configs/daily_quote` | RQ, 2 h |
| Home | timed papers + counts | `exam_papers` + `student_exam_question_counts` | RQ, 60 s + 60 s poll |
| Home | model tests + counts | `exam_papers` + `student_exam_question_counts` | RQ, 5 min |
| Home | live exam flag | `exam_papers` 1-row read | RQ, 30 s stale, 60 s poll |
| Home | streak + 365-day heatmap | profiles, `get_current_streak`, `get_longest_streak`, `get_user_heatmap`, `user_daily_activities` | RQ, 30 s |
| Home | profile stats | `['profile','stats',id]` | RQ persisted |
| Question bank home | past-paper catalog | `get_past_paper_catalog()` | IndexedDB `global:papers` |
| Question bank home | subject shelf | `get_question_bank_hub(p_mode)` | IndexedDB `global:hub:<mode>` |
| Question bank | filters / facets | `get_question_bank_facets`, `get_question_bank_hub` fallback | RQ |
| Question bank reader | questions, answers, sequence | `get_student_question_bank`, answer RPC, R2 | IndexedDB for the list view |
| Admission | hub catalog | `get_admission_hub_catalog()` | RQ, 5 min |
| Admission | unit hub, unit content, papers | `get_admission_unit_hub`, `admission` RPCs | RQ, 2-5 min |
| Model tests | model paper list + counts | `exam_papers` + counts, model track summary | RQ, 5 min |
| Practice / exam | subjects, chapters, curriculum tree | `subjects`, `chapters`, `GET /content/curriculum` | IndexedDB for subjects/chapters |
| Progress | dashboard | `GET /progress/dashboard` | RQ |
| Everything else | history, groups, referral, support, subscription, AI | on-demand `apiClient` calls | RQ, some persisted |

### 1.3 Repeated / unnecessary fetches found

1. **Theme config twice per cold Home render** — `ThemeProvider` (`/app-builder/theme-config`, key `['theme-config']`) and `Home.tsx` (`app_configs` row, key `['app_configs','theme_config']`). Two sources, two requests, two cache entries for one setting.
2. **Subject list has three paths** — `contentService.getSubjects()` (IndexedDB `global:subjects`), `['subjects','active']` direct table reads in `BoardExamTab` and `ChallengeSetupModal`, and `GET /content/taxonomy/subjects` in the AI screen. Same 20 rows, three request shapes.
3. **`get_content_version` is called per collection, before the read** — a cold start that touches five collections makes five version RPCs, and `readThroughCollection` still pays one even when nothing is cached yet.
4. **Role fetch is three sequential requests on every login** (`getUser` → `user_roles` → `role_permissions`) for a value that is `student` for almost every account.
5. **`student_exam_question_counts` is requested per screen** — home timed papers, home model tests, model paper list and the admission unit hub each ask for their own small id set, computing the same aggregates over again.
6. **`exam_papers` is read by five separate queries** (home timed, home model, live flag, model list, admission catalog), each with its own cache entry.
7. **Profile is fetched in four shapes** — `AuthProvider` on login, `['profile', id]` in the sidebar, `['profile','stats', id]` in the header, `['userProfile','me', id]` in the profile screen.
8. **`live_exam_active` polls `exam_papers` every 60 s** while Home is open — a network wake-up per minute on a low-end device for a one-bit answer.
9. **Home grid and banners refetch on every window focus** (`refetchOnWindowFocus: true` on the home-grid query) even when the 2 minute staleTime has not expired.
10. **`readThroughCollection` (subjects, chapters) has no stale-while-revalidate** — the caller awaits the version RPC and, on a mismatch, the download before it gets anything. Only `useCachedCollection` serves cache first.
11. **Stage refresh runs on every resume** (`appStateChange`) with no throttle; from a notification-open cycle that is one backend request per foreground.

### 1.4 Essential for the first painted screen

- session + profile row (already cached locally, so the gate can answer offline)
- stage (cached locally)
- maintenance / update policy (currently blocks via `isLoading` in `SystemGuard`)
- theme config (a wrong theme is a visible flash)
- home grid cards + banners (the home body)

That is 6 datasets; today roughly 25 requests are in flight by the time
Home is fully populated.

### 1.5 Safe to prefetch in the background (after first paint)

- past-paper catalog (`get_past_paper_catalog`, ~107 rows)
- question bank hub for the student's current mode
- admission hub catalog (universities + unit counts)
- subjects list and the first chapters page
- model paper list for the current track
- profile stats, streak, notification page 1

### 1.6 On-demand only

- question bank question lists and answers (large, per-filter)
- exam attempt start/submit, practice generators, AI chat
- history, mistakes, bookmarks, progress dashboard
- groups, battles, community challenges
- support tickets, referrals, subscription/payment pages
- anything user-scoped that is not needed by the visible screen

---

## 2. Proposed plan

### Tier definitions

| Tier | Meaning | Storage | Rule |
|---|---|---|---|
| T0 | required before first paint | localStorage per-user cache + RQ memory | must be served from cache instantly, revalidated quietly |
| T1 | home body | RQ persisted | shown from snapshot, refreshed in background |
| T2 | shared catalogs | IndexedDB, version-checked | prefetched on idle, never blocks |
| T3 | user activity | RQ persisted, short TTL | fetched when the screen opens |
| T4 | heavy / per-filter | IndexedDB or SQLite | on demand only |

### P0 — stop paying for duplicates (no new architecture)

1. **One theme-config read**: keep `ThemeProvider` as the owner, drop the
   `app_configs` query in `Home.tsx`, read the same value from the theme
   context.
2. **One subject read**: make `contentService.getSubjects()` the only path and
   have `BoardExamTab`, `ChallengeSetupModal` and the AI screen consume the same
   `global:subjects` collection.
3. **Cold-cache skip for `readThroughCollection`** (same change already shipped
   for `useCachedCollection`): read IndexedDB first, only ask for the version
   when a collection exists, and fetch the version beside the download when it
   does not.
4. **Role fetch**: reuse the profile read's `role` column or a single
   `get_my_role_and_permissions()` RPC instead of three sequential reads.
5. **Batched content version**: `get_content_versions(p_entities text[])` so a
   cold start makes one version call for all collections instead of N.

### P1 — prefetch scheduler (the real win)

New module `src/shared/lib/prefetch.ts`:

```
schedulePrefetch(task: { key, priority, run, condition })
```

- runs only on `document.visibilityState === 'visible'`, after first paint
- `requestIdleCallback` with a 4 s timeout fallback (the pattern already used
  for the Progress chunk in `AppRoutes.tsx`)
- concurrency cap of 2 and a short gap between tasks, so a login burst cannot
  starve the requests the screen actually needs
- skipped when `navigator.connection.saveData` is true or `effectiveType` is
  `slow-2g` / `2g`
- de-duplicated by query key: a task whose query already has fresh data is a
  no-op
- tasks are pinned to the signed-in user id and cancelled on sign-out

Prefetch order after Home paints:

| Order | Dataset | Trigger | Cache | Expected size |
|---|---|---|---|---|
| 1 | past-paper catalog | idle | IndexedDB `global:papers` | ~107 rows |
| 2 | question bank hub (current mode) | idle | IndexedDB `global:hub:<mode>` | small |
| 3 | admission hub catalog | idle + 1 s | RQ persisted | 208 institutions + 70 units |
| 4 | subjects | idle | IndexedDB `global:subjects` | 20 rows |
| 5 | model paper list (current track) | idle + 2 s | RQ | small |

### P2 — cache every shared catalog with versioning

Move these out of the plain RQ snapshot into the version-checked IndexedDB
layer, because they change on admin edits, not on a timer:

- admission hub catalog (`entity: 'hub'`)
- question bank facets, per mode
- model paper list per track

Rule: `staleTime` decides when to re-check, `meta.version` decides whether to
download. Either one can skip the download.

### P3 — reduce background network

6. `live_exam_active`: poll only while Home is visible and the app is
   foregrounded, 2-5 min instead of 60 s; the publish event is rare and the
   banner can be refreshed on pull.
7. Home grid / banners: `refetchOnWindowFocus: false`, keep `staleTime`.
8. Stage refresh on resume: throttle to once per 60 s.
9. Streak: derive from the profile row's `current_streak` for the home card and
   only load the heatmap on the streak screen.

### P4 — user boundary and failure handling

- user-scoped collections always use `userScope(userId)`; nothing personal is
  ever written to `global`.
- sign-out already calls `clearUserContentCache(userId)`; the prefetch registry
  must also cancel pending tasks and drop any RQ entries with that user id.
- a failed prefetch is silent, never shown, and retried on the next foreground
  or reconnect, with a floor of 5 minutes.
- a failed cache write stays non-fatal (already true).
- an interrupted download (native kill) leaves the previous collection intact:
  `putCollection` replaces the collection in one transaction.

### Expiration policy

| Dataset | Freshness | Download skip |
|---|---|---|
| profile row | per session | local cache first, revalidate on login/resume |
| stage | per session | local cache first, revalidate on resume (throttled) |
| system configs | 2 min | persisted snapshot first |
| theme config | 10 min | persisted snapshot first |
| home grid, banners | 2 min | persisted snapshot first |
| home exams | 60 s timed, 5 min model | persisted snapshot first |
| streak | 30 s | revalidate on screen |
| past papers, hub, subjects, chapters, admission catalog | version token | skip download when version matches |
| questions / answers | version token | on demand |
| notifications | on screen entry + push | persisted snapshot |

---

## 3. Expected improvements (expected, not measured)

| Metric | Today | After |
|---|---|---|
| Requests in flight by first Home paint | ~25 | ~8 |
| Version RPCs on a cold question-bank visit | 1 per collection (up to 5) | 1 batched |
| Round trips for the question bank institution shelf | 4 (now 1 after `get_past_paper_catalog`) | 1, then 0 blocking from cache |
| Requests when opening the question bank from Home | 2-3 | 0 blocking, background revalidate |
| Background polls while Home is open | 1/min + focus refetches | 1 per 2-5 min, foreground only |
| Data downloaded on first login | all catalogs | catalogs only when on WiFi/idle, subject to size |

## 4. Success criteria

- first Home paint happens with zero blocking network calls when a cached
  profile, stage and theme exist;
- opening question bank, admission hub or model papers from the home grid
  renders in one frame from cache;
- no dataset is requested twice within its freshness window (verified by
  request key log);
- flight-mode cold start renders Home, question bank hub and past papers.

## 5. Out of scope

- question import, exam engine and grading
- R2 content generation
- backend caching (Render/Redis) — see `porokh-backend/docs/PERFORMANCE_OPTIMIZATION.md`
