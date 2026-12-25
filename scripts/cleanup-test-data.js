/**
 * NAVA CREATIONS — ISOLATED TEST DATA CLEANUP UTILITY
 *
 * Safely inspects (dry-run by default) and removes synthetic/E2E test pollution from
 * the isolated PostgreSQL test database (`nava_gateb_test`) only.
 *
 * Guarantees:
 * - Always runs verifyTestDatabaseSafeguards() before connecting.
 * - Dry-run by default: modifies zero rows unless explicit `--apply` flag is passed.
 * - `--apply` strictly refuses to execute unless a non-empty backup (.dump / .sql)
 *   created within the last 60 minutes is present in `./backups` or `d:/nava-db-backup`.
 * - Runs all deletions inside a single PostgreSQL transaction + records one AuditLog entry.
 * - NEVER writes fake cron heartbeats or modifies `last_cron_release_reservations`.
 */

const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('../packages/db/node_modules/@prisma/client');
const { loadEnvTest, verifyTestDatabaseSafeguards } = require('./test-db-guard');

const PROTECTED_EMAILS = [
  'admin@nava-creations.internal',
  'owner@nava-creations.internal',
  'customer@nava-creations.in',
];

const PROTECTED_COUPONS = ['BRIDAL10', 'NAVA200', 'FESTIVE15'];
const PROTECTED_ORDER_NUMBERS = ['NAV-8821K9M4P7X2'];
const PROTECTED_ENQUIRY_NUMBERS = ['ENQ-2026-1001'];

const MAX_BACKUP_AGE_MS = 60 * 60 * 1000; // 60 minutes

function findFreshBackup(explicitBackupPath) {
  const candidates = [];
  if (explicitBackupPath) {
    const abs = path.resolve(explicitBackupPath);
    if (fs.existsSync(abs)) {
      const st = fs.statSync(abs);
      if (st.isFile() && st.size > 0) {
        candidates.push({ path: abs, mtimeMs: st.mtimeMs, size: st.size });
      }
    }
  } else {
    const dirs = [
      path.resolve(__dirname, '..', 'backups'),
      'd:\\nava-db-backup',
    ];
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.dump') && !file.endsWith('.sql')) continue;
        const full = path.join(dir, file);
        const st = fs.statSync(full);
        if (st.isFile() && st.size > 0) {
          candidates.push({ path: full, mtimeMs: st.mtimeMs, size: st.size });
        }
      }
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const newest = candidates[0];
  if (!newest) return null;
  if (Date.now() - newest.mtimeMs > MAX_BACKUP_AGE_MS) {
    return null;
  }
  return newest;
}

function buildUserTestWhere() {
  return {
    AND: [
      { OR: [{ email: null }, { email: { notIn: PROTECTED_EMAILS } }] },
      {
        OR: [
          { isTest: true },
          { name: { startsWith: 'zz-test-', mode: 'insensitive' } },
          { email: { startsWith: 'zz-test-', mode: 'insensitive' } },
          { email: { startsWith: 'v4-', mode: 'insensitive' } },
          { email: { startsWith: 'v5-', mode: 'insensitive' } },
          { email: { startsWith: 'operator_', mode: 'insensitive' } },
          { email: { startsWith: 'e2e_customer_', mode: 'insensitive' } },
          { email: { startsWith: 'cert.customer.', mode: 'insensitive' } },
          { email: { startsWith: 'selfservice.', mode: 'insensitive' } },
          { email: { startsWith: 'zeromdr.', mode: 'insensitive' } },
          { email: { startsWith: 'sec.', mode: 'insensitive' } },
          { email: { startsWith: 'ananya_wallet_', mode: 'insensitive' } },
          { email: { startsWith: 'another_', mode: 'insensitive' } },
          { email: { startsWith: 'unified-', mode: 'insensitive' } },
          { email: { endsWith: '@nava-test.in', mode: 'insensitive' } },
          { name: { startsWith: 'Priya Test Sharma', mode: 'insensitive' } },
          { email: { endsWith: '@studio.local', mode: 'insensitive' } },
          { email: { endsWith: '@nava-creations.test', mode: 'insensitive' } },
          { email: { endsWith: '@example.com', mode: 'insensitive' } },
          { email: { endsWith: '@example.in', mode: 'insensitive' } },
          { email: { endsWith: '@anonymized.local', mode: 'insensitive' } },
        ],
      },
    ],
  };
}

