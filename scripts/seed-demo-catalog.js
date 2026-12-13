/**
 * NAVA CREATIONS — DEMO CATALOG SEED RUNNER
 * 
 * Safely seeds the isolated PostgreSQL test database with demo categories,
 * collections, products, and Indian bangle sizes (2.2, 2.4, 2.6, 2.8) with 50 units stock.
 * 
 * Target: nava_gateb_test (via .env.test ONLY).
 * NEVER logs credentials or passwords.
 */

const { PrismaClient } = require('../packages/db/node_modules/@prisma/client');
const { loadEnvTest, verifyTestDatabaseSafeguards } = require('./test-db-guard');

if (process.env.NODE_ENV === 'production' && process.env.APP_ENV !== 'test') {
  throw new Error('Refusing to run seed-demo-catalog.js in production environment.');
}

const DEMO_CATEGORIES = [
  {
    id: 'cat-bridal',
    name: 'Bridal',
    slug: 'bridal',
    description: 'Regal bridal chuda, kadas, and complete wedding accessory ensembles handcrafted in Bengaluru.',
    isActive: true,
  },
  {
    id: 'cat-handmade',
    name: 'Handmade',
    slug: 'handmade',
    description: 'Artisanal handcrafted glass, velvet, kemp, and thread bangles made with heritage devotion.',
    isActive: true,
  },
  {
    id: 'cat-bangles',
    name: 'Handmade Bangles',
    slug: 'handmade-bangles',
    description: 'Artisanal handcrafted glass, velvet, and thread bangles made in Bengaluru.',
    isActive: true,
  },
  {
    id: 'cat-bridal-jewellery',
    name: 'Bridal Sets',
    slug: 'bridal-jewellery',
    description: 'Exquisite bridal chuda ensembles and complete wedding sets.',
    isActive: true,
  },
  {
    id: 'cat-gifts',
    name: 'Return Gifts',
    slug: 'return-gifts',
    description: 'Curated gift hampers and boxed bangle sets for weddings and festive ceremonies.',
    isActive: true,
  },
  {
    id: 'cat-hair',
    name: 'Hair Accessories',
    slug: 'hair-accessories',
    description: 'Floral pins, pearl jadas, and statement bridal hair ornaments.',
    isActive: true,
  },
];

const DEMO_COLLECTIONS = [
  {
    id: 'col-kundan-artistry',
    name: 'Kundan Artistry',
    slug: 'kundan-artistry',
    description: 'Traditional Jadau and Kundan stonework set in 22K antique gold finish.',
    status: 'PUBLISHED',
    displayOrder: 1,
  },
  {
    id: 'col-bridal-2026',
    name: 'Bridal Edit 2026',
    slug: 'bridal-edit-2026',
    description: 'Curated royal bridal bangles, Kundan kadas, and statement heirloom accessories for the 2026 wedding season.',
    status: 'PUBLISHED',
    displayOrder: 2,
  },
  {
    id: 'col-bestsellers',
    name: 'Bengaluru Bestsellers',
    slug: 'bestsellers',
    description: 'Most loved handmade bangles and Kundan pieces by our Bengaluru clientele.',
    status: 'PUBLISHED',
    displayOrder: 3,
  },
  {
    id: 'col-return-gifts',
    name: 'Festive Return Gifts',
    slug: 'festive-return-gifts',
    description: 'Bulk return gift boxes and favours for weddings, housewarmings, and poojas.',
    status: 'PUBLISHED',
    displayOrder: 4,
  },
];

