import { useQuery } from '@tanstack/react-query';
import { admissionService } from '../services/admissionService';
import {
  loadDownloadedPaper,
  toOfflineExamPaper,
} from '@/features/offline-content/offlineExamSource';
import { getNetworkStatus } from '@/shared/lib/networkStatus';
import type { AdmissionExamPaperRow } from '../types/admission';

export const admissionCatalogQueryKey = ['admission', 'catalog'] as const;

export const useAdmissionCatalog = () =>
  useQuery({
    queryKey: admissionCatalogQueryKey,
    queryFn: () => admissionService.getCatalog(),
    staleTime: 5 * 60 * 1000,
  });

export const useAdmissionExamPaper = (examId: string | undefined) =>
  useQuery<AdmissionExamPaperRow | null>({
    queryKey: ['admission', 'exam-paper', examId],
    queryFn: async () => {
      // The paper's own title and duration are on the device once it has been
      // downloaded: offline it is read from there without a request, online it
      // is the fallback when the request cannot be answered.
      const downloaded = await loadDownloadedPaper(examId ?? '');
      if (downloaded && getNetworkStatus() === 'offline') {
        return toOfflineExamPaper(downloaded);
      }

      try {
        return await admissionService.getExamPaper(examId ?? '');
      } catch (error) {
        if (downloaded) return toOfflineExamPaper(downloaded);
        throw error;
      }
    },
    enabled: Boolean(examId),
    staleTime: 5 * 60 * 1000,
  });
