import path from 'node:path';
import { PrismaClient } from '@nava/db';

export default async function globalTeardown() {
  const guardMod = require(path.resolve(__dirname, '../../../scripts/test-db-guard.js'));
  const cleanupMod = require(path.resolve(__dirname, '../../../scripts/cleanup-test-data.js'));

  const env = guardMod.loadEnvTest();
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = env.DIRECT_URL || env.DATABASE_URL;
  }

  guardMod.verifyTestDatabaseSafeguards();

  const prisma = new PrismaClient({
    datasources: { db: { url: env.DIRECT_URL || process.env.DATABASE_URL } },
  });

  try {
    await cleanupMod.runTestDataCleanup(prisma, { apply: true, backupFile: 'playwright-global-teardown' });
  } finally {
    await prisma.$disconnect();
  }
}
