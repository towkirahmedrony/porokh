/** One flag's answer for the signed-in student, as returned by the server. */
export interface StudentFeatureFlag {
  key: string;
  enabled: boolean;
}

/** Turns the server's list into a lookup map: { exam_module: true, ... } */
export const buildFlagMap = (
  flags: StudentFeatureFlag[] | null | undefined,
): Record<string, boolean> => {
  const map: Record<string, boolean> = {};
  for (const flag of flags ?? []) {
    if (flag && typeof flag.key === 'string') {
      map[flag.key] = flag.enabled === true;
    }
  }
  return map;
};

/**
 * Fail-closed check: a flag counts as on only when the server said so.
 * Unknown flag, signed-out user, offline/loading — all read as off, so a
 * not-yet-launched feature can never flash into view by accident.
 */
export const isFlagEnabled = (
  flags: Record<string, boolean> | null | undefined,
  key: string,
): boolean => flags?.[key] === true;
