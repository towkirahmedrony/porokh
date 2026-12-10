import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { featureFlagService, FEATURE_FLAGS_STALE_TIME_MS } from '../services/featureFlagService';
import { isFlagEnabled } from '../featureFlagUtils';

export const FEATURE_FLAGS_QUERY_KEY = ['me', 'feature-flags'] as const;

/**
 * All feature flags for the signed-in student, as a `{ key: on/off }` map.
 * Empty (everything off) while signed out, loading, or if the request
 * fails — this runs identically in the website and the OTA Android app,
 * since both bundle this same codebase.
 */
export const useFeatureFlags = () => {
  const { user, loading: authLoading } = useAuth();

  const query = useQuery({
    queryKey: [...FEATURE_FLAGS_QUERY_KEY, user?.id ?? 'anonymous'],
    queryFn: featureFlagService.fetchMyFeatureFlags,
    enabled: !authLoading && !!user?.id,
    staleTime: FEATURE_FLAGS_STALE_TIME_MS,
    retry: (failureCount: number, error: unknown) => {
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (status === 401 || status === 403 || status === 404) return false;
      return failureCount < 2;
    },
  });

  return {
    flags: query.data ?? {},
    isLoading: authLoading || query.isLoading,
  };
};

/**
 * One-flag shorthand: `const showExam = useFeatureFlag('exam_module')`.
 * Returns false until the server confirms the flag is on for this student.
 */
export const useFeatureFlag = (key: string): boolean => {
  const { flags } = useFeatureFlags();
  return isFlagEnabled(flags, key);
};
