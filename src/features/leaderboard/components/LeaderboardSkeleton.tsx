import React from 'react';

const SkeletonBlock: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`animate-pulse rounded-full bg-surface-elevated ${className}`} />
);

// Matches the height of a real UserRow (py-2.5 + two text lines) so the list
// does not shift when the data arrives.
const SkeletonUserRow: React.FC<{ active?: boolean }> = ({ active = false }) => (
  <div
    className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 ${
      active
        ? 'bg-primary/10 ring-1 ring-primary/30'
        : 'border border-border-color bg-card-bg'
    }`}
  >
    <div className="flex min-w-0 items-center gap-3">
      <div className="h-9 w-9 shrink-0 rounded-full bg-secondary" />
      <div className="flex min-w-0 flex-col gap-2">
        <SkeletonBlock className="h-4 w-28" />
        <SkeletonBlock className="h-3 w-20" />
      </div>
    </div>

    <div className="flex shrink-0 flex-col items-end gap-1">
      <SkeletonBlock className="h-4 w-5" />
      <SkeletonBlock className="h-3 w-12" />
    </div>
  </div>
);

type LeaderboardSkeletonProps = {
  rowsOnly?: boolean;
};

const LeaderboardSkeleton: React.FC<LeaderboardSkeletonProps> = ({ rowsOnly = false }) => {
  if (rowsOnly) {
    return (
      <div className="space-y-2.5">
        <SkeletonUserRow active />
        <SkeletonUserRow />
        <SkeletonUserRow />
        <SkeletonUserRow />
        <SkeletonUserRow />
      </div>
    );
  }

  return (
    <div
      className="w-full min-h-screen font-bengali pb-40 bg-app text-text-primary"
      style={{ paddingTop: 'calc(160px + env(safe-area-inset-top, 0px))' }}
    >
      {/* Mirrors LeagueHeader so the switch to the real header does not shift the list. */}
      <div
        className="fixed top-0 left-0 right-0 z-50 border-b border-border-color bg-surface-elevated"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="flex h-[124px] items-center justify-between px-4 pb-2 pt-3">
          <div className="h-14 w-14" />

          <div className="relative -mt-1 flex flex-1 flex-col items-center justify-center">
            <div className="h-20 w-20 animate-pulse rounded-full bg-secondary" />
            <SkeletonBlock className="mt-1 h-7 w-24" />
          </div>

          <div className="h-14 w-14" />
        </div>

        <div className="-mt-1 px-8 pb-3">
          <div className="h-2 w-full overflow-hidden rounded-full border border-border-color bg-secondary">
            <div className="h-full w-1/4 animate-pulse rounded-full bg-primary/50" />
          </div>
          <SkeletonBlock className="mx-auto mt-1 h-4 w-40" />
        </div>
      </div>

      <div className="mt-3 space-y-2.5 px-3">
        <SkeletonUserRow active />
        <SkeletonUserRow />
        <SkeletonUserRow />
        <SkeletonUserRow />
        <SkeletonUserRow />
      </div>

      <div className="pointer-events-none fixed bottom-[calc(80px+env(safe-area-inset-bottom,0px))] left-0 right-0 z-40 px-3 md:bottom-4">
        <div className="pointer-events-auto mx-auto max-w-md rounded-xl border border-border-color bg-surface-elevated p-1 shadow-lg">
          <SkeletonUserRow active />
        </div>
      </div>
    </div>
  );
};

export default LeaderboardSkeleton;