function buildEnquiryTestWhere() {
  return {
    AND: [
      { enquiryNumber: { notIn: PROTECTED_ENQUIRY_NUMBERS } },
      {
        OR: [
          { isTest: true },
          { name: { startsWith: 'zz-test-', mode: 'insensitive' } },
          { name: { startsWith: 'Burst Patron', mode: 'insensitive' } },
          { enquiryNumber: { startsWith: 'zz-test-', mode: 'insensitive' } },
          { name: { in: ['Step2 Enquiry Guest', 'Aishwarya Rai', 'Dr. Kavya Shenoy', 'Ananya  Rao', 'Sneha Reddy', 'Meera Krishnan', 'Pooja Hegde', 'Paused Store Tester', 'Shruti Rao'] } },
          { email: { endsWith: '@example.com', mode: 'insensitive' } },
          { companyName: 'Saffron Hospitality Pvt Ltd' },
        ],
      },
    ],
  };
}

function buildCouponTestWhere() {
  return {
    AND: [
      { code: { notIn: PROTECTED_COUPONS } },
      {
        OR: [
          { isTest: true },
          { code: { startsWith: 'ZZ-TEST-', mode: 'insensitive' } },
          { code: { startsWith: 'ZZ', mode: 'insensitive' } },
          { code: { startsWith: 'TESTSEC_', mode: 'insensitive' } },
          { code: { startsWith: 'TESTPROMO_', mode: 'insensitive' } },
          { code: { startsWith: 'PROMO-', mode: 'insensitive' } },
          { code: { startsWith: 'SAVE10TEST', mode: 'insensitive' } },
        ],
      },
    ],
  };
}

