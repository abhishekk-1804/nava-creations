const { PrismaClient } = require('../packages/db/node_modules/@prisma/client');
const { loadEnvTest, parseDbUrl, verifyTestDatabaseSafeguards } = require('./test-db-guard');

const envTest = (() => {
  try { return loadEnvTest(); } catch { return {}; }
})();
const directUrl = (process.env.DIRECT_URL || envTest.DIRECT_URL || '').trim();
if (!directUrl) {
  console.error('Error: DIRECT_URL environment variable (or .env.test DIRECT_URL) is required (no hardcoded fallback).');
  process.exit(1);
}
const parsed = parseDbUrl(directUrl, 'DIRECT_URL');
if (parsed.database !== 'nava_gateb_test') {
  console.error('Error: verify-gateb-untouched.js is strictly restricted to nava_gateb_test.');
  process.exit(1);
}
verifyTestDatabaseSafeguards({
  NAVA_GATE_B_TEST_DB: process.env.NAVA_GATE_B_TEST_DB || envTest.NAVA_GATE_B_TEST_DB || 'true',
  DATABASE_URL: (process.env.DATABASE_URL || envTest.DATABASE_URL || '').trim(),
  DIRECT_URL: directUrl,
});

// Connect as nava_migrator to read-only inspect nava_gateb_test
const prismaGateB = new PrismaClient({
  datasources: {
    db: {
      url: directUrl
    }
  }
});

async function main() {
  const migrations = await prismaGateB.$queryRaw`
    SELECT id, migration_name, finished_at 
    FROM _prisma_migrations 
    ORDER BY finished_at DESC;
  `;
  console.log('GATE_B_MIGRATION_COUNT:', migrations.length);
  console.log('GATE_B_LATEST_MIGRATION:', migrations[0]?.migration_name);
  console.log('GATE_B_LATEST_MIGRATION_FINISHED_AT:', migrations[0]?.finished_at);

  const tables = await prismaGateB.$queryRaw`
    SELECT count(*)::int as count 
    FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
  `;
  console.log('GATE_B_TABLE_COUNT:', tables[0]?.count);

  await prismaGateB.$disconnect();
}

main().catch(err => {
  console.error('GATE_B_CHECK_ERROR:', err.message);
  process.exit(1);
});
