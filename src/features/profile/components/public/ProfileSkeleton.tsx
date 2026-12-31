import React from 'react';
import { Skeleton } from '@/shared/components/ui/Skeleton';

// Constant extracted outside to prevent recreation on re-renders
const BADGE_PLACEHOLDERS = [1, 2, 3, 4];
const STAT_ROWS = [1, 2, 3, 4];

// VersusStats and PvpStats share the same card shape: a header row with a VS
// pill, then four 3-column stat rows. Only the center icon and label differ.
const ComparisonCardSkeleton: React.FC<{
  className: string;
  iconClassName: string;
  labelClassName: string;
}> = ({ className, iconClassName, labelClassName }) => (
  <div className={className}>
    <div className="flex justify-between items-center mb-4 px-4">
      <Skeleton className="h-4 w-10" />
      <Skeleton className="h-6 w-14 rounded-full" />
      <Skeleton className="h-4 w-16" />
    </div>

    <div className="space-y-1">
      {STAT_ROWS.map((i) => (
        <div key={i} className="grid grid-cols-3 items-center py-3 border-b border-border-color last:border-0">
          <Skeleton className="h-4 w-10 mx-auto" />
          <div className="flex flex-col items-center justify-center">
            <Skeleton className={iconClassName} />
            <Skeleton className={`h-2.5 ${labelClassName}`} />
          </div>
          <Skeleton className="h-4 w-10 mx-auto" />
        </div>
      ))}
    </div>
  </div>
);

export const ProfileSkeleton: React.FC = () => {
  return (
    <div className="min-h-screen pb-10 animate-pulse bg-app">
      {/* Floating back button (PublicProfile) */}
      <Skeleton className="absolute top-4 left-4 z-20 w-10 h-10 rounded-full" />

      {/* Hero Section (ProfileHero) */}
      <div className="pb-8 pt-6 px-4 rounded-b-[2rem] border-b flex flex-col items-center relative bg-app border-border-color">
        <div className="relative mb-4">
          <Skeleton className="w-28 h-28 rounded-full border-4 border-border-color" />
          <Skeleton className="absolute -bottom-2 left-1/2 -translate-x-1/2 h-5 w-20 rounded-full border border-border-color" />
        </div>
        <Skeleton className="h-8 w-44 mb-1" />
        <Skeleton className="h-5 w-40 mb-5" />
        <Skeleton className="h-11 w-48 rounded-full" />
      </div>

      {/* Versus Stats card (VersusStats) */}
      <ComparisonCardSkeleton
        className="mx-4 -mt-6 relative z-10 rounded-2xl p-5 border shadow-xl bg-card-bg border-card-border"
        iconClassName="w-4 h-4 rounded-full mb-1"
        labelClassName="w-10"
      />

      {/* PvP Stats card (PvpStats) */}
      <ComparisonCardSkeleton
        className="mx-4 mt-4 mb-4 relative z-20 rounded-2xl p-5 border shadow-xl bg-card-bg border-card-border"
        iconClassName="w-8 h-8 rounded-full mb-1"
        labelClassName="w-12"
      />

      {/* Activity Chart (ActivityChart) */}
      <div className="m-4 p-5 rounded-2xl shadow-lg border bg-card-bg border-card-border">
        <div className="flex justify-between items-center mb-6">
          <div className="space-y-2">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-3 w-20" />
          </div>
          <div className="flex gap-4">
            <Skeleton className="h-3 w-10 rounded-full" />
            <Skeleton className="h-3 w-10 rounded-full" />
          </div>
        </div>
        <div className="h-[200px] w-full mt-4">
          <Skeleton className="h-full w-full rounded-lg" />
        </div>
      </div>

      {/* Badges (BadgeShowcase) */}
      <div className="py-2 mb-20">
        <div className="px-6 mb-4 flex justify-between items-end">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-3 w-12" />
        </div>
        <div className="flex gap-4 overflow-hidden px-4 pb-4">
          {BADGE_PLACEHOLDERS.map((i) => (
            <div key={i} className="flex-shrink-0 w-24 flex flex-col items-center gap-2">
              <Skeleton className="w-16 h-16 rounded-full" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
