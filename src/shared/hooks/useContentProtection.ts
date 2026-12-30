import { useEffect } from 'react';

import { acquireContentProtection } from '@/shared/lib/contentProtection';

/**
 * Protect the current screen's text from selection and copying while `active`
 * is true. Released on unmount so no other screen is affected.
 */
export const useContentProtection = (active = true): void => {
  useEffect(() => {
    if (!active) return undefined;
    return acquireContentProtection();
  }, [active]);
};
