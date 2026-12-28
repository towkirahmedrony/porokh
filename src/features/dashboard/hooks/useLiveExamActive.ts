import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabase';
import { useAppVisibility } from '@/shared/hooks/useAppVisibility';
import {
  LIVE_EXAM_STALE_MS,
  liveExamRefetchInterval,
} from '../utils/liveExamPoll';

/**
 * এখন কোনো published এক্সাম লাইভ আছে কিনা (start_time <= now <= end_time)।
 * Checks every three minutes while the app is in front and stops while it is
 * hidden, so a backgrounded app stops polling; coming back to the front resumes
 * the interval and refetches a stale answer immediately.
 */
export const useLiveExamActive = () => {
  const visible = useAppVisibility();

  const query = useQuery({
    queryKey: ['live_exam_active'],
    queryFn: async (): Promise<boolean> => {
      const nowIso = new Date().toISOString();

      const { data, error } = await supabase
        .from('exam_papers')
        .select('id')
        .eq('is_published', true)
        .lte('start_time', nowIso)
        .gte('end_time', nowIso)
        .limit(1);

      if (error) throw error;

      return (data?.length ?? 0) > 0;
    },
    staleTime: LIVE_EXAM_STALE_MS,
    refetchInterval: liveExamRefetchInterval(visible),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  return {
    isLive: query.data === true,
    loading: query.isLoading,
  };
};
