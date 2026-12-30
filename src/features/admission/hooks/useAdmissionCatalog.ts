import { useQuery } from '@tanstack/react-query';
import { admissionService } from '../services/admissionService';
import {
  loadDownloadedPaper,
  toOfflineExamPaper,
} from '@/features/offline-content/offlineExamSource';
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
      try {
        return await admissionService.getExamPaper(examId ?? '');
      } catch (error) {
        // The paper's own title and duration are on the device once it has been
        // downloaded, so the exam header and timer render without the request.
        const downloaded = await loadDownloadedPaper(examId ?? '');
        if (downloaded) return toOfflineExamPaper(downloaded);
        throw error;
      }
    },
    enabled: Boolean(examId),
    staleTime: 5 * 60 * 1000,
  });
