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
  const images = await prisma.productImage.findMany({
    include: {
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
        }
      }
    },
    orderBy: { displayOrder: 'asc' }
  });

  console.log(`TOTAL_PRODUCT_IMAGES: ${images.length}`);
  for (const img of images) {
    console.log(JSON.stringify({
      id: img.id,
      productId: img.productId,
      productName: img.product?.name,
      productSlug: img.product?.slug,
      url: img.url,
      altText: img.altText,
      isPrimary: img.isPrimary,
      displayOrder: img.displayOrder
    }, null, 2));
  }

  const collections = await prisma.collection.findMany({
    select: { id: true, name: true, slug: true, coverImageUrl: true }
  });
  console.log('\nCOLLECTIONS:');
  for (const c of collections) {
    console.log(JSON.stringify(c, null, 2));
  }

  await prisma.$disconnect();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
