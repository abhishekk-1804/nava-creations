/**
 * Verifies seed-test-database.js, seed-demo-catalog.js, and test-db-guard.js safeguards:
 * 1. Guard rejects non-loopback hosts even if EXPECTED_TEST_DB_HOST is overridden in env.
 * 2. Guard rejects any database name other than nava_gateb_test even if EXPECTED_TEST_DB_NAME is set.
 * 3. Seeders invoke verifyTestDatabaseSafeguards() and construct PrismaClient strictly from guard-approved env.DATABASE_URL.
 */
const fs = require('fs');
const assert = require('assert');
const path = require('path');
const { verifyTestDatabaseSafeguards } = require('./test-db-guard');

// 1. Guard rejects non-loopback host despite EXPECTED_TEST_DB_HOST override
assert.throws(
  () =>
    verifyTestDatabaseSafeguards({
      NAVA_GATE_B_TEST_DB: 'true',
      EXPECTED_TEST_DB_HOST: 'prod.db.example.com',
      DATABASE_URL: 'postgresql://nava_app:pass@prod.db.example.com:5432/nava_gateb_test',
      DIRECT_URL: 'postgresql://nava_migrator:pass@prod.db.example.com:5432/nava_gateb_test',
    }),
  /127\.0\.0\.1 or localhost/
);

// 2. Guard rejects non-nava_gateb_test DB despite EXPECTED_TEST_DB_NAME override
assert.throws(
  () =>
    verifyTestDatabaseSafeguards({
      NAVA_GATE_B_TEST_DB: 'true',
      EXPECTED_TEST_DB_NAME: 'nava_prototype_dev',
      DATABASE_URL: 'postgresql://nava_app:pass@127.0.0.1:5432/nava_prototype_dev',
      DIRECT_URL: 'postgresql://nava_migrator:pass@127.0.0.1:5432/nava_prototype_dev',
    }),
  /NOT nava_gateb_test/
);

// 3. Seed scripts clear ambient env URLs, call guard, and pass explicit datasource url
for (const file of ['seed-test-database.js', 'seed-demo-catalog.js']) {
  const src = fs.readFileSync(path.resolve(__dirname, file), 'utf8');
  assert(src.includes('delete process.env.DATABASE_URL'), `${file} must clear ambient DATABASE_URL`);
  assert(src.includes('verifyTestDatabaseSafeguards()'), `${file} must verify safeguards`);
  assert(src.includes('datasources: { db: { url: env.DATABASE_URL } }'), `${file} must construct Prisma from guard-approved URL`);
  assert(!src.includes('process.env.DATABASE_URL)') && !src.includes('process.env.DATABASE_URL,'), `${file} must never pass process.env.DATABASE_URL`);
}

console.log('[PASS] Seed and Test DB Guard safeguards verified.');
