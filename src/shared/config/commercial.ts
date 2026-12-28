/**
 * Commercial-feature switch for the free-platform build.
 *
 * Porokh is now completely free: no Premium plans, no coins, no marketplace and
 * no payments. The commercial screens and services are kept in the repository
 * (`src/features/subscription`, `src/features/economy`) but are not routed or
 * rendered while this switch is false, so their code is never loaded by the
 * active application.
 *
 * Re-enabling the commercial modules later is a build-time decision: set
 * `VITE_COMMERCIAL_ENABLED=true` and restore the route/menu entries documented
 * in `docs/FREE_PLATFORM_TRANSITION.md`.
 */
const raw = import.meta.env?.VITE_COMMERCIAL_ENABLED;

export const COMMERCIAL_ENABLED: boolean =
  String(raw ?? '').trim().toLowerCase() === 'true';
