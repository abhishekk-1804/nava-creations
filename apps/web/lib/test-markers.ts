export function hasZzTestPrefix(...values: Array<string | null | undefined>): boolean {
  return values.some(
    (v) => typeof v === 'string' && v.trim().toLowerCase().startsWith('zz-test-')
  );
}
