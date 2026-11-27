/**
 * NAVA CREATIONS — READ-ONLY TEST DATA INSPECTOR
 *
 * Lists test orders, verification products, sample enquiries, and internal test accounts
 * without modifying any rows. Safe to run against any database.
 */
const { PrismaClient } = require('../packages/db/node_modules/@prisma/client');
const { loadEnvTest } = require('./test-db-guard');

async function main() {
  if (!process.env.DATABASE_URL) {
    const env = loadEnvTest();
    Object.assign(process.env, env);
  }

  const prisma = new PrismaClient();
  try {
    const [testOrders, trialProducts, testUsers, sampleEnquiries] = await Promise.all([
      prisma.order.findMany({
        where: { isTestOrder: true },
        select: { id: true, orderNumber: true, totalPaise: true, createdAt: true },
        take: 50,
      }),
      prisma.product.findMany({
        where: {
          OR: [
            { slug: 'nava-1-rupee-upi-trial-bangle' },
            { variants: { some: { sku: 'NAV-DEMO-UPI-001' } } },
          ],
        },
        select: { id: true, name: true, slug: true, status: true },
      }),
      prisma.user.findMany({
        where: {
          OR: [
            { email: { endsWith: '@nava-creations.internal' } },
            { email: { endsWith: '@example.com' } },
          ],
        },
        select: { id: true, email: true, role: true },
        take: 50,
      }),
      prisma.enquiry.findMany({
        where: { enquiryNumber: 'ENQ-2026-1001' },
        select: { id: true, enquiryNumber: true, status: true },
      }),
    ]);

    console.log(
      JSON.stringify(
        {
          readOnly: true,
          summary: {
            testOrdersCount: testOrders.length,
            trialProductsCount: trialProducts.length,
            testUsersCount: testUsers.length,
            sampleEnquiriesCount: sampleEnquiries.length,
          },
          testOrders,
          trialProducts,
          testUsers,
          sampleEnquiries,
        },
        null,
        2
      )
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
