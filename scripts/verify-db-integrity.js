const { PrismaClient } = require('../packages/db/node_modules/@prisma/client');
const { loadEnvTest } = require('./test-db-guard');

const dbUrl = (process.env.DATABASE_URL || (() => {
  try { return loadEnvTest().DATABASE_URL || ''; } catch { return ''; }
})()).trim();
if (!dbUrl) {
  console.error('Error: DATABASE_URL environment variable is required (no hardcoded fallback).');
  process.exit(1);
}

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: dbUrl
    }
  }
});

async function main() {
  const tables = await prisma.$queryRaw`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name ASC;
  `;
  console.log(`TOTAL_TABLES_COUNT: ${tables.length}`);
  console.log('TABLES:', tables.map(t => t.table_name).join(', '));

  const [users, products, orders, payments, addresses] = await Promise.all([
    prisma.user.count(),
    prisma.product.count(),
    prisma.order.count(),
    prisma.payment.count(),
    prisma.customerAddress.count()
  ]);

  console.log(`RECORD_COUNTS: Users=${users}, Products=${products}, Orders=${orders}, Payments=${payments}, Addresses=${addresses}`);
  await prisma.$disconnect();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
