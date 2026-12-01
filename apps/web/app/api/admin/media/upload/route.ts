import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { ValidationError } from '@nava/shared';
import { verifyAdminSession } from '@/lib/auth';
import { revalidateCatalogPaths } from '@/lib/catalog-revalidate';
import {
  getImageStorageAdapter,
  processAndValidateImage,
  StorageNotConfiguredError,
  StorageOperationError,
} from '@/lib/image-storage';

const ALLOWED_ROLES = new Set(['SUPER_ADMIN', 'STORE_MANAGER', 'CATALOG_EDITOR']);

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Permission denied: please sign in to upload media.' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.has(session.role)) {
    return NextResponse.json(
      { error: 'Permission denied: your role cannot upload or edit catalogue media.' },
      { status: 403 }
    );
  }

  try {
    const adapter = getImageStorageAdapter();
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: 'File too large or malformed upload payload. Maximum image size is 8 MB.' },
        { status: 400 }
      );
    }

    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Missing image file in form field "file".' }, { status: 400 });
    }

    const productId = formData.get('productId')?.toString().trim() || null;
    const replaceImageId = formData.get('replaceImageId')?.toString().trim() || null;
    const altText = formData.get('altText')?.toString().trim() || null;
    const isPrimary = formData.get('isPrimary')?.toString() === 'true';

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const processed = await processAndValidateImage(buffer, file.type);
    const stored = await adapter.uploadProcessed(processed);

    let imageRecord = null;
    if (replaceImageId) {
      const existingImg = await prisma.productImage.findUnique({ where: { id: replaceImageId } });
      if (!existingImg) {
        return NextResponse.json({ error: 'Original image to replace not found.' }, { status: 404 });
      }
      if (existingImg.publicId) {
        await adapter.deleteByKeyPrefix(existingImg.publicId).catch(() => undefined);
      }
      imageRecord = await prisma.productImage.update({
        where: { id: replaceImageId },
        data: {
          url: stored.url,
          publicId: stored.keyPrefix,
          width: stored.width,
          height: stored.height,
          ...(altText !== null ? { altText } : {}),
        },
      });
      const prod = await prisma.product.findUnique({
        where: { id: existingImg.productId },
        select: { slug: true },
      });
      revalidateCatalogPaths([prod?.slug]);
    } else if (productId) {
      const existingCount = await prisma.productImage.count({ where: { productId } });
      const makePrimary = isPrimary || existingCount === 0;
      if (makePrimary) {
        await prisma.productImage.updateMany({
          where: { productId },
          data: { isPrimary: false },
        });
      }
      imageRecord = await prisma.productImage.create({
        data: {
          productId,
          url: stored.url,
          publicId: stored.keyPrefix,
          altText,
          width: stored.width,
          height: stored.height,
          displayOrder: existingCount,
          isPrimary: makePrimary,
        },
      });
      const prod = await prisma.product.findUnique({ where: { id: productId }, select: { slug: true } });
      revalidateCatalogPaths([prod?.slug]);
    }

    return NextResponse.json(
      {
        success: true,
        image: {
          id: imageRecord?.id ?? null,
          url: stored.url,
          cardUrl: stored.cardUrl,
          thumbUrl: stored.thumbUrl,
          publicId: stored.keyPrefix,
          width: stored.width,
          height: stored.height,
          altText,
          isPrimary: imageRecord?.isPrimary ?? isPrimary,
          adapter: stored.adapter,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ error: 'Storage not configured.' }, { status: 503 });
    }
    if (error instanceof StorageOperationError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.httpStatus });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('[ADMIN MEDIA UPLOAD ERROR]', {
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
    return NextResponse.json(
      { error: 'Image-processing failure or storage error while saving photo.' },
      { status: 500 }
    );
  }
}
