/**
 * NAVA CREATIONS — Production Admin Account Bootstrap Utility
 *
 * Safely creates or updates an admin account in PostgreSQL with an scrypt password hash.
 * Refuses to run against the isolated test database (`nava_gateb_test`) unless `--allow-test-db` is explicitly passed.
 * NEVER prints passwords to stdout or logs.
 *
 * Usage:
 *   node scripts/create-admin.js --email owner@navacreations.com --password "<strong-password>" --role SUPER_ADMIN --name "Studio Owner"
 */
const crypto = require('node:crypto');
const readline = require('node:readline/promises');
const { PrismaClient } = require('../packages/db/node_modules/@prisma/client');

const ALLOWED_ROLES = new Set(['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR', 'CATALOG_EDITOR']);
const FORBIDDEN_TEST_PASSWORDS = new Set(['Admin@Nava2026!', 'Password123!', 'admin', 'password', '123456']);

function parseArgs(argv) {
  const args = { allowTestDb: false };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--allow-test-db') args.allowTestDb = true;
    else if (tok === '--email' && argv[i + 1]) args.email = argv[++i];
    else if (tok === '--password' && argv[i + 1]) args.password = argv[++i];
    else if (tok === '--name' && argv[i + 1]) args.name = argv[++i];
    else if (tok === '--role' && argv[i + 1]) args.role = argv[++i];
    else if (tok === '--phone' && argv[i + 1]) args.phone = argv[++i];
  }
  return args;
}

function hashPasswordScrypt(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt:${salt.toString('hex')}:${derived.toString('hex')}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dbUrl = (process.env.DIRECT_URL || process.env.DATABASE_URL || '').trim();
  if (!dbUrl) {
    console.error('[FATAL] Set DIRECT_URL or DATABASE_URL before running create-admin.');
    process.exit(1);
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(dbUrl);
  } catch {
    console.error('[FATAL] Invalid DATABASE_URL/DIRECT_URL format.');
    process.exit(1);
  }

  const dbName = parsedUrl.pathname.replace(/^\//, '').toLowerCase();
  if (dbName === 'nava_gateb_test' && !args.allowTestDb) {
    console.error('[FATAL] Refusing to modify isolated test database nava_gateb_test without --allow-test-db.');
    process.exit(1);
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const email = (args.email || (await rl.question('Admin email: '))).trim().toLowerCase();
    const name = (args.name || (await rl.question('Admin display name: '))).trim();
    const role = (args.role || (await rl.question('Role (SUPER_ADMIN/STORE_MANAGER/ORDER_OPERATOR/CATALOG_EDITOR): ')))
      .trim()
      .toUpperCase();
    const phone = (args.phone || '+919800000000').trim();
    const password = args.password || (await rl.question('Password (min 12 chars, will not be echoed to output): '));

    if (!email || !email.includes('@') || email.endsWith('@nava-creations.internal')) {
      console.error('[FATAL] A valid non-internal production admin email is required.');
      process.exit(1);
    }
    if (!ALLOWED_ROLES.has(role)) {
      console.error(`[FATAL] Invalid role "${role}". Must be one of: ${Array.from(ALLOWED_ROLES).join(', ')}`);
      process.exit(1);
    }
    if (!password || password.length < 12 || FORBIDDEN_TEST_PASSWORDS.has(password)) {
      console.error('[FATAL] Password must be >= 12 characters and not a repo test password.');
      process.exit(1);
    }

    const passwordHash = hashPasswordScrypt(password);
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    try {
      const user = await prisma.user.upsert({
        where: { email },
        update: {
          name: name || 'Studio Admin',
          role,
          phone,
          isActive: true,
          passwordHash,
        },
        create: {
          email,
          name: name || 'Studio Admin',
          role,
          phone,
          isActive: true,
          passwordHash,
        },
        select: { id: true, email: true, role: true, isActive: true },
      });
      console.log(`[PASS] Admin account configured on "${dbName}": id=${user.id}, email=${user.email}, role=${user.role}`);
    } finally {
      await prisma.$disconnect();
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error('[FATAL] Failed to create admin account:', err?.message || err);
  process.exit(1);
});