const DEMO_PRODUCTS = [
  {
    id: 'demo-prod-ruby-jadau-chuda',
    name: 'Ruby Jadau Bridal Chuda Set',
    slug: 'ruby-jadau-bridal-chuda',
    description: 'Exquisite bridal chuda set handcrafted with rich ruby-red cabochons and precision Jadau Kundan stonework. Complete with ceremonial kadas and matching minakari spacers.',
    sku: 'NAV-DEMO-RBY-001',
    pricePaise: 399900,
    compareAtPricePaise: 499900,
    categoryId: 'cat-bridal',
    isFeatured: true,
    images: [
      { id: 'demo-img-rby-1', url: '/branding/sample-chuda-1.jpg', isPrimary: true, displayOrder: 1 },
      { id: 'demo-img-rby-2', url: '/branding/sample-chuda-2.jpg', isPrimary: false, displayOrder: 2 },
    ],
    collections: ['col-bridal-2026', 'col-kundan-artistry', 'col-bestsellers'],
    variants: [
      { id: 'demo-var-rby-22', sku: 'NAV-DEMO-RBY-22', title: 'Size 2.2 (54.0 mm)', size: '2.2', colour: 'Deep Crimson & Antique Gold', pricePaise: 399900, mrpPaise: 499900, stock: 50 },
      { id: 'demo-var-rby-24', sku: 'NAV-DEMO-RBY-24', title: 'Size 2.4 (57.2 mm)', size: '2.4', colour: 'Deep Crimson & Antique Gold', pricePaise: 399900, mrpPaise: 499900, stock: 50 },
      { id: 'demo-var-rby-26', sku: 'NAV-DEMO-RBY-26', title: 'Size 2.6 (60.3 mm)', size: '2.6', colour: 'Deep Crimson & Antique Gold', pricePaise: 399900, mrpPaise: 499900, stock: 50 },
      { id: 'demo-var-rby-28', sku: 'NAV-DEMO-RBY-28', title: 'Size 2.8 (63.5 mm)', size: '2.8', colour: 'Deep Crimson & Antique Gold', pricePaise: 399900, mrpPaise: 499900, stock: 50 },
    ],
  },
  {
    id: 'demo-prod-antique-gold-kundan',
    name: 'Antique Gold Kundan Bangles',
    slug: 'antique-gold-kundan-bangles',
    description: 'Timeless pair of antique gold-plated bangles embellished with handset uncut Kundan stones and floral filigree openable clasps.',
    sku: 'NAV-DEMO-GLD-002',
    pricePaise: 249900,
    compareAtPricePaise: 329900,
    categoryId: 'cat-handmade',
    isFeatured: true,
    images: [
      { id: 'demo-img-gld-1', url: '/branding/sample-kada-1.jpg', isPrimary: true, displayOrder: 1 },
    ],
    collections: ['col-kundan-artistry', 'col-bestsellers'],
    variants: [
      { id: 'demo-var-gld-22', sku: 'NAV-DEMO-GLD-22', title: 'Size 2.2 (54.0 mm)', size: '2.2', colour: 'Antique Matte Gold', pricePaise: 249900, mrpPaise: 329900, stock: 50 },
      { id: 'demo-var-gld-24', sku: 'NAV-DEMO-GLD-24', title: 'Size 2.4 (57.2 mm)', size: '2.4', colour: 'Antique Matte Gold', pricePaise: 249900, mrpPaise: 329900, stock: 50 },
      { id: 'demo-var-gld-26', sku: 'NAV-DEMO-GLD-26', title: 'Size 2.6 (60.3 mm)', size: '2.6', colour: 'Antique Matte Gold', pricePaise: 249900, mrpPaise: 329900, stock: 50 },
      { id: 'demo-var-gld-28', sku: 'NAV-DEMO-GLD-28', title: 'Size 2.8 (63.5 mm)', size: '2.8', colour: 'Antique Matte Gold', pricePaise: 249900, mrpPaise: 329900, stock: 50 },
    ],
  },
  {
    id: 'demo-prod-classic-kemp-set',
    name: 'Classic Kemp Set',
    slug: 'classic-kemp-set',
    description: 'South Indian temple heritage bangle ensemble studded with deep crimson kemp stones, freshwater pearl drops, and 22K antique matte finish.',
    sku: 'NAV-DEMO-KMP-003',
    pricePaise: 189900,
    compareAtPricePaise: 249900,
    categoryId: 'cat-handmade',
    isFeatured: true,
    images: [
      { id: 'demo-img-kmp-1', url: '/branding/sample-silk-1.jpg', isPrimary: true, displayOrder: 1 },
    ],
    collections: ['col-bridal-2026', 'col-bestsellers'],
    variants: [
      { id: 'demo-var-kmp-22', sku: 'NAV-DEMO-KMP-22', title: 'Size 2.2 (54.0 mm)', size: '2.2', colour: 'Temple Ruby Red & Gold', pricePaise: 189900, mrpPaise: 249900, stock: 50 },
      { id: 'demo-var-kmp-24', sku: 'NAV-DEMO-KMP-24', title: 'Size 2.4 (57.2 mm)', size: '2.4', colour: 'Temple Ruby Red & Gold', pricePaise: 189900, mrpPaise: 249900, stock: 50 },
      { id: 'demo-var-kmp-26', sku: 'NAV-DEMO-KMP-26', title: 'Size 2.6 (60.3 mm)', size: '2.6', colour: 'Temple Ruby Red & Gold', pricePaise: 189900, mrpPaise: 249900, stock: 50 },
      { id: 'demo-var-kmp-28', sku: 'NAV-DEMO-KMP-28', title: 'Size 2.8 (63.5 mm)', size: '2.8', colour: 'Temple Ruby Red & Gold', pricePaise: 189900, mrpPaise: 249900, stock: 50 },
    ],
  },
  {
    id: 'demo-prod-regal-meenakari-kada',
    name: 'Regal Meenakari Bridal Kada',
    slug: 'regal-meenakari-bridal-kada',
    description: 'Statement royal bridal kada featuring intricate peacock meenakari enamelling on the inner band and uncut polki stones on the outer bezel.',
    sku: 'NAV-DEMO-MNK-004',
    pricePaise: 299900,
    compareAtPricePaise: 379900,
    categoryId: 'cat-bridal',
    isFeatured: true,
    images: [
      { id: 'demo-img-mnk-1', url: '/branding/sample-chuda-2.jpg', isPrimary: true, displayOrder: 1 },
    ],
    collections: ['col-bridal-2026', 'col-kundan-artistry'],
    variants: [
      { id: 'demo-var-mnk-22', sku: 'NAV-DEMO-MNK-22', title: 'Size 2.2 (54.0 mm)', size: '2.2', colour: 'Peacock Blue & Gold Enamel', pricePaise: 299900, mrpPaise: 379900, stock: 50 },
      { id: 'demo-var-mnk-24', sku: 'NAV-DEMO-MNK-24', title: 'Size 2.4 (57.2 mm)', size: '2.4', colour: 'Peacock Blue & Gold Enamel', pricePaise: 299900, mrpPaise: 379900, stock: 50 },
      { id: 'demo-var-mnk-26', sku: 'NAV-DEMO-MNK-26', title: 'Size 2.6 (60.3 mm)', size: '2.6', colour: 'Peacock Blue & Gold Enamel', pricePaise: 299900, mrpPaise: 379900, stock: 50 },
      { id: 'demo-var-mnk-28', sku: 'NAV-DEMO-MNK-28', title: 'Size 2.8 (63.5 mm)', size: '2.8', colour: 'Peacock Blue & Gold Enamel', pricePaise: 299900, mrpPaise: 379900, stock: 50 },
    ],
  },
  {
    id: 'demo-prod-1-rupee-upi-trial-bangle',
    name: 'NAVA ₹1 Live UPI Verification Bangle',
    slug: 'nava-1-rupee-upi-trial-bangle',
    status: 'DRAFT',
    description: 'Live ₹1 (100 paise) UPI payment verification bangle. Zero delivery fee. Instant order confirmation test SKU.',
    sku: 'NAV-DEMO-UPI-001',
    pricePaise: 100,
    compareAtPricePaise: 50000,
    categoryId: 'cat-handmade',
    isFeatured: true,
    images: [
      { id: 'demo-img-upi-1', url: '/branding/sample-kada-1.jpg', isPrimary: true, displayOrder: 1 },
    ],
    collections: ['col-bestsellers', 'col-bridal-2026', 'col-kundan-artistry'],
    variants: [
      { id: 'demo-var-trial-22', sku: 'NAV-TRIAL-22', title: 'Size 2.2 (54.0 mm)', size: '2.2', colour: 'Trial Polished Gold', pricePaise: 100, mrpPaise: 50000, stock: 500 },
      { id: 'demo-var-trial-24', sku: 'NAV-TRIAL-24', title: 'Size 2.4 (57.2 mm)', size: '2.4', colour: 'Trial Polished Gold', pricePaise: 100, mrpPaise: 50000, stock: 500 },
      { id: 'demo-var-trial-26', sku: 'NAV-TRIAL-26', title: 'Size 2.6 (60.3 mm)', size: '2.6', colour: 'Trial Polished Gold', pricePaise: 100, mrpPaise: 50000, stock: 500 },
      { id: 'demo-var-trial-28', sku: 'NAV-TRIAL-28', title: 'Size 2.8 (63.5 mm)', size: '2.8', colour: 'Trial Polished Gold', pricePaise: 100, mrpPaise: 50000, stock: 500 },
    ],
  },
  {
    id: 'demo-prod-jaipuri-meenakari-kada',
    name: 'Jaipuri Meenakari Gold-Plated Kada Pair',
    slug: 'jaipuri-meenakari-gold-plated-kada-pair',
    description: 'Regal Jaipuri handcrafted kada pair in 22K antique gold finish with intricate Meenakari floral motifs and royal green cabochons.',
    sku: 'NAV-DEMO-JPR-005',
    pricePaise: 249900,
    compareAtPricePaise: 349900,
    categoryId: 'cat-handmade',
    isFeatured: true,
    images: [
      { id: 'demo-img-jpr-1', url: '/branding/sample-kada-1.jpg', isPrimary: true, displayOrder: 1 },
    ],
    collections: ['col-kundan-artistry', 'col-bestsellers'],
    variants: [
      { id: 'demo-var-jpr-22', sku: 'NAV-JPR-22', title: 'Size 2.2 (54.0 mm)', size: '2.2', colour: 'Jaipuri Emerald & Gold', pricePaise: 249900, mrpPaise: 349900, stock: 50 },
      { id: 'demo-var-jpr-24', sku: 'NAV-JPR-24', title: 'Size 2.4 (57.2 mm)', size: '2.4', colour: 'Jaipuri Emerald & Gold', pricePaise: 249900, mrpPaise: 349900, stock: 50 },
      { id: 'demo-var-jpr-26', sku: 'NAV-JPR-26', title: 'Size 2.6 (60.3 mm)', size: '2.6', colour: 'Jaipuri Emerald & Gold', pricePaise: 249900, mrpPaise: 349900, stock: 50 },
      { id: 'demo-var-jpr-28', sku: 'NAV-JPR-28', title: 'Size 2.8 (63.5 mm)', size: '2.8', colour: 'Jaipuri Emerald & Gold', pricePaise: 249900, mrpPaise: 349900, stock: 50 },
    ],
  },
  {
    id: 'demo-prod-mysore-silk-thread-stack',
    name: 'Mysore Silk Thread Festive Bangle Stack',
    slug: 'mysore-silk-thread-festive-bangle-stack',
    description: 'Handcrafted 24-piece Mysore silk thread bangle stack adorned with antique pearl ghungroos and crystal border trims.',
    sku: 'NAV-DEMO-MYS-006',
    pricePaise: 129900,
    compareAtPricePaise: 189900,
    categoryId: 'cat-handmade',
    isFeatured: true,
    images: [
      { id: 'demo-img-mys-1', url: '/branding/sample-silk-1.jpg', isPrimary: true, displayOrder: 1 },
    ],
    collections: ['col-bestsellers', 'col-bridal-2026'],
    variants: [
      { id: 'demo-var-mys-22', sku: 'NAV-MYS-22', title: 'Size 2.2 (54.0 mm)', size: '2.2', colour: 'Festive Maroon & Rani Pink', pricePaise: 129900, mrpPaise: 189900, stock: 50 },
      { id: 'demo-var-mys-24', sku: 'NAV-MYS-24', title: 'Size 2.4 (57.2 mm)', size: '2.4', colour: 'Festive Maroon & Rani Pink', pricePaise: 129900, mrpPaise: 189900, stock: 50 },
      { id: 'demo-var-mys-26', sku: 'NAV-MYS-26', title: 'Size 2.6 (60.3 mm)', size: '2.6', colour: 'Festive Maroon & Rani Pink', pricePaise: 129900, mrpPaise: 189900, stock: 50 },
      { id: 'demo-var-mys-28', sku: 'NAV-MYS-28', title: 'Size 2.8 (63.5 mm)', size: '2.8', colour: 'Festive Maroon & Rani Pink', pricePaise: 129900, mrpPaise: 189900, stock: 50 },
    ],
  },
  {
    id: 'demo-prod-temple-nakshi-lakshmi-kangan',
    name: 'Temple Nakshi Lakshmi Bridal Kangan',
    slug: 'temple-nakshi-lakshmi-bridal-kangan',
    description: 'Heritage South Indian Nakshi bridal kangan featuring intricately carved Goddess Lakshmi motifs with ruby cabochons and temple gold polish.',
    sku: 'NAV-DEMO-LAK-007',
    pricePaise: 459900,
    compareAtPricePaise: 599900,
    categoryId: 'cat-bridal',
    isFeatured: true,
    images: [
      { id: 'demo-img-lak-1', url: '/branding/sample-chuda-1.jpg', isPrimary: true, displayOrder: 1 },
    ],
    collections: ['col-bridal-2026', 'col-kundan-artistry'],
    variants: [
      { id: 'demo-var-lak-22', sku: 'NAV-LAK-22', title: 'Size 2.2 (54.0 mm)', size: '2.2', colour: 'Temple Antique Gold & Ruby', pricePaise: 459900, mrpPaise: 599900, stock: 50 },
      { id: 'demo-var-lak-24', sku: 'NAV-LAK-24', title: 'Size 2.4 (57.2 mm)', size: '2.4', colour: 'Temple Antique Gold & Ruby', pricePaise: 459900, mrpPaise: 599900, stock: 50 },
      { id: 'demo-var-lak-26', sku: 'NAV-LAK-26', title: 'Size 2.6 (60.3 mm)', size: '2.6', colour: 'Temple Antique Gold & Ruby', pricePaise: 459900, mrpPaise: 599900, stock: 50 },
      { id: 'demo-var-lak-28', sku: 'NAV-LAK-28', title: 'Size 2.8 (63.5 mm)', size: '2.8', colour: 'Temple Antique Gold & Ruby', pricePaise: 459900, mrpPaise: 599900, stock: 50 },
    ],
  },
  {
    id: 'demo-prod-hyderabad-lac-mirror-chuda',
    name: 'Hyderabad Lac & Mirror Work Chuda Set',
    slug: 'hyderabad-lac-mirror-work-chuda-set',
    description: 'Authentic Hyderabadi hand-pressed lac chuda studded with sparkling hand-cut glass mirrors, gold zardosi beads, and royal pearl borders.',
    sku: 'NAV-DEMO-LAC-008',
    pricePaise: 319900,
    compareAtPricePaise: 429900,
    categoryId: 'cat-bridal',
    isFeatured: true,
    images: [
      { id: 'demo-img-lac-1', url: '/branding/sample-chuda-2.jpg', isPrimary: true, displayOrder: 1 },
    ],
    collections: ['col-bridal-2026', 'col-bestsellers'],
    variants: [
      { id: 'demo-var-lac-22', sku: 'NAV-LAC-22', title: 'Size 2.2 (54.0 mm)', size: '2.2', colour: 'Royal Crimson & Mirror Glass', pricePaise: 319900, mrpPaise: 429900, stock: 50 },
      { id: 'demo-var-lac-24', sku: 'NAV-LAC-24', title: 'Size 2.4 (57.2 mm)', size: '2.4', colour: 'Royal Crimson & Mirror Glass', pricePaise: 319900, mrpPaise: 429900, stock: 50 },
      { id: 'demo-var-lac-26', sku: 'NAV-LAC-26', title: 'Size 2.6 (60.3 mm)', size: '2.6', colour: 'Royal Crimson & Mirror Glass', pricePaise: 319900, mrpPaise: 429900, stock: 50 },
      { id: 'demo-var-lac-28', sku: 'NAV-LAC-28', title: 'Size 2.8 (63.5 mm)', size: '2.8', colour: 'Royal Crimson & Mirror Glass', pricePaise: 319900, mrpPaise: 429900, stock: 50 },
    ],
  },
];

