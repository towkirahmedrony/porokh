import { supabase } from '@/shared/lib/supabase';
import { Database } from '@/shared/types/supabase';
import { readThroughCollection } from '@/shared/lib/contentCacheIO';
import { globalScope } from '@/shared/lib/contentCache';

// Helper types for local usage if full DB types aren't fully inferred automatically
type Chapter = Database['public']['Tables']['chapters']['Row'];

export const contentService = {
  /**
   * Fetch the active subjects (cached in IndexedDB; version-checked).
   *
   * This is the one subject read for the app: exam tabs, challenge setup, the
   * group battle form and AI chat all call it through `useSubjects`, so there is
   * one request, one cache entry and one list to keep in step. The cache key
   * carries a shape version because the row grew from the old display-only
   * fields; an entry written before that change is ignored instead of read back
   * with missing columns.
   */
  async getSubjects() {
    const { items } = await readThroughCollection<any>({
      cacheKey: 'global:subjects:v2',
      scope: globalScope,
      entity: 'subjects',
      idOf: (item) => String(item?.id ?? ''),
      fetcher: async () => {
        const { data, error } = await (supabase.from('subjects') as any)
          // 'name:name_bn' keeps the old display alias (group battle form) while
          // name_bn / name_en serve the bilingual pickers.
          .select('id, name:name_bn, name_bn, name_en, icon_url, description, sequence')
          .eq('is_active', true)
          .order('sequence', { ascending: true });

        if (error) throw error;
        return data ?? [];
      },
    });
    return items;
  },

  /**
   * Fetch chapters for a specific subject (cached in IndexedDB).
   */
  async getChapters(subjectId: string) {
    const { items } = await readThroughCollection<Chapter>({
      cacheKey: `global:chapters:${subjectId}`,
      scope: globalScope,
      entity: 'chapters',
      idOf: (item) => String(item?.id ?? ''),
      fetcher: async () => {
        const { data, error } = await supabase
          .from('chapters')
          .select('*')
          .eq('subject_id', subjectId)
          // চ্যাপ্টার টেবিলেও সর্টিংয়ের জন্য আপনার স্কিমার 'sequence' কলামটি ব্যবহার করা হচ্ছে
          .order('sequence', { ascending: true });

        if (error) throw error;
        return (data ?? []) as Chapter[];
      },
    });
    return items;
  },

  /**
   * Get metadata for a specific chapter (useful for breadcrumbs)
   */
  async getChapterDetails(chapterId: string) {
    const { data, error } = await (supabase.from('chapters') as any)
      // অ্যালিয়াস করে 'subjects' টেবিল থেকে 'name_bn' আনা হচ্ছে
      .select('*, subjects(name:name_bn)')
      .eq('id', chapterId)
      .single();

    if (error) throw error;
    return data;
  }
};
