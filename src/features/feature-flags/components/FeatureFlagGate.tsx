import type { ReactNode } from 'react';
import { useFeatureFlag } from '../hooks/useFeatureFlags';

/**
 * Shows `children` only when the flag is on for this student.
 * Use `fallback` for a "coming soon" placeholder, or leave it empty to
 * hide the feature completely while the flag is off.
 *
 *   <FeatureFlagGate flag="exam_module" fallback={<ComingSoon />}>
 *     <ExamModule />
 *   </FeatureFlagGate>
 */
export const FeatureFlagGate = ({
  flag,
  fallback = null,
  children,
}: {
  flag: string;
  fallback?: ReactNode;
  children: ReactNode;
}) => {
  const enabled = useFeatureFlag(flag);
  return <>{enabled ? children : fallback}</>;
};

export default FeatureFlagGate;
