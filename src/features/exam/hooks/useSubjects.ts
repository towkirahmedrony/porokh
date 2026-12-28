import { useQuery } from '@tanstack/react-query';
import { contentService } from '../services/contentService';
import type { Subject } from '../types/content';

/**
 * The one subject list read in the app.
 *
 * Exam tabs, challenge setup, the group battle form and AI chat all read the
 * same active subjects through this hook: one query key, one IndexedDB
 * collection (`global:subjects:v2`), one request when the content version
 * changes. Screens used to each run their own select against `subjects`, which
 * meant the same 20 rows were fetched several times and cached several times.
 */
export const SUBJECTS_QUERY_KEY = ['subjects', 'active'] as const;

export const fetchSubjectList = async (): Promise<Subject[]> => {
  const rows = (await contentService.getSubjects()) as Array<
    Partial<Subject> & { name?: string | null }
  >;

  // The row is the same subset the screens read before (id, names, icon), so it
  // is cast like the per-screen selects were. `name_en` always carries a value
  // so screens that print a language-picked name never get an empty label.
  return rows.map((row) => ({
    id: row.id,
    name_bn: row.name_bn ?? row.name ?? '',
    name_en: row.name_en ?? row.name_bn ?? row.name ?? '',
    icon_url: row.icon_url ?? undefined,
    description: row.description ?? null,
    sequence: row.sequence ?? null,
    // Legacy display alias still printed by the group battle form.
    name: row.name ?? row.name_bn ?? null,
  })) as unknown as Subject[];
};

export const useSubjects = <T extends object = Subject>() =>
  useQuery({
    queryKey: SUBJECTS_QUERY_KEY,
    queryFn: fetchSubjectList as unknown as () => Promise<T[]>,
    staleTime: 30 * 60 * 1000,
  });
