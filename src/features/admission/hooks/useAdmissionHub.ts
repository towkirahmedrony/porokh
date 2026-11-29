import { useQuery } from '@tanstack/react-query';
import {
  fetchAdmissionHubCatalog,
  fetchAdmissionUnitHub,
} from '../services/admissionHubService';

/**
 * Universities and their unit counts for the admission entry grid.
 *
 * `enabled` lets a screen that only needs the catalog for its logos (the
 * question bank hubs) skip the request until it is actually on an admission
 * screen. The key is shared, so a later admission visit reuses the cache.
 */
export const useAdmissionHubCatalog = (enabled = true) =>
  useQuery({
    queryKey: ['admission-hub', 'catalog'],
    queryFn: fetchAdmissionHubCatalog,
    staleTime: 5 * 60 * 1000,
    enabled,
  });

/** One unit hub: the papers, model tests and bank counts in a single request. */
export const useAdmissionUnitHub = (
  institutionSlug: string | undefined,
  unitCode: string | undefined
) =>
  useQuery({
    queryKey: ['admission-hub', 'unit', institutionSlug, unitCode],
    queryFn: () =>
      fetchAdmissionUnitHub(institutionSlug ?? '', unitCode ?? ''),
    enabled: Boolean(institutionSlug && unitCode),
    staleTime: 2 * 60 * 1000,
  });