async function runTestDataCleanup(prisma, { apply = false, backupFile = null } = {}) {
  const userWhere = buildUserTestWhere();
  const enquiryWhere = buildEnquiryTestWhere();
  const couponWhere = buildCouponTestWhere();

  const [testUsers, testEnquiries, testCoupons, testOrders, testCollections, testCategories, testProducts, testNotifications, testAuditLogs] =
    await Promise.all([
      prisma.user.findMany({ where: userWhere, select: { id: true, role: true } }),
      prisma.enquiry.findMany({ where: enquiryWhere, select: { id: true } }),
      prisma.coupon.findMany({ where: couponWhere, select: { id: true } }),
      prisma.order.findMany({
        where: {
          AND: [
            { orderNumber: { notIn: PROTECTED_ORDER_NUMBERS } },
            {
              OR: [
                { isTestOrder: true },
                { orderNumber: { startsWith: 'zz-test-', mode: 'insensitive' } },
              ],
            },
          ],
        },
        select: { id: true, orderNumber: true },
      }),
      prisma.collection.findMany({
        where: {
          OR: [
            { slug: { startsWith: 'test-col-', mode: 'insensitive' } },
            { slug: { startsWith: 'zz-test-', mode: 'insensitive' } },
          ],
        },
        select: { id: true },
      }),
      prisma.category.findMany({
        where: {
          OR: [
            { slug: { startsWith: 'test-cat-', mode: 'insensitive' } },
            { slug: { startsWith: 'zz-test-', mode: 'insensitive' } },
            { name: 'Heritage Temple Bangles' },
            { name: { startsWith: 'Test Category', mode: 'insensitive' } },
            { name: { startsWith: 'Conc Cat', mode: 'insensitive' } },
            { name: { startsWith: 'Inv Cat ', mode: 'insensitive' } },
            { name: { startsWith: 'Variants Cat ', mode: 'insensitive' } },
            { name: { startsWith: 'Integration Test', mode: 'insensitive' } },
          ],
          products: { none: {} },
        },
        select: { id: true },
      }),
      prisma.product.findMany({
        where: {
          slug: { not: 'nava-1-rupee-upi-trial-bangle' },
          OR: [
            { slug: { startsWith: 'zz-test-', mode: 'insensitive' } },
            { slug: { startsWith: 'test-prod-', mode: 'insensitive' } },
          ],
        },
        select: { id: true },
      }),
      prisma.adminNotification.findMany({
        where: {
          OR: [
            { isTest: true },
            { title: { contains: 'zz-test-', mode: 'insensitive' } },
          ],
        },
        select: { id: true },
      }),
      prisma.auditLog.findMany({
        where: {
          OR: [
            { entityId: 'sec8-pii-check' },
            { entityId: { startsWith: 'zz-test-', mode: 'insensitive' } },
            { entityId: { startsWith: 'NAV-ZZ5-', mode: 'insensitive' } },
            { entityId: { startsWith: 'noise-', mode: 'insensitive' } },
            { entity: 'PRODUCT_REVIEW' },
          ],
        },
        select: { id: true, entity: true, entityId: true, newValues: true },
      }),
    ]);

  const filteredAuditLogs = testAuditLogs.filter((a) => {
    if (a.entity !== 'PRODUCT_REVIEW') return true;
    const nv = a.newValues && typeof a.newValues === 'object' ? a.newValues : {};
    const title = String(nv.title || '');
    const reviewerName = String(nv.reviewerName || '');
    return (
      nv.isTest === true ||
      /^zz-test-/i.test(title) ||
      /^zz-test-/i.test(reviewerName) ||
      /^Phase\s+\d+\s+Photo Fit Check/i.test(title)
    );
  });

  const userIds = testUsers.map((u) => u.id);
  const enquiryIds = testEnquiries.map((e) => e.id);
  const couponIds = testCoupons.map((c) => c.id);
  const orderIds = testOrders.map((o) => o.id);
  const orderNumbers = testOrders.map((o) => o.orderNumber).filter(Boolean);
  const collectionIds = testCollections.map((c) => c.id);
  const categoryIds = testCategories.map((c) => c.id);
  const productIds = testProducts.map((p) => p.id);
  const notificationIds = testNotifications.map((n) => n.id);
  const auditIds = filteredAuditLogs.map((a) => a.id);

  const summary = {
    mode: apply ? 'APPLY' : 'DRY_RUN',
    users: userIds.length,
    enquiries: enquiryIds.length,
    coupons: couponIds.length,
    orders: orderIds.length,
    collections: collectionIds.length,
    categories: categoryIds.length,
    products: productIds.length,
    notifications: notificationIds.length,
    auditLogs: auditIds.length,
  };

  if (!apply) {
    return summary;
  }

  await prisma.$transaction(
    async (tx) => {
      if (notificationIds.length > 0) {
        await tx.adminNotification.deleteMany({ where: { id: { in: notificationIds } } });
      }

      if (orderIds.length > 0) {
        await tx.returnItem.deleteMany({ where: { returnRequest: { orderId: { in: orderIds } } } });
        await tx.returnRequest.deleteMany({ where: { orderId: { in: orderIds } } });
        await tx.refund.deleteMany({ where: { orderId: { in: orderIds } } });
        await tx.orderDocument.deleteMany({ where: { orderId: { in: orderIds }, parentDocumentId: { not: null } } });
        await tx.orderDocument.deleteMany({ where: { orderId: { in: orderIds } } });
        await tx.paymentAttempt.deleteMany({ where: { payment: { orderId: { in: orderIds } } } });
        await tx.payment.deleteMany({ where: { orderId: { in: orderIds } } });
        await tx.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
        await tx.inventoryReservationItem.deleteMany({
          where: { reservation: { orderId: { in: orderIds } } },
        });
        await tx.inventoryReservation.deleteMany({ where: { orderId: { in: orderIds } } });
        if (orderNumbers.length > 0) {
          await tx.walletLedger.deleteMany({ where: { orderReference: { in: orderNumbers } } });
        }
        await tx.quote.updateMany({
          where: { acceptedOrderId: { in: orderIds } },
          data: { acceptedOrderId: null },
        });
        await tx.notificationDelivery.deleteMany({
          where: {
            OR: [
              { orderId: { in: orderIds } },
              ...(orderNumbers.length > 0 ? [{ orderNumber: { in: orderNumbers } }] : []),
            ],
          },
        });
        await tx.adminNotification.deleteMany({
          where: {
            OR: [
              ...orderNumbers.map((n) => ({ eventKey: { contains: n } })),
              ...orderIds.map((id) => ({ eventKey: { contains: id } })),
              ...orderIds.map((id) => ({ linkUrl: { contains: id } })),
            ],
          },
        });
        await tx.order.deleteMany({ where: { id: { in: orderIds } } });
      }

      if (enquiryIds.length > 0) {
        await tx.quoteItem.deleteMany({ where: { quote: { enquiryId: { in: enquiryIds } } } });
        await tx.quote.deleteMany({ where: { enquiryId: { in: enquiryIds } } });
        await tx.sareeUpload.deleteMany({ where: { enquiryId: { in: enquiryIds } } });
        await tx.enquiry.deleteMany({ where: { id: { in: enquiryIds } } });
      }

      if (couponIds.length > 0) {
        await tx.order.updateMany({
          where: { couponId: { in: couponIds } },
          data: { couponId: null },
        });
        await tx.coupon.deleteMany({ where: { id: { in: couponIds } } });
      }

      if (collectionIds.length > 0) {
        await tx.collectionProduct.deleteMany({ where: { collectionId: { in: collectionIds } } });
        await tx.collection.deleteMany({ where: { id: { in: collectionIds } } });
      }

      if (productIds.length > 0) {
        await tx.collectionProduct.deleteMany({ where: { productId: { in: productIds } } });
        await tx.slugRedirect.deleteMany({ where: { productId: { in: productIds } } });
        await tx.productImage.deleteMany({ where: { productId: { in: productIds } } });
        const variants = await tx.productVariant.findMany({
          where: { productId: { in: productIds } },
          select: { id: true },
        });
        const vIds = variants.map((v) => v.id);
        if (vIds.length > 0) {
          await tx.cartItem.deleteMany({ where: { variantId: { in: vIds } } });
          await tx.inventoryReservationItem.deleteMany({ where: { variantId: { in: vIds } } });
          await tx.inventoryItem.deleteMany({ where: { variantId: { in: vIds } } });
          await tx.productVariant.deleteMany({ where: { id: { in: vIds } } });
        }
        await tx.product.deleteMany({ where: { id: { in: productIds } } });
      }

      if (categoryIds.length > 0) {
        await tx.category.updateMany({
          where: { parentId: { in: categoryIds } },
          data: { parentId: null },
        });
        await tx.category.deleteMany({ where: { id: { in: categoryIds } } });
      }

      if (userIds.length > 0) {
        await tx.enquiry.updateMany({
          where: { assignedToUserId: { in: userIds } },
          data: { assignedToUserId: null },
        });
        await tx.auditLog.updateMany({
          where: { userId: { in: userIds } },
          data: { userId: null },
        });
        await tx.adminSession.deleteMany({ where: { userId: { in: userIds } } });
        await tx.customerSession.deleteMany({ where: { userId: { in: userIds } } });
        await tx.passwordResetToken.deleteMany({ where: { userId: { in: userIds } } });
        await tx.customerAddress.deleteMany({ where: { userId: { in: userIds } } });
        await tx.walletLedger.deleteMany({ where: { userId: { in: userIds } } });
        const carts = await tx.cart.findMany({
          where: { userId: { in: userIds } },
          select: { id: true },
        });
        if (carts.length > 0) {
          await tx.cartItem.deleteMany({ where: { cartId: { in: carts.map((c) => c.id) } } });
          await tx.cart.deleteMany({ where: { id: { in: carts.map((c) => c.id) } } });
        }
        await tx.user.deleteMany({ where: { id: { in: userIds } } });
      }

      if (auditIds.length > 0) {
        await tx.auditLog.deleteMany({ where: { id: { in: auditIds } } });
      }

      await tx.auditLog.create({
        data: {
          action: 'TEST_DATA_CLEANUP',
          entity: 'SYSTEM',
          entityId: 'nava_gateb_test',
          newValues: {
            backupFile: backupFile ? path.basename(backupFile) : 'playwright-teardown',
            deleted: summary,
          },
        },
      });
    },
    { timeout: 60000 }
  );

  return summary;
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const backupIdx = args.indexOf('--backup');
  const explicitBackup = backupIdx !== -1 ? args[backupIdx + 1] : undefined;

  const env = loadEnvTest();
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = env.DIRECT_URL || env.DATABASE_URL;
  }

  const guard = verifyTestDatabaseSafeguards();
  console.log(`[PASS] Test DB Guard Verified: "${guard.database}" on "${guard.host}".`);

  let backupInfo = null;
  if (apply) {
    backupInfo = findFreshBackup(explicitBackup);
    if (!backupInfo) {
      console.error(
        '[REFUSED] --apply requires a non-empty database backup created within the last 60 minutes.\n' +
          'Run `node scripts/backup-database.js` first, then re-run `node scripts/cleanup-test-data.js --apply`.'
      );
      process.exit(1);
    }
    console.log(
      `[PASS] Fresh backup verified: ${backupInfo.path} (${Math.round(backupInfo.size / 1024)} KB)`
    );
  } else {
    console.log('[DRY-RUN] Inspecting removable test data (pass --apply after backup to commit).');
  }

  const prisma = new PrismaClient({
    datasources: { db: { url: env.DIRECT_URL || process.env.DATABASE_URL } },
  });

  try {
    const summary = await runTestDataCleanup(prisma, {
      apply,
      backupFile: backupInfo ? backupInfo.path : null,
    });
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[CLEANUP FAILED]', err);
    process.exit(1);
  });
}

module.exports = { runTestDataCleanup };
