/**
 * A score as it is printed on a paper card: a whole number stays whole, a
 * fractional one keeps a single decimal ("75.5", not "75.50" or "75.5000001").
 */
export const formatScore = (value: number): string => {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};