async function seedDemoCatalog() {
  console.log('=============================================================');
  console.log('NAVA CREATIONS — POPULATING DEMO CATALOG');
  console.log('=============================================================');

  // Never allow ambient shell DATABASE_URL/DIRECT_URL to leak into seeding
  delete process.env.DATABASE_URL;
  delete process.env.DIRECT_URL;

  const guard = verifyTestDatabaseSafeguards();
  console.log(`[PASS] Guard verified: Target DB "${guard.database}" on "${guard.host}".`);

  const env = loadEnvTest();
  if (!env.DATABASE_URL || !env.DATABASE_URL.includes('/nava_gateb_test')) {
    throw new Error('SAFETY HALT: Guard-approved .env.test DATABASE_URL must point to nava_gateb_test.');
  }
  const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });

  try {
    // 0. Clean up any old duplicate or typo product records before seeding
    const typoProducts = await prisma.product.findMany({
      where: {
        OR: [
          { name: { contains: 'Hydrabad', mode: 'insensitive' } },
          { slug: { contains: 'hydrabad', mode: 'insensitive' } },
        ],
      },
    });
    const typoProdIds = typoProducts.map((p) => p.id);

    if (typoProdIds.length > 0) {
      const typoVariants = await prisma.productVariant.findMany({
        where: { productId: { in: typoProdIds } },
      });
      const typoVariantIds = typoVariants.map((v) => v.id);

      if (typoVariantIds.length > 0) {
        await prisma.inventoryItem.deleteMany({
          where: { variantId: { in: typoVariantIds } },
        });
        await prisma.productVariant.deleteMany({
          where: { id: { in: typoVariantIds } },
        });
      }

      await prisma.productImage.deleteMany({
        where: { productId: { in: typoProdIds } },
      });

      await prisma.collectionProduct.deleteMany({
        where: { productId: { in: typoProdIds } },
      });

      await prisma.product.deleteMany({
        where: { id: { in: typoProdIds } },
      });
    }

    // 1. Seed Categories
    console.log('\n[1/4] Seeding Categories ("Bridal", "Handmade", etc.)...');
    for (const cat of DEMO_CATEGORIES) {
      await prisma.category.upsert({
        where: { id: cat.id },
        update: { name: cat.name, slug: cat.slug, description: cat.description, isActive: cat.isActive },
        create: cat,
      });
    }
    console.log(`[PASS] Seeded ${DEMO_CATEGORIES.length} Categories.`);

    // 2. Seed Collections
    console.log('\n[2/4] Seeding Collections ("Kundan Artistry", "2026 Bridal Edit", etc.)...');
    for (const col of DEMO_COLLECTIONS) {
      await prisma.collection.upsert({
        where: { id: col.id },
        update: {
          name: col.name,
          slug: col.slug,
          description: col.description,
          status: col.status,
          displayOrder: col.displayOrder,
        },
        create: col,
      });
    }
    console.log(`[PASS] Seeded ${DEMO_COLLECTIONS.length} Collections.`);

    // 3. Seed Products, Images, Variants & Inventory
    console.log('\n[3/4] Seeding Products with Indian Bangle Sizes (2.2, 2.4, 2.6, 2.8) & 50 stock...');
    for (const prod of DEMO_PRODUCTS) {
      await prisma.product.upsert({
        where: { id: prod.id },
        update: {
          name: prod.name,
          slug: prod.slug,
          description: prod.description,
          sku: prod.sku,
          pricePaise: prod.pricePaise,
          compareAtPricePaise: prod.compareAtPricePaise,
          status: prod.status || 'PUBLISHED',
          isFeatured: prod.isFeatured,
          isAvailable: true,
          categoryId: prod.categoryId,
        },
        create: {
          id: prod.id,
          name: prod.name,
          slug: prod.slug,
          description: prod.description,
          sku: prod.sku,
          pricePaise: prod.pricePaise,
          compareAtPricePaise: prod.compareAtPricePaise,
          status: prod.status || 'PUBLISHED',
          isFeatured: prod.isFeatured,
          isAvailable: true,
          categoryId: prod.categoryId,
        },
      });

      // Images
      for (const img of prod.images) {
        await prisma.productImage.upsert({
          where: { id: img.id },
          update: { url: img.url, isPrimary: img.isPrimary, displayOrder: img.displayOrder },
          create: {
            id: img.id,
            productId: prod.id,
            url: img.url,
            isPrimary: img.isPrimary,
            displayOrder: img.displayOrder,
          },
        });
      }

      // Collections
      for (const colId of prod.collections) {
        await prisma.collectionProduct.upsert({
          where: { collectionId_productId: { collectionId: colId, productId: prod.id } },
          update: {},
          create: { collectionId: colId, productId: prod.id },
        });
      }

      // Variants & Inventory Stock (50 each)
      for (const v of prod.variants) {
        await prisma.productVariant.upsert({
          where: { id: v.id },
          update: {
            sku: v.sku,
            title: v.title,
            size: v.size,
            colour: v.colour,
            pricePaise: v.pricePaise,
            mrpPaise: v.mrpPaise,
            isActive: true,
          },
          create: {
            id: v.id,
            productId: prod.id,
            sku: v.sku,
            title: v.title,
            size: v.size,
            colour: v.colour,
            pricePaise: v.pricePaise,
            mrpPaise: v.mrpPaise,
            isActive: true,
          },
        });

        await prisma.inventoryItem.upsert({
          where: { variantId: v.id },
          update: { availableQty: v.stock, reservedQty: 0 },
          create: {
            variantId: v.id,
            availableQty: v.stock,
            reservedQty: 0,
            safetyStock: 0,
          },
        });
      }
    }
    console.log(`[PASS] Seeded ${DEMO_PRODUCTS.length} Demo Products with all 4 bangle sizes (2.2, 2.4, 2.6, 2.8) at 50 units stock.`);

    // 4. Ensure existing standard variants also have replenished stock for test reliability
    console.log('\n[4/5] Replenishing stock on standard test variants...');
    const testVariantIds = ['var-1-24', 'var-1-28', 'var-2-24', 'var-2-26'];
    for (const vid of testVariantIds) {
      const existing = await prisma.productVariant.findUnique({ where: { id: vid } });
      if (existing) {
        await prisma.inventoryItem.upsert({
          where: { variantId: vid },
          update: { availableQty: 50, reservedQty: 0 },
          create: { variantId: vid, availableQty: 50, reservedQty: 0, safetyStock: 0 },
        });
      }
    }
    // var-1-26 is specifically verified in cart validation tests to have an available stock limit of 8
    const existingVar126 = await prisma.productVariant.findUnique({ where: { id: 'var-1-26' } });
    if (existingVar126) {
      await prisma.inventoryItem.upsert({
        where: { variantId: 'var-1-26' },
        update: { availableQty: 8, reservedQty: 0 },
        create: { variantId: 'var-1-26', availableQty: 8, reservedQty: 0, safetyStock: 0 },
      });
    }

    // 5. Update Studio Settings for UPI Onboarding Approval, Shipping Thresholds & COD
    console.log('\n[5/5] Configuring Studio Settings (UPI Approval & COD)...');
    const existingSettings = await prisma.storeSetting.findUnique({ where: { key: 'studio_settings' } });
    let settingsObj = {};
    if (existingSettings && existingSettings.value) {
      try { settingsObj = JSON.parse(existingSettings.value); } catch {}
    }
    const updatedSettings = {
      ...settingsObj,
      isMerchantConfirmed: true,
      upiEnabled: true,
      bankTransferEnabled: true,
      codEnabled: true,
      codBlockedPincodes: [],
      codRiskPhones: [],
      codBlockCustomised: true,
      upiMode: 'STANDARD_VPA',
      merchantCategoryCode: '',
      upiVpa: 'nava.creations@bharatpe',
      merchantName: 'NAVA CREATIONS',
      freeShippingThresholdPaise: 199900,
      standardShippingFeePaise: 15000,
      updatedAt: new Date().toISOString(),
    };
    await prisma.storeSetting.upsert({
      where: { key: 'studio_settings' },
      update: { value: JSON.stringify(updatedSettings) },
      create: { key: 'studio_settings', value: JSON.stringify(updatedSettings) },
    });
    await prisma.storeSettings.deleteMany({});
    await prisma.storeSettings.create({
      data: {
        id: 'default-store-settings',
        supportPhone: '+91 72046 28513',
        upiVpa: 'nava.creations@bharatpe',
        merchantName: 'NAVA CREATIONS',
        codEnabled: true,
      },
    });
    await prisma.paymentConfigVersion.deleteMany({});
    console.log('[PASS] Studio settings configured with approved Merchant UPI & active COD.');

    console.log('\n=============================================================');
    console.log('DEMO CATALOG SEEDING COMPLETED SUCCESSFULLY');
    console.log('=============================================================');
  } finally {
    await prisma.$disconnect();
  }
}

seedDemoCatalog()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[FAIL] Seeding failed:', err);
    process.exit(1);
  });
