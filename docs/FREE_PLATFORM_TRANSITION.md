# Free platform transition — client (porokh)

Porokh is now completely free: no Premium plans, no coins, no marketplace and
no payments. The commercial screens and services stay in the repository but are
not routed, not rendered and not bundled into the active application.

## 1. The switch

`src/shared/config/commercial.ts` exposes `COMMERCIAL_ENABLED`, read from the
build-time variable `VITE_COMMERCIAL_ENABLED` (default **off** = free platform).
The backend has the matching `COMMERCIAL_ENABLED` (see
`porokh-backend/docs/FREE_PLATFORM_TRANSITION.md`).

## 2. What was removed from the active app

| Area | File(s) | Change |
|---|---|---|
| Paywall plumbing | `src/App.tsx` | `PaywallProvider` no longer mounted, so no `PaywallSheet` and no upgrade flow can open. |
| Premium / checkout routes | `src/app/routes/AppRoutes.tsx` | `/premium`, `/premium/checkout/:planId` and their lazy chunks removed. |
| Marketplace route | `src/app/routes/AppRoutes.tsx` | `/dashboard/marketplace` removed. |
| Subject premium lock | `src/features/exam/components/SubjectList.tsx` | Lock overlay, paywall tap and `is_locked` styling removed; every subject opens. |
| Paper start lock | `src/features/exam/components/PaperDetailsSheet.tsx` | "Unlock premium" button removed; the start button always starts. |
| Question bank premium filter | `BankFilterSheet.tsx`, `QuestionFilter.tsx`, `QuestionBank.tsx` | Premium quick-filter chip and badge removed. |
| Question card lock | `QuestionCard.tsx` | Locked preview + "View premium" CTA removed; the question body always renders. |
| Admission premium badges | `AdmissionExamCard.tsx`, `AdmissionPaperRow.tsx` | Premium pill removed. |
| Free daily usage widget | `features/exam/pages/Selection.tsx` | `FreeUsageIndicator` removed. |
| Promo / upgrade banner | `features/dashboard/pages/Home.tsx` | `PromoBanner` removed. |
| Coin badge + PRO badge | `features/profile/components/ProfileHeader.tsx` | Removed. |
| Marketplace menu | `features/profile/components/MenuSection.tsx` | Marketplace entry removed (referral entry kept). |
| Referral coins | `features/referral/*` | Coin amounts, coin stats card and coin wording removed; invite code, link sharing, redeem and referral list remain. |
| Push routing | `features/notifications/native/pushRouting.ts` | `/premium` removed from allowed routes. |

The following modules are retained but unreachable from the UI:

- `src/features/subscription/` (Plans, Checkout, PlanCard, PaymentMethodCard, subscriptionService)
- `src/features/economy/` (Marketplace, economyService, useEconomy)
- `src/features/access/components/PaywallSheet.tsx`, `MyPlanCard.tsx`,
  `FreeUsageIndicator.tsx`, `PromoBanner.tsx`, `PaywallProvider.tsx`

`useAccess()` (still used for read-only quota display) receives
`unlimited_all: true` from the backend, so no quota-based paywall can trigger.

## 3. Re-enabling the commercial modules later

1. Backend: set `COMMERCIAL_ENABLED=true`.
2. Client: set `VITE_COMMERCIAL_ENABLED=true` at build time.
3. Restore the removed route entries in `AppRoutes.tsx` (`/premium`,
   `/premium/checkout/:planId`, `/dashboard/marketplace`) and the
   `PaywallProvider` wrapper in `App.tsx`, plus the menu entries. The components
   themselves were not changed.

Because the commercial chunks are no longer imported, they are not part of the
active JS bundle.

## 4. Offline SQLite migration strategy

`src/features/offline-content/sqliteStore.ts` now keeps `PRAGMA user_version`
in sync with `DB_VERSION` and applies ordered, additive migrations
(`MIGRATIONS`). Version 1 is the existing schema, so installations that already
have `porokh_offline` data keep every download, paper and queued attempt.

Rules for future schema changes:

1. Bump `DB_VERSION` and `SCHEMA_VERSION` together.
2. Add the step with its new version number to `MIGRATIONS`, using additive SQL
   (`ALTER TABLE ... ADD COLUMN`, `CREATE TABLE IF NOT EXISTS`) — never
   `DROP`/recreate a table that holds downloaded papers or attempts.
3. Opening a file written by a newer build throws (fail closed) instead of
   guessing.

The offline-exam store (IndexedDB, `porokh-offline-exam`, schema version 2) is
unchanged; its version already acts as the schema marker and the OTA activation
gate refuses bundles that disagree with it (`src/features/exam/offline/schemaVersion.ts`).

## 5. Offline sync error classification

See the backend doc §7 and `src/features/exam/offline/offlineExamService.ts`
(`classifySyncError`). 401/408/425/429/5xx/transport retry with bounded backoff
and respect `Retry-After`; 400/403/404/409/422 are terminal and the record is
kept with a "failed" status.

## 6. Android Firebase config and build output

- `android/.gitignore` now ignores `android/app/google-services.json`; CI
  injects it from the `GOOGLE_SERVICES_JSON` secret and validates the package
  (`net.porokh.app`) and project (`porokhbd`) before building.
- `dist/` is no longer tracked in Git (`/dist` added to `.gitignore`); it is
  produced by `npm run build` and by the GitHub Actions workflows.
