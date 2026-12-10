import apiClient from '@/shared/lib/apiClient';
import { buildFlagMap, type StudentFeatureFlag } from '../featureFlagUtils';

export const FEATURE_FLAGS_STALE_TIME_MS = 5 * 60_000;

export const featureFlagService = {
  /**
   * Flags evaluated by the server for the signed-in student (batch/goal/
   * group targeting + gradual rollout happen server-side). Identity comes
   * from the bearer token, so no user id is ever sent from here.
   * Any failure resolves to an empty map: every flag reads as off.
   */
  async fetchMyFeatureFlags(): Promise<Record<string, boolean>> {
    const response = await apiClient.get('/enterprise/feature-flags/me');
    const payload = response.data?.data ?? response.data ?? null;
    const flags = (Array.isArray(payload) ? payload : []) as StudentFeatureFlag[];
    return buildFlagMap(flags);
  },
};

export default featureFlagService;
