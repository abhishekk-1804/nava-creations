/**
 * Next.js startup hook enforcing production environment secret hygiene at server boot.
 */
export async function register() {
  if (
    process.env.NEXT_RUNTIME === 'nodejs' &&
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build'
  ) {
    const { assertProductionSecrets } = await import('./lib/env-validator');
    assertProductionSecrets();
  }
}
