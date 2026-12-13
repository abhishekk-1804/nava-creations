'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircleIcon, CheckIcon, PlusIcon, TrashIcon } from '@/components/admin-icons';
import { uploadMediaFormData } from '@/lib/client-upload';

export interface ProductFormCategoryOption {
  id: string;
  name: string;
  slug: string;
}

export interface ProductFormCollectionOption {
  id: string;
  name: string;
  slug: string;
}

export interface ProductFormImage {
  id: string;
  url: string;
  altText: string | null;
  isPrimary: boolean;
}

export interface ProductFormVariant {
  id?: string;
  title: string;
  size: string;
  sku: string;
  priceRupees: string;
  stockStr: string;
  lowStockStr: string;
  weightGramsStr: string;
}

export interface ProductFormInitialData {
  id: string;
  name: string;
  slug: string;
  categoryId: string;
  collectionIds: string[];
  shortDescription: string;
  description: string;
  materialsFinish: string;
  highlights: string[];
  careInstructions: string;
  boxContents: string;
  occasionTags: string[];
  colourTags: string[];
  pricePaise: number;
  compareAtPricePaise: number | null;
  costPricePaise: number | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  isFeatured: boolean;
  isGenuineMrp: boolean;
  isMadeToOrder: boolean;
  leadTimeDays: number | null;
  isCustomisable: boolean;
  weightGrams: number | null;
  packageSize: string;
  giftEligible: boolean;
  bulkEligible: boolean;
  codEligibility: 'INHERIT' | 'ALLOWED' | 'BLOCKED';
  hideSoldOutSizes: boolean;
  publishAt: string;
  seoTitle: string;
  seoDescription: string;
  testLink?: string;
  images: ProductFormImage[];
  variants: Array<{
    id: string;
    title: string;
    size: string | null;
    sku: string;
    pricePaise: number;
    availableQty: number;
    lowStockThreshold: number | null;
    weightGrams: number | null;
  }>;
}

const STANDARD_BANGLE_SIZES = ['2.2', '2.4', '2.6', '2.8', '2.10', 'Free Size'] as const;

const PHOTO_ANGLE_CHECKLIST = [
  { key: 'front', label: 'Front', keywords: ['front', 'hero', 'main'] },
  { key: 'side', label: 'Side', keywords: ['side', 'profile', 'angle'] },
  { key: 'wrist', label: 'On Wrist', keywords: ['wrist', 'worn', 'hand', 'model'] },
  { key: 'packaging', label: 'Gift Box', keywords: ['box', 'pack', 'gift', 'velvet'] },
  { key: 'detail', label: 'Detail', keywords: ['detail', 'close', 'kundan', 'craft'] },
  { key: 'size', label: 'Size Ref', keywords: ['size', 'scale', 'chart', 'measure'] },
] as const;

const MAX_CLIENT_IMAGE_BYTES = 8 * 1024 * 1024;

function slugifyName(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

async function validateImageFileSignature(file: File): Promise<string | null> {
  if (file.size === 0) {
    return `"${file.name}" is empty.`;
  }
  if (file.size > MAX_CLIENT_IMAGE_BYTES) {
    return `"${file.name}" exceeds the 8 MB upload limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`;
  }
  if (file.type && file.type.toLowerCase().includes('svg')) {
    return 'SVG files are not permitted for product photos. Upload JPEG, PNG, WebP, or AVIF.';
  }

  const slice = await file.slice(0, 64).arrayBuffer();
  const bytes = new Uint8Array(slice);
  if (bytes.length < 4) return `"${file.name}" is too small or corrupted.`;

  const textHead = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes)
    .trimStart()
    .toLowerCase();
  if (textHead.startsWith('<svg') || (textHead.startsWith('<?xml') && textHead.includes('<svg'))) {
    return 'SVG files are not permitted for product photos. Upload JPEG, PNG, WebP, or AVIF.';
  }

  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isRiffWebp =
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes.length >= 12 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  const isAvif =
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    (textHead.includes('avif') || textHead.includes('avis'));

  if (!isJpeg && !isPng && !isRiffWebp && !isAvif) {
    return `"${file.name}" does not have a valid JPEG, PNG, WebP, or AVIF file header.`;
  }
  return null;
}

export function ProductForm({
  mode,
  categories,
  collections,
  initialProduct = null,
  actorRole = 'SUPER_ADMIN',
}: {
  mode: 'create' | 'edit';
  categories: ProductFormCategoryOption[];
  collections: ProductFormCollectionOption[];
  initialProduct?: ProductFormInitialData | null;
  actorRole?: string;
}) {
  const defaultCategoryId = initialProduct?.categoryId || categories[0]?.id || 'cat-bangles';
  const [savedProductId, setSavedProductId] = useState<string | null>(initialProduct?.id || null);

  // Basics
  const [name, setName] = useState(initialProduct?.name || '');
  const [slug, setSlug] = useState(initialProduct?.slug || '');
  const [slugLocked, setSlugLocked] = useState(Boolean(initialProduct?.slug));
  const [categoryId, setCategoryId] = useState(defaultCategoryId);
  const [collectionIds, setCollectionIds] = useState<string[]>(initialProduct?.collectionIds || []);
  const [shortDescription, setShortDescription] = useState(initialProduct?.shortDescription || '');
  const [description, setDescription] = useState(initialProduct?.description || '');
  const [materialsFinish, setMaterialsFinish] = useState(initialProduct?.materialsFinish || '');
  const [highlightsText, setHighlightsText] = useState((initialProduct?.highlights || []).join(', '));
  const [careInstructions, setCareInstructions] = useState(initialProduct?.careInstructions || '');
  const [boxContents, setBoxContents] = useState(initialProduct?.boxContents || '');
  const [tagsText, setTagsText] = useState((initialProduct?.occasionTags || []).join(', '));
  const [colourTagsText, setColourTagsText] = useState((initialProduct?.colourTags || []).join(', '));
  const [isFeatured, setIsFeatured] = useState(Boolean(initialProduct?.isFeatured));

  // Photos
  const [images, setImages] = useState<ProductFormImage[]>(initialProduct?.images || []);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  // Pricing
  const [priceRupees, setPriceRupees] = useState(
    initialProduct ? (initialProduct.pricePaise / 100).toString() : ''
  );
  const [mrpRupees, setMrpRupees] = useState(
    initialProduct?.compareAtPricePaise ? (initialProduct.compareAtPricePaise / 100).toString() : ''
  );
  const [isGenuineMrp, setIsGenuineMrp] = useState(Boolean(initialProduct?.isGenuineMrp));
  const [costRupees, setCostRupees] = useState(
    initialProduct?.costPricePaise != null ? (initialProduct.costPricePaise / 100).toString() : ''
  );

  // Variants & Sizes
  const initialVariants: ProductFormVariant[] =
    initialProduct && initialProduct.variants.length > 0
      ? initialProduct.variants.map((v) => ({
          id: v.id,
          title: v.title,
          size: v.size || 'Free Size',
          sku: v.sku,
          priceRupees: (v.pricePaise / 100).toString(),
          stockStr: String(v.availableQty ?? ''),
          lowStockStr: String(v.lowStockThreshold ?? 3),
          weightGramsStr: v.weightGrams != null ? String(v.weightGrams) : '',
        }))
      : [
          {
            title: 'Size 2.4',
            size: '2.4',
            sku: `NAV-BGL-${Math.random().toString(36).slice(2, 6).toUpperCase()}-24`,
            priceRupees: '',
            stockStr: '5',
            lowStockStr: '3',
            weightGramsStr: '',
          },
          {
            title: 'Size 2.6',
            size: '2.6',
            sku: `NAV-BGL-${Math.random().toString(36).slice(2, 6).toUpperCase()}-26`,
            priceRupees: '',
            stockStr: '5',
            lowStockStr: '3',
            weightGramsStr: '',
          },
        ];
  const [variants, setVariants] = useState<ProductFormVariant[]>(initialVariants);
  const [skuConflicts, setSkuConflicts] = useState<Record<string, string>>({});
  const [hideSoldOutSizes, setHideSoldOutSizes] = useState(Boolean(initialProduct?.hideSoldOutSizes));

  // Fulfilment & Policies
  const [isMadeToOrder, setIsMadeToOrder] = useState(Boolean(initialProduct?.isMadeToOrder));
  const [leadTimeDays, setLeadTimeDays] = useState(
    initialProduct?.leadTimeDays != null ? String(initialProduct.leadTimeDays) : '7'
  );
  const [isCustomisable, setIsCustomisable] = useState(Boolean(initialProduct?.isCustomisable));
  const [weightGrams, setWeightGrams] = useState(
    initialProduct?.weightGrams != null ? String(initialProduct.weightGrams) : ''
  );
  const [packageSize, setPackageSize] = useState(initialProduct?.packageSize || 'Single Velvet Box');
  const [giftEligible, setGiftEligible] = useState(
    initialProduct ? initialProduct.giftEligible !== false : true
  );
  const [bulkEligible, setBulkEligible] = useState(
    initialProduct ? initialProduct.bulkEligible !== false : true
  );
  const [codEligibility, setCodEligibility] = useState<'INHERIT' | 'ALLOWED' | 'BLOCKED'>(
    initialProduct?.codEligibility || 'INHERIT'
  );

  // SEO & Status
  const [seoTitle, setSeoTitle] = useState(initialProduct?.seoTitle || '');
  const [seoDescription, setSeoDescription] = useState(initialProduct?.seoDescription || '');
  const [status, setStatus] = useState<'DRAFT' | 'PUBLISHED' | 'ARCHIVED'>(
    initialProduct?.status || 'DRAFT'
  );
  const [publishAt, setPublishAt] = useState(initialProduct?.publishAt || '');

  // Accordion & Feedback
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [restoredDraftBanner, setRestoredDraftBanner] = useState(false);

  // Danger zone (edit mode SUPER_ADMIN)
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [linkCopiedMsg, setLinkCopiedMsg] = useState<string | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const advancedPanelRef = useRef<HTMLDivElement | null>(null);
  const slugInputRef = useRef<HTMLInputElement | null>(null);
  const leadTimeInputRef = useRef<HTMLInputElement | null>(null);
  const weightInputRef = useRef<HTMLInputElement | null>(null);
  const publishAtInputRef = useRef<HTMLInputElement | null>(null);
  const draftStorageKey = `nava_product_form_draft_${initialProduct?.id || mode}`;
  const isEdit = Boolean(savedProductId);

  const revealAdvancedField = (el: HTMLElement | null, message: string) => {
    setError(message);
    setAdvancedOpen(true);
    window.requestAnimationFrame(() => {
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
    });
  };

  // Auto-generate slug while creating unless user manually customized it
  const handleNameChange = (val: string) => {
    setName(val);
    setIsDirty(true);
    if (!slugLocked && mode === 'create' && !savedProductId) {
      setSlug(slugifyName(val));
    }
  };

  // Restore localStorage draft if present
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') return;
      if (typeof parsed.name === 'string' && parsed.name.trim()) setName(parsed.name);
      if (typeof parsed.slug === 'string') setSlug(parsed.slug);
      if (typeof parsed.priceRupees === 'string') setPriceRupees(parsed.priceRupees);
      if (typeof parsed.mrpRupees === 'string') setMrpRupees(parsed.mrpRupees);
      if (typeof parsed.description === 'string') setDescription(parsed.description);
      if (typeof parsed.shortDescription === 'string') setShortDescription(parsed.shortDescription);
      if (typeof parsed.seoTitle === 'string') setSeoTitle(parsed.seoTitle);
      if (typeof parsed.seoDescription === 'string') setSeoDescription(parsed.seoDescription);
      setRestoredDraftBanner(true);
      setIsDirty(true);
    } catch {
      // Ignore parse failures
    }
    // Run only once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Local draft autosave when dirty
  useEffect(() => {
    if (!isDirty) return;
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(
          draftStorageKey,
          JSON.stringify({
            name,
            slug,
            priceRupees,
            mrpRupees,
            shortDescription,
            description,
            seoTitle,
            seoDescription,
            updatedAt: Date.now(),
          })
        );
      } catch {
        // Ignore quota errors
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [
    isDirty,
    draftStorageKey,
    name,
    slug,
    priceRupees,
    mrpRupees,
    shortDescription,
    description,
    seoTitle,
    seoDescription,
  ]);

  // Unsaved-changes guard
  useEffect(() => {
    if (!isDirty || saving) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty, saving]);

  const clearLocalDraft = () => {
    try {
      window.localStorage.removeItem(draftStorageKey);
    } catch {
      // Ignore
    }
    setRestoredDraftBanner(false);
  };

  // Duplicate SKU validation (intra-form + live server check on blur)
  const intraFormDuplicateSkus = useMemo(() => {
    const counts = new Map<string, number>();
    for (const v of variants) {
      const s = v.sku.trim().toUpperCase();
      if (s) counts.set(s, (counts.get(s) || 0) + 1);
    }
    const dups = new Set<string>();
    for (const [k, c] of counts.entries()) {
      if (c > 1) dups.add(k);
    }
    return dups;
  }, [variants]);

  const checkRemoteSku = async (skuValue: string) => {
    const trimmed = skuValue.trim();
    if (!trimmed) return;
    try {
      const params = new URLSearchParams({ checkSku: trimmed });
      if (savedProductId) params.set('excludeProductId', savedProductId);
      const res = await fetch(`/api/admin/catalog/products?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setSkuConflicts((prev) => {
        const next = { ...prev };
        if (!data.available) {
          next[trimmed.toUpperCase()] = data.conflictProductName || 'another product';
        } else {
          delete next[trimmed.toUpperCase()];
        }
        return next;
      });
    } catch {
      // Non-fatal
    }
  };

  // Toggle bangle size chips
  const toggleSizeChip = (sizeLabel: string) => {
    setIsDirty(true);
    const existsIdx = variants.findIndex((v) => v.size === sizeLabel);
    if (existsIdx >= 0) {
      if (variants.length <= 1) {
        setError('Keep at least one bangle size before removing the last size.');
        return;
      }
      setVariants((prev) => prev.filter((_, i) => i !== existsIdx));
      return;
    }
    const skuRoot = (variants[0]?.sku.replace(/-[^-]+$/, '') || slug.toUpperCase() || 'NAV-BGL')
      .replace(/[^A-Z0-9-]/gi, '')
      .slice(0, 14)
      .toUpperCase();
    const suffix = sizeLabel.replace(/\./g, '').replace(/\s+/g, '').toUpperCase();
    setVariants((prev) => [
      ...prev,
      {
        title: sizeLabel === 'Free Size' ? 'Free Size' : `Size ${sizeLabel}`,
        size: sizeLabel,
        sku: `${skuRoot}-${suffix}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
        priceRupees: priceRupees || '',
        stockStr: '5',
        lowStockStr: '3',
        weightGramsStr: weightGrams || '',
      },
    ]);
  };

  // Angle checklist coverage
  const coveredAngles = useMemo(() => {
    const set = new Set<string>();
    const lowerAlts = images.map((im) => (im.altText || '').toLowerCase());
    PHOTO_ANGLE_CHECKLIST.forEach((angle, idx) => {
      const byKeyword = lowerAlts.some((alt) => angle.keywords.some((kw) => alt.includes(kw)));
      if (byKeyword || idx < images.length) {
        set.add(angle.key);
      }
    });
    return set;
  }, [images]);

  const numericPrice = parseFloat(priceRupees);
  const validPrice = Number.isFinite(numericPrice) && numericPrice > 0;
  const hasEmptySku = variants.some((v) => !v.sku.trim());
  const hasDuplicateSku =
    intraFormDuplicateSkus.size > 0 ||
    variants.some((v) => {
      const s = v.sku.trim().toUpperCase();
      return Boolean(s && skuConflicts[s]);
    });

  const publishBlockers = useMemo(() => {
    const list: string[] = [];
    if (images.length === 0) list.push('Upload at least 1 product photo');
    if (!validPrice) list.push('Set a selling price greater than ₹0');
    if (variants.length === 0 || hasEmptySku) list.push('Provide a SKU for each size');
    if (hasDuplicateSku) list.push('Resolve duplicate SKU conflict');
    return list;
  }, [images.length, validPrice, variants.length, hasEmptySku, hasDuplicateSku]);

  const buildPayload = (forcedStatus?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') => {
    const basePricePaise =
      Number.isFinite(parseFloat(priceRupees)) && parseFloat(priceRupees) >= 0
        ? Math.round(parseFloat(priceRupees) * 100)
        : 0;
    const mrpVal = mrpRupees.trim() ? parseFloat(mrpRupees) : NaN;
    const compareAtPricePaise =
      Number.isFinite(mrpVal) && mrpVal > 0 ? Math.round(mrpVal * 100) : null;
    const costVal = costRupees.trim() ? parseFloat(costRupees) : NaN;
    const costPricePaise =
      actorRole === 'SUPER_ADMIN' || actorRole === 'STORE_MANAGER'
        ? Number.isFinite(costVal) && costVal >= 0
          ? Math.round(costVal * 100)
          : null
        : undefined;

    const highlights = highlightsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const occasionTags = tagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const colourTags = colourTagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const parsedWeight = weightGrams.trim() ? parseInt(weightGrams, 10) : null;
    const parsedLead = isMadeToOrder && leadTimeDays.trim() ? parseInt(leadTimeDays, 10) : null;

    return {
      name: name.trim(),
      slug: slug.trim() || undefined,
      categoryId,
      collectionIds,
      shortDescription: shortDescription.trim() || null,
      description: description.trim() || '',
      materialsFinish: materialsFinish.trim() || null,
      highlights,
      careInstructions: careInstructions.trim() || null,
      boxContents: boxContents.trim() || null,
      occasionTags,
      colourTags,
      pricePaise: basePricePaise,
      compareAtPricePaise,
      ...(costPricePaise !== undefined ? { costPricePaise } : {}),
      status: forcedStatus || status,
      isFeatured,
      isGenuineMrp,
      isMadeToOrder,
      leadTimeDays: parsedLead,
      isCustomisable,
      weightGrams: Number.isFinite(parsedWeight) ? parsedWeight : null,
      packageSize: packageSize.trim() || null,
      giftEligible,
      bulkEligible,
      codEligibility,
      hideSoldOutSizes,
      publishAt: publishAt ? new Date(publishAt).toISOString() : null,
      seoTitle: seoTitle.trim() || null,
      seoDescription: seoDescription.trim() || null,
      variants: variants.map((v) => {
        const vPriceFloat = v.priceRupees.trim() ? parseFloat(v.priceRupees) : NaN;
        const vPricePaise =
          Number.isFinite(vPriceFloat) && vPriceFloat >= 0
            ? Math.round(vPriceFloat * 100)
            : basePricePaise;
        const stockNum = v.stockStr.trim() === '' ? 0 : Math.max(0, parseInt(v.stockStr, 10) || 0);
        const lowNum = v.lowStockStr.trim() === '' ? 3 : Math.max(0, parseInt(v.lowStockStr, 10) || 0);
        const wNum = v.weightGramsStr.trim() ? parseInt(v.weightGramsStr, 10) : parsedWeight;
        return {
          ...(v.id ? { id: v.id } : {}),
          sku: v.sku.trim(),
          title: v.title.trim() || `Size ${v.size}`,
          size: v.size,
          pricePaise: vPricePaise,
          mrpPaise: compareAtPricePaise && compareAtPricePaise > vPricePaise ? compareAtPricePaise : vPricePaise,
          initialStock: stockNum,
          availableQty: stockNum,
          lowStockThreshold: lowNum,
          weightGrams: wNum,
        };
      }),
    };
  };

  // Draft-first creation before photo upload when creating a new product
  const ensureDraftProductForUpload = async (): Promise<string | null> => {
    if (savedProductId) return savedProductId;
    if (!name.trim()) {
      setPhotoError('Enter a jewellery piece name first — then drop or choose photos (a draft saves automatically).');
      nameInputRef.current?.focus();
      return null;
    }

    const res = await fetch('/api/admin/catalog/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPayload('DRAFT')),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.product?.id) {
      throw new Error(data.error || 'Could not save draft before uploading photo.');
    }
    const createdId = String(data.product.id);
    setSavedProductId(createdId);
    if (data.product.slug) setSlug(data.product.slug);
    if (Array.isArray(data.product.variants)) {
      setVariants(
        data.product.variants.map((v: { id: string; title: string; size?: string | null; sku: string; pricePaise: number; availableStock?: number }) => ({
          id: v.id,
          title: v.title,
          size: v.size || 'Free Size',
          sku: v.sku,
          priceRupees: (v.pricePaise / 100).toString(),
          stockStr: String(v.availableStock ?? 0),
          lowStockStr: '3',
          weightGramsStr: weightGrams || '',
        }))
      );
    }
    clearLocalDraft();
    window.history.replaceState(null, '', `/admin/products/${createdId}`);
    setSuccessMessage('Draft created — uploading photo(s)...');
    return createdId;
  };

  const handleUploadFiles = async (files: FileList | File[], replaceImageId?: string) => {
    setPhotoError(null);
    setError(null);
    const list = Array.from(files);
    if (list.length === 0) return;

    // Client-side pre-flight check (8 MB + file header signature) before touching network
    for (const file of list) {
      const clientErr = await validateImageFileSignature(file);
      if (clientErr) {
        setPhotoError(clientErr);
        return;
      }
    }

    setUploadingPhoto(true);
    try {
      const targetId = await ensureDraftProductForUpload();
      if (!targetId) return;

      for (const file of list) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('productId', targetId);
        if (replaceImageId) {
          fd.append('replaceImageId', replaceImageId);
        }
        const upRes = await uploadMediaFormData('/api/admin/media/upload', fd, { timeoutMs: 45_000 });
        if (!upRes.ok) {
          throw new Error(upRes.error);
        }
        const upImg = upRes.data.image as ProductFormImage | undefined;
        if (upImg) {
          if (replaceImageId) {
            setImages((prev) =>
              prev.map((im) =>
                im.id === replaceImageId
                  ? {
                      id: upImg.id || replaceImageId,
                      url: upImg.url,
                      altText: upImg.altText ?? im.altText,
                      isPrimary: im.isPrimary,
                    }
                  : im
              )
            );
          } else {
            setImages((prev) => [...prev, upImg]);
          }
        }
      }
      setIsDirty(true);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      setPhotoError(
        /failed to fetch/i.test(raw)
          ? 'Storage network failure: unable to connect to the upload server. Please try again.'
          : raw || 'Photo upload failed.'
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const reorderImages = async (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= images.length || toIdx >= images.length) {
      return;
    }
    const previous = [...images];
    const copy = [...images];
    const [moved] = copy.splice(fromIdx, 1);
    if (!moved) return;
    copy.splice(toIdx, 0, moved);
    setImages(copy);
    setPhotoError(null);

    try {
      const responses = await Promise.all(
        copy.map((im, idx) =>
          fetch(`/api/admin/media/${im.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayOrder: idx }),
          })
        )
      );
      if (responses.some((r) => !r.ok)) {
        setImages(previous);
        setPhotoError('Permission denied or storage error while saving photo order.');
      }
    } catch {
      setImages(previous);
      setPhotoError('Storage network failure while reordering gallery photos.');
    }
  };

  const saveWithStatus = async (forcedStatus?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') => {
    setError(null);
    setSuccessMessage(null);

    if (!name.trim()) {
      setError('Product name is required.');
      return;
    }
    const priceNum = parseFloat(priceRupees);
    if (Number.isNaN(priceNum) || priceNum < 0) {
      setError('Please enter a valid non-negative selling price.');
      return;
    }
    if (hasEmptySku) {
      setError('Every size row requires a non-empty SKU.');
      return;
    }
    if (hasDuplicateSku) {
      setError('Duplicate SKU detected. Give each size a unique SKU across your catalogue.');
      return;
    }
    const normalizedSlug = slug.trim();
    if (normalizedSlug && !/^[a-z0-9-]+$/.test(normalizedSlug)) {
      revealAdvancedField(
        slugInputRef.current,
        'URL slug may only contain lowercase letters, numbers, and hyphens.'
      );
      return;
    }
    if (isMadeToOrder) {
      const parsedLeadNum = Number(leadTimeDays);
      if (!leadTimeDays.trim() || !Number.isFinite(parsedLeadNum) || parsedLeadNum < 1 || parsedLeadNum > 60) {
        revealAdvancedField(
          leadTimeInputRef.current,
          'Made-to-order lead time must be between 1 and 60 days.'
        );
        return;
      }
    }
    if (weightGrams.trim()) {
      const parsedWeightNum = Number(weightGrams);
      if (!Number.isFinite(parsedWeightNum) || parsedWeightNum < 0) {
        revealAdvancedField(
          weightInputRef.current,
          'Weight in grams must be 0 or greater.'
        );
        return;
      }
    }
    const targetStatus = forcedStatus ?? status;
    if (targetStatus === 'PUBLISHED' && publishBlockers.length > 0) {
      setError(`Cannot publish yet: ${publishBlockers.join('; ')}.`);
      return;
    }

    setSaving(true);
    try {
      const payload = buildPayload(forcedStatus);
      const res = await fetch(
        savedProductId
          ? `/api/admin/catalog/products/${savedProductId}`
          : '/api/admin/catalog/products',
        {
          method: savedProductId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          throw new Error('Authentication expired. Please sign in again at /admin/login.');
        }
        const serverMsg = String(data.error || `Save failed (${res.status})`);
        const lowerMsg = serverMsg.toLowerCase();
        if (lowerMsg.includes('slug')) {
          revealAdvancedField(slugInputRef.current, serverMsg);
          return;
        }
        if (lowerMsg.includes('lead') || lowerMsg.includes('leadtime')) {
          revealAdvancedField(leadTimeInputRef.current, serverMsg);
          return;
        }
        if (lowerMsg.includes('weight')) {
          revealAdvancedField(weightInputRef.current, serverMsg);
          return;
        }
        if (lowerMsg.includes('publish')) {
          revealAdvancedField(publishAtInputRef.current, serverMsg);
          return;
        }
        throw new Error(serverMsg);
      }

      if (forcedStatus) {
        setStatus(forcedStatus);
      }
      clearLocalDraft();
      setIsDirty(false);

      if (!savedProductId && data.product?.id) {
        setSavedProductId(data.product.id);
        setSuccessMessage('Jewellery piece created successfully!');
        setTimeout(() => {
          window.location.href = `/admin/products/${data.product.id}`;
        }, 700);
      } else {
        setSuccessMessage(
          forcedStatus === 'PUBLISHED'
            ? 'Piece published live!'
            : forcedStatus === 'DRAFT'
            ? 'Saved as draft!'
            : 'Product updated successfully!'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveWithStatus();
  };

  const handleCopyPublicLink = async () => {
    if (!slug.trim()) return;
    const url = `${window.location.origin}/products/${encodeURIComponent(slug.trim())}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    setLinkCopiedMsg(`Public product link copied: ${url}`);
  };

  const handleCopyPreviewLink = async () => {
    if (!savedProductId) {
      setLinkCopiedMsg('Save a draft first to generate a signed private preview link.');
      return;
    }
    const res = await fetch(`/api/admin/catalog/products/${savedProductId}/preview-link`, {
      method: 'POST',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.previewPath) {
      setError(data.error || 'Could not generate signed preview link.');
      return;
    }
    const fullUrl = data.previewPath.startsWith('http')
      ? data.previewPath
      : `${window.location.origin}${data.previewPath}`;
    await navigator.clipboard?.writeText(fullUrl).catch(() => {});
    setLinkCopiedMsg(
      `Private preview link copied (expires in ${data.expiresInHours || 24}h) — share only internally: ${fullUrl}`
    );
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-20 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
            {isEdit ? `Edit Jewellery Piece: ${name || 'Draft Piece'}` : 'Add New Jewellery Piece'}
          </h1>
          <p className="text-[13px] text-stone-600 mt-1">
            Add piece name, category, photos, selling price, bangle sizes, and save or publish. Open Advanced Details only when needed.
          </p>
        </div>
        <Link href="/admin/products" className="text-xs font-semibold text-stone-700 hover:text-brand-maroon">
          &larr; Back to Products
        </Link>
      </div>

      {restoredDraftBanner && (
        <div
          data-testid="product-draft-restored-banner"
          className="p-3.5 bg-amber-50 border border-amber-300 text-amber-950 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span>Restored your unsaved local draft changes automatically.</span>
          <button
            type="button"
            onClick={() => {
              clearLocalDraft();
              window.location.reload();
            }}
            className="font-semibold underline text-amber-900"
          >
            Discard saved draft
          </button>
        </div>
      )}

      {(slug === 'nava-1-rupee-upi-trial-bangle' ||
        savedProductId === 'prod-demo-upi-trial' ||
        name.toLowerCase().includes('1 rupee')) && (
        <div
          data-testid="delete-after-test-banner"
          className="p-4 bg-amber-50 border border-amber-300 text-amber-950 rounded-xl text-xs flex items-start gap-2.5"
        >
          <AlertCircleIcon className="w-4 h-4 flex-shrink-0 text-amber-700 mt-0.5" />
          <div>
            <p className="font-semibold">Test / Verification Product — Delete after test</p>
            <p className="text-amber-800 mt-0.5">
              This item is unlisted and hidden from storefront listings, search, sitemap, and analytics. Delete it permanently using Danger Zone below before going live.
            </p>
            {initialProduct?.testLink && (
              <p
                className="mt-1.5 font-mono text-[11px] bg-white px-2 py-1 rounded border border-amber-200 select-all"
                data-testid="admin-product-test-link"
              >
                Test Link: {initialProduct.testLink}
              </p>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs flex items-center gap-2">
          <AlertCircleIcon className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs flex items-center gap-2">
          <CheckIcon className="w-4 h-4 flex-shrink-0 text-emerald-700" />
          <span>{successMessage}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        onInvalidCapture={(e) => {
          const target = e.target as HTMLElement | null;
          if (target && advancedPanelRef.current?.contains(target)) {
            e.preventDefault();
            const validationMsg =
              'validationMessage' in target && typeof (target as HTMLInputElement).validationMessage === 'string'
                ? (target as HTMLInputElement).validationMessage
                : 'Please fix the highlighted field in Advanced Details.';
            revealAdvancedField(target, validationMsg);
          }
        }}
        className="space-y-6"
      >
        {/* 1. Name & Category */}
        <section className="bg-white rounded-xl border border-stone-200 shadow-sm p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800 border-b border-stone-100 pb-2">
            1. Name &amp; Category
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[13px] font-semibold text-stone-700 mb-1">Piece Name *</label>
              <input
                ref={nameInputRef}
                type="text"
                required
                data-testid="product-form-name"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Royal Kundan Velvet Bridal Chuda"
                className="w-full px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded-lg focus:border-brand-maroon focus:outline-none min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-stone-700 mb-1">Category *</label>
              <select
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setIsDirty(true);
                }}
                data-testid="product-form-category"
                className="w-full px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded-lg bg-white min-h-[44px]"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* 2. Photos & 6-Angle Checklist */}
        <section className="bg-white rounded-xl border border-stone-200 shadow-sm p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800">
                2. Product Photography ({images.length})
              </h2>
              <span
                data-testid="product-photos-checklist"
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  images.length >= 6
                    ? 'bg-emerald-100 text-emerald-900'
                    : images.length >= 1
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-rose-100 text-rose-900'
                }`}
              >
                Photos {images.length}/6 {images.length === 0 ? '(at least 1 required)' : images.length < 6 ? '(add more angles)' : 'Complete'}
              </span>
            </div>

            <label className="px-3.5 py-2 min-h-[40px] inline-flex items-center bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg text-xs font-semibold cursor-pointer transition-colors">
              {uploadingPhoto ? 'Uploading...' : 'Upload Photo (JPEG / PNG / WebP)'}
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/avif"
                data-testid="product-photo-upload-input"
                className="hidden"
                disabled={uploadingPhoto}
                onChange={async (e) => {
                  if (e.target.files) {
                    await handleUploadFiles(e.target.files);
                  }
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            {PHOTO_ANGLE_CHECKLIST.map((angle) => {
              const done = coveredAngles.has(angle.key);
              return (
                <span
                  key={angle.key}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                    done
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-stone-50 text-stone-600 border-stone-200'
                  }`}
                >
                  {done ? '✓ ' : ''}
                  {angle.label}
                </span>
              );
            })}
          </div>

          {!savedProductId && (
            <p className="text-xs text-stone-600 bg-stone-50 border border-stone-200 rounded-lg px-3.5 py-2.5">
              Uploading a photo automatically saves your draft first so photos attach safely to this piece.
            </p>
          )}

          {photoError && (
            <div
              data-testid="product-photo-error"
              className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-lg text-xs"
            >
              {photoError}
            </div>
          )}

          {images.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
              {images.map((img, idx) => (
                <div
                  key={img.id || `${img.url}-${idx}`}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={async () => {
                    if (dragIndex !== null && dragIndex !== idx) {
                      await reorderImages(dragIndex, idx);
                    }
                    setDragIndex(null);
                  }}
                  data-testid={`product-photo-card-${idx}`}
                  className="border border-stone-200 rounded-xl p-3 bg-stone-50 space-y-2.5 cursor-grab active:cursor-grabbing"
                >
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.url}
                      alt={img.altText || `${name} photo ${idx + 1}`}
                      className="w-full h-36 object-cover rounded-lg bg-white border border-stone-200"
                    />
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-stone-900/75 text-white text-[10px] font-semibold">
                      #{idx + 1}
                    </span>
                  </div>

                  <input
                    type="text"
                    defaultValue={img.altText || ''}
                    placeholder="Describe angle for accessibility & SEO (e.g. Front view)"
                    aria-label={`Alt text for photo ${idx + 1}`}
                    onBlur={async (e) => {
                      const val = e.target.value.trim();
                      if (!img.id) return;
                      await fetch(`/api/admin/media/${img.id}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ altText: val }),
                      }).catch(() => {});
                      setImages((prev) => prev.map((x) => (x.id === img.id ? { ...x, altText: val } : x)));
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-stone-300 rounded-lg bg-white"
                  />

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`photo-primary-btn-${idx}`}
                      disabled={img.isPrimary}
                      onClick={async () => {
                        if (!img.id) return;
                        const res = await fetch(`/api/admin/media/${img.id}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ isPrimary: true }),
                        });
                        if (res.ok) {
                          setImages((prev) => prev.map((x) => ({ ...x, isPrimary: x.id === img.id })));
                        }
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold min-h-[32px] ${
                        img.isPrimary
                          ? 'bg-brand-maroon text-white'
                          : 'bg-white border border-stone-300 text-stone-700 hover:bg-stone-100'
                      }`}
                    >
                      {img.isPrimary ? '★ Primary' : '☆ Set Primary'}
                    </button>

                    {idx > 0 && (
                      <button
                        type="button"
                        aria-label={`Move photo ${idx + 1} earlier`}
                        onClick={() => reorderImages(idx, idx - 1)}
                        className="px-2 py-1 rounded text-xs bg-white border border-stone-300 text-stone-700 min-h-[32px]"
                      >
                        &larr;
                      </button>
                    )}

                    {idx < images.length - 1 && (
                      <button
                        type="button"
                        aria-label={`Move photo ${idx + 1} later`}
                        onClick={() => reorderImages(idx, idx + 1)}
                        className="px-2 py-1 rounded text-xs bg-white border border-stone-300 text-stone-700 min-h-[32px]"
                      >
                        &rarr;
                      </button>
                    )}

                    <label className="px-2 py-1 rounded text-[11px] font-medium bg-white border border-stone-300 text-stone-700 hover:bg-stone-100 cursor-pointer min-h-[32px] inline-flex items-center">
                      Replace
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif"
                        data-testid={`photo-replace-input-${idx}`}
                        className="hidden"
                        disabled={uploadingPhoto}
                        onChange={async (e) => {
                          if (e.target.files?.length) {
                            await handleUploadFiles([e.target.files[0]!], img.id);
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <button
                      type="button"
                      data-testid={`photo-remove-btn-${idx}`}
                      onClick={async () => {
                        setPhotoError(null);
                        const delRes = await fetch(`/api/admin/media/${img.id}`, { method: 'DELETE' });
                        const delData = await delRes.json().catch(() => ({}));
                        if (!delRes.ok) {
                          setPhotoError(delData.error || 'Could not remove photo');
                          return;
                        }
                        setImages((prev) => prev.filter((x) => x.id !== img.id));
                      }}
                      className="ml-auto px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 rounded min-h-[32px]"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. Selling Price (INR) */}
        <section className="bg-white rounded-xl border border-stone-200 shadow-sm p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800 border-b border-stone-100 pb-2">
            3. Selling Price (INR)
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Selling Price (₹) *</label>
              <input
                type="number"
                step="1"
                min="0"
                required
                data-testid="product-form-price"
                value={priceRupees}
                onChange={(e) => {
                  setPriceRupees(e.target.value);
                  setIsDirty(true);
                }}
                placeholder="e.g. 2499"
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Comparison MRP (₹)</label>
              <input
                type="number"
                step="1"
                min="0"
                data-testid="product-form-mrp"
                value={mrpRupees}
                onChange={(e) => {
                  setMrpRupees(e.target.value);
                  setIsDirty(true);
                }}
                placeholder="Optional higher MRP"
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
              />
            </div>

            {(actorRole === 'SUPER_ADMIN' || actorRole === 'STORE_MANAGER') && (
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Cost Price (₹, internal only)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  data-testid="product-form-cost"
                  value={costRupees}
                  onChange={(e) => {
                    setCostRupees(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="Unit atelier cost"
                  className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
                />
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-stone-800 font-medium cursor-pointer">
            <input
              type="checkbox"
              id="isGenuineMrp"
              data-testid="admin-is-genuine-mrp"
              checked={isGenuineMrp}
              onChange={(e) => {
                setIsGenuineMrp(e.target.checked);
                setIsDirty(true);
              }}
              className="rounded text-brand-maroon"
            />
            <span>MRP is genuine (show strike-through MRP &amp; discount on storefront)</span>
          </label>
        </section>

        {/* 4. Sizes & Stock */}
        <section className="bg-white rounded-xl border border-stone-200 shadow-sm p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800">
                4. Bangle Sizes &amp; Workshop Stock
              </h2>
              <p className="text-xs text-stone-600 mt-0.5">
                Select Indian bangle sizes (2.2 to 2.10 or Free Size). Stock can be blank while drafting and fills on save.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-stone-800 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={hideSoldOutSizes}
                onChange={(e) => {
                  setHideSoldOutSizes(e.target.checked);
                  setIsDirty(true);
                }}
                data-testid="product-hide-soldout"
              />
              <span>Hide sold-out sizes on product page</span>
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            {STANDARD_BANGLE_SIZES.map((sz) => {
              const active = variants.some((v) => v.size === sz);
              return (
                <button
                  key={sz}
                  type="button"
                  data-testid={`size-chip-${sz}`}
                  onClick={() => toggleSizeChip(sz)}
                  className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-stone-50 text-stone-700 border-stone-300 hover:bg-stone-100'
                  }`}
                >
                  {sz === 'Free Size' ? 'Free Size' : `Size ${sz}`}
                </button>
              );
            })}
          </div>

          <div className="space-y-3">
            {variants.map((v, idx) => {
              const normSku = v.sku.trim().toUpperCase();
              const isDupLocal = normSku && intraFormDuplicateSkus.has(normSku);
              const remoteConflict = normSku ? skuConflicts[normSku] : undefined;

              return (
                <div
                  key={v.id || `variant-${idx}`}
                  data-testid={`variant-row-${idx}`}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 p-3.5 rounded-xl bg-stone-50 border border-stone-200 items-end"
                >
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-700 mb-1">Size / Label</label>
                    <input
                      type="text"
                      value={v.title}
                      onChange={(e) => {
                        setVariants((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row))
                        );
                        setIsDirty(true);
                      }}
                      className="w-full px-2.5 py-2 text-xs border border-stone-300 rounded bg-white"
                    />
                  </div>

                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-semibold text-stone-700 mb-1">SKU Code *</label>
                    <input
                      type="text"
                      required
                      value={v.sku}
                      data-testid={`variant-sku-input-${idx}`}
                      onChange={(e) => {
                        setVariants((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, sku: e.target.value } : row))
                        );
                        setIsDirty(true);
                      }}
                      onBlur={(e) => void checkRemoteSku(e.target.value)}
                      className={`w-full px-2.5 py-2 text-xs border rounded font-mono bg-white ${
                        isDupLocal || remoteConflict ? 'border-rose-500' : 'border-stone-300'
                      }`}
                    />
                    {isDupLocal && (
                      <p className="text-[11px] text-rose-700 mt-1" data-testid="sku-conflict-warning">
                        Duplicate SKU inside this product.
                      </p>
                    )}
                    {!isDupLocal && remoteConflict && (
                      <p className="text-[11px] text-rose-700 mt-1" data-testid="sku-conflict-warning">
                        Already used by {remoteConflict}.
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                      Variant Price (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      placeholder={priceRupees || 'Base'}
                      value={v.priceRupees}
                      data-testid={`variant-price-input-${idx}`}
                      onChange={(e) => {
                        setVariants((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, priceRupees: e.target.value } : row))
                        );
                        setIsDirty(true);
                      }}
                      className="w-full px-2.5 py-2 text-xs border border-stone-300 rounded bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-stone-700 mb-1">Stock Qty</label>
                    <input
                      type="number"
                      min="0"
                      placeholder="Empty"
                      value={v.stockStr}
                      data-testid={`variant-stock-input-${idx}`}
                      onChange={(e) => {
                        setVariants((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, stockStr: e.target.value } : row))
                        );
                        setIsDirty(true);
                      }}
                      className="w-full px-2.5 py-2 text-xs border border-stone-300 rounded bg-white"
                    />
                  </div>

                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                        Low Alert
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={v.lowStockStr}
                        data-testid={`variant-lowstock-input-${idx}`}
                        onChange={(e) => {
                          setVariants((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, lowStockStr: e.target.value } : row))
                          );
                          setIsDirty(true);
                        }}
                        className="w-full px-2.5 py-2 text-xs border border-stone-300 rounded bg-white"
                      />
                    </div>
                    {variants.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove ${v.title}`}
                        onClick={() => {
                          setVariants((prev) => prev.filter((_, i) => i !== idx));
                          setIsDirty(true);
                        }}
                        className="p-2 text-rose-700 hover:bg-rose-50 rounded border border-rose-200 min-h-[36px]"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setIsDirty(true);
              setVariants((prev) => [
                ...prev,
                {
                  title: 'Custom Size',
                  size: 'Custom',
                  sku: `NAV-CUST-${Date.now().toString().slice(-4)}`,
                  priceRupees: priceRupees || '',
                  stockStr: '',
                  lowStockStr: '3',
                  weightGramsStr: weightGrams || '',
                },
              ]);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            <PlusIcon className="w-3.5 h-3.5" />
            <span>Add Custom Variant Row</span>
          </button>
        </section>

        {/* Advanced Details Accordion (Closed by default; kept mounted to preserve all field state) */}
        <section className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
          <button
            type="button"
            id="product-advanced-details-btn"
            aria-expanded={advancedOpen}
            aria-controls="product-advanced-details-panel"
            data-testid="product-advanced-details-toggle"
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className="w-full px-5 sm:px-6 py-4 min-h-[56px] flex items-center justify-between gap-4 text-left bg-brand-cream/40 hover:bg-brand-cream/70 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-maroon focus-visible:ring-inset"
          >
            <div>
              <span className="text-sm font-semibold uppercase tracking-wider text-stone-900 block">
                Advanced Details
              </span>
              <span className="text-[13px] text-stone-600 block mt-0.5">
                URL link override, short summary, collections, craft notes, materials, tags, gifting, weight, COD rules, SEO, and scheduling (optional)
              </span>
            </div>
            <span className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-brand-maroon whitespace-nowrap">
              {advancedOpen ? 'Hide' : 'Show'}
            </span>
          </button>

          <div
            ref={advancedPanelRef}
            id="product-advanced-details-panel"
            aria-labelledby="product-advanced-details-btn"
            aria-hidden={!advancedOpen}
            hidden={!advancedOpen}
            data-testid="product-advanced-details-panel"
            className="p-5 sm:p-6 space-y-6 border-t border-stone-200"
          >
            {/* URL Link Override & Short Summary */}
            <div className="space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800 border-b border-stone-100 pb-2">
                Web Link Override &amp; Short Summary
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="product-slug-input" className="block text-[13px] font-semibold text-stone-700">
                      URL Slug
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-stone-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!slugLocked}
                        onChange={(e) => {
                          const auto = e.target.checked;
                          setSlugLocked(!auto);
                          if (auto) setSlug(slugifyName(name));
                        }}
                      />
                      <span>Auto-update</span>
                    </label>
                  </div>
                  <input
                    ref={slugInputRef}
                    id="product-slug-input"
                    type="text"
                    value={slug}
                    onChange={(e) => {
                      setSlug(e.target.value);
                      setSlugLocked(true);
                      setIsDirty(true);
                    }}
                    data-testid="admin-product-slug"
                    placeholder="royal-kundan-velvet-bridal-chuda"
                    className="w-full px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded-lg font-mono focus:border-brand-maroon focus:outline-none min-h-[44px]"
                  />
                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                    {status === 'PUBLISHED' && (
                      <button
                        type="button"
                        data-testid="copy-public-link-btn"
                        onClick={handleCopyPublicLink}
                        className="px-3 py-1.5 min-h-[40px] rounded border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-800"
                      >
                        Copy Link
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="copy-preview-link-btn"
                      onClick={handleCopyPreviewLink}
                      className="px-3 py-1.5 min-h-[40px] rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-950"
                    >
                      Copy Preview Link
                    </button>
                  </div>
                  {linkCopiedMsg && (
                    <p
                      data-testid="product-link-copied-banner"
                      className="text-[13px] text-amber-950 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 mt-1.5 break-all"
                    >
                      {linkCopiedMsg}
                    </p>
                  )}
                  {isEdit && (
                    <p className="text-[13px] text-stone-600 mt-1">
                      Changing the slug automatically adds a permanent redirect from the old link.
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="product-short-desc-input" className="block text-[13px] font-semibold text-stone-700 mb-1">
                    Short Summary
                  </label>
                  <input
                    id="product-short-desc-input"
                    type="text"
                    data-testid="product-form-short-description"
                    value={shortDescription}
                    onChange={(e) => {
                      setShortDescription(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="One-line highlight shown beneath title"
                    className="w-full px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>
              </div>
            </div>
            {/* Craft Story, Collections & Attributes */}
            <div className="space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800 border-b border-stone-100 pb-2">
                Collections, Craft Notes &amp; Tags
              </h2>

              <div className="flex items-center">
                <label className="inline-flex items-center gap-2 text-xs text-stone-800 font-medium cursor-pointer min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={isFeatured}
                    data-testid="product-form-featured"
                    onChange={(e) => {
                      setIsFeatured(e.target.checked);
                      setIsDirty(true);
                    }}
                    className="rounded text-brand-maroon"
                  />
                  <span>Feature on Storefront Homepage Showcase</span>
                </label>
              </div>

              {collections.length > 0 && (
                <div>
                  <span className="block text-xs font-semibold text-stone-700 mb-2">
                    Curated Collections
                  </span>
                  <div className="max-h-36 overflow-y-auto p-2.5 rounded-lg border border-stone-200 bg-stone-50/50 flex flex-wrap gap-2">
                    {collections.map((col) => {
                      const selected = collectionIds.includes(col.id);
                      return (
                        <button
                          key={col.id}
                          type="button"
                          title={col.slug}
                          data-testid={`product-form-collection-${col.id}`}
                          onClick={() => {
                            setIsDirty(true);
                            setCollectionIds((prev) =>
                              prev.includes(col.id) ? prev.filter((x) => x !== col.id) : [...prev, col.id]
                            );
                          }}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors min-h-[36px] ${
                            selected
                              ? 'bg-brand-maroon text-white border-brand-maroon'
                              : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                          }`}
                        >
                          {col.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Full Story &amp; Craft Description</label>
                <textarea
                  rows={4}
                  data-testid="product-form-description"
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="Describe the craftsmanship, motifs, wrist feel, and bridal styling..."
                  className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Materials &amp; Finish</label>
                  <input
                    type="text"
                    data-testid="product-form-materials"
                    value={materialsFinish}
                    onChange={(e) => {
                      setMaterialsFinish(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="e.g. Uncut Kundan stones, 22K antique gold tone, velvet base"
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Highlights (comma or newline separated)
                  </label>
                  <input
                    type="text"
                    data-testid="product-form-highlights"
                    value={highlightsText}
                    onChange={(e) => {
                      setHighlightsText(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="Handcrafted in Jaipur, Tarnish-resistant plating, Velvet keep-safe box"
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Care Instructions</label>
                  <input
                    type="text"
                    data-testid="product-form-care"
                    value={careInstructions}
                    onChange={(e) => {
                      setCareInstructions(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="Store dry in airtight pouch away from perfume"
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">What&apos;s in the Box</label>
                  <input
                    type="text"
                    data-testid="product-form-box-contents"
                    value={boxContents}
                    onChange={(e) => {
                      setBoxContents(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="Set of 4 bangles, velvet storage pouch, care card"
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Occasion Tags</label>
                  <input
                    type="text"
                    data-testid="product-form-occasion-tags"
                    value={tagsText}
                    onChange={(e) => {
                      setTagsText(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="bridal, festive, reception, gifting"
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Colour Palette Tags</label>
                  <input
                    type="text"
                    data-testid="product-form-colour-tags"
                    value={colourTagsText}
                    onChange={(e) => {
                      setColourTagsText(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="maroon, gold, emerald"
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>
              </div>
            </div>

            {/* Fulfilment, Weight & Order Policies */}
            <div className="space-y-4 pt-4 border-t border-stone-100">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800 border-b border-stone-100 pb-2">
                Fulfilment, Weight &amp; Order Options
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-stone-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isMadeToOrder}
                      onChange={(e) => {
                        setIsMadeToOrder(e.target.checked);
                        setIsDirty(true);
                      }}
                    />
                    <span>Made to Order</span>
                  </label>
                  {isMadeToOrder && (
                    <div>
                      <label className="block text-[11px] font-semibold text-stone-700 mb-1">Lead Time (Days)</label>
                      <input
                        ref={leadTimeInputRef}
                        type="number"
                        min="1"
                        max="60"
                        data-testid="product-form-lead-time"
                        value={leadTimeDays}
                        onChange={(e) => {
                          setLeadTimeDays(e.target.value);
                          setIsDirty(true);
                        }}
                        className="w-full px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded-lg min-h-[44px]"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Weight (grams)</label>
                  <input
                    ref={weightInputRef}
                    type="number"
                    min="0"
                    data-testid="product-form-weight"
                    value={weightGrams}
                    onChange={(e) => {
                      setWeightGrams(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="e.g. 120"
                    className="w-full px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Package Size</label>
                  <select
                    value={packageSize}
                    data-testid="product-form-package-size"
                    onChange={(e) => {
                      setPackageSize(e.target.value);
                      setIsDirty(true);
                    }}
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg bg-white min-h-[44px]"
                  >
                    <option value="Single Velvet Box">Single Velvet Box</option>
                    <option value="Double Bangle Case">Double Bangle Case</option>
                    <option value="Bridal Keep-Safe Trunk">Bridal Keep-Safe Trunk</option>
                    <option value="B2B Hamper Box">B2B Hamper Box</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Cash on Delivery Rule</label>
                  <select
                    value={codEligibility}
                    data-testid="product-form-cod"
                    onChange={(e) => {
                      setCodEligibility(e.target.value as 'INHERIT' | 'ALLOWED' | 'BLOCKED');
                      setIsDirty(true);
                    }}
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg bg-white min-h-[44px]"
                  >
                    <option value="INHERIT">Inherit store rules</option>
                    <option value="ALLOWED">Always allow (within store cap)</option>
                    <option value="BLOCKED">Block COD for this piece</option>
                  </select>
                </div>

                <div className="sm:col-span-2 flex flex-wrap items-center gap-5 pt-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isCustomisable}
                      onChange={(e) => {
                        setIsCustomisable(e.target.checked);
                        setIsDirty(true);
                      }}
                    />
                    <span>Accepts Customer Customisation Notes</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={giftEligible}
                      onChange={(e) => {
                        setGiftEligible(e.target.checked);
                        setIsDirty(true);
                      }}
                    />
                    <span>Gift Wrap Eligible</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bulkEligible}
                      onChange={(e) => {
                        setBulkEligible(e.target.checked);
                        setIsDirty(true);
                      }}
                    />
                    <span>Eligible for Bulk / Corporate Gifting</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Search Engine Listing & Publication Scheduling */}
            <div className="space-y-4 pt-4 border-t border-stone-100">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800 border-b border-stone-100 pb-2">
                Search Engine Listing &amp; Publication Scheduling
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">SEO Title</label>
                  <input
                    type="text"
                    data-testid="product-form-seo-title"
                    value={seoTitle}
                    onChange={(e) => {
                      setSeoTitle(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder={name || 'Handcrafted Bridal Bangles | NAVA Creations'}
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">SEO Description</label>
                  <input
                    type="text"
                    data-testid="product-form-seo-description"
                    value={seoDescription}
                    onChange={(e) => {
                      setSeoDescription(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder="Shop handcrafted Indian bangles and bridal chudas from NAVA Creations."
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>
              </div>

              {/* Search Snippet Preview */}
              <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-stone-500 font-semibold block">
                  Search Preview
                </span>
                <p className="text-sm font-medium text-blue-800 truncate">
                  {seoTitle.trim() || name.trim() || 'Untitled Jewellery Piece'} &mdash; NAVA Creations
                </p>
                <p className="text-xs text-emerald-800 font-mono truncate">
                  https://navacreations.com/products/{slug || 'piece-slug'}
                </p>
                <p className="text-xs text-stone-600 line-clamp-2">
                  {seoDescription.trim() || shortDescription.trim() || description.trim() || 'Handcrafted studio bangles from Bengaluru.'}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-stone-100">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">Publication Status</label>
                  <select
                    value={status}
                    onChange={(e) => {
                      setStatus(e.target.value as 'DRAFT' | 'PUBLISHED' | 'ARCHIVED');
                      setIsDirty(true);
                    }}
                    data-testid="product-form-status"
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg bg-white min-h-[44px]"
                  >
                    <option value="DRAFT">Draft (Hidden from Storefront)</option>
                    <option value="PUBLISHED">Published (Live / Scheduled)</option>
                    <option value="ARCHIVED">Archived (Retired)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Scheduled Go-Live Date &amp; Time (optional)
                  </label>
                  <input
                    ref={publishAtInputRef}
                    type="datetime-local"
                    value={publishAt}
                    onChange={(e) => {
                      setPublishAt(e.target.value);
                      setIsDirty(true);
                    }}
                    data-testid="admin-product-publish-at"
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[44px]"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Publish Readiness Check (always visible above Sticky Action Bar) */}
        <div
          data-testid="publish-readiness-guard"
          className={`p-3.5 rounded-xl border text-xs ${
            publishBlockers.length === 0
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          {publishBlockers.length === 0 ? (
            <span className="font-semibold">
              Publish readiness passed — photo, price, and size SKU checks complete.
            </span>
          ) : (
            <div>
              <span className="font-semibold block">Before publishing live, finish:</span>
              <ul className="list-disc list-inside mt-1 space-y-0.5">
                {publishBlockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Sticky Form Action Bar */}
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 bg-white/95 backdrop-blur border border-stone-300 rounded-xl shadow-lg">
          <div className="text-xs font-medium">
            {isDirty ? (
              <span data-testid="product-unsaved-badge" className="text-amber-800 font-semibold">
                Unsaved changes (local draft autosaved)
              </span>
            ) : (
              <span className="text-stone-600">All changes saved</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/admin/products"
              className="px-4 py-2 min-h-[44px] inline-flex items-center border border-stone-300 rounded-lg text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              Cancel
            </Link>
            <button
              type="button"
              disabled={saving}
              data-testid="product-save-draft-btn"
              onClick={() => saveWithStatus('DRAFT')}
              className="px-4 py-2 min-h-[44px] border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
            >
              Save Draft
            </button>
            <button
              type="submit"
              disabled={saving || (status === 'PUBLISHED' && publishBlockers.length > 0)}
              data-testid="product-form-submit"
              className="px-5 py-2 min-h-[44px] bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800 transition-colors shadow disabled:opacity-50"
            >
              {saving ? 'Saving...' : isEdit ? 'Update' : 'Create Piece'}
            </button>
            <button
              type="button"
              disabled={
                saving ||
                publishBlockers.length > 0 ||
                !['SUPER_ADMIN', 'STORE_MANAGER', 'CATALOG_EDITOR'].includes(actorRole)
              }
              title={
                !['SUPER_ADMIN', 'STORE_MANAGER', 'CATALOG_EDITOR'].includes(actorRole)
                  ? 'Your role cannot publish products.'
                  : publishBlockers.length > 0
                  ? publishBlockers.join('; ')
                  : 'Publish piece live to storefront'
              }
              data-testid="product-publish-btn"
              onClick={() => saveWithStatus('PUBLISHED')}
              className="px-5 py-2 min-h-[44px] bg-brand-maroon text-white rounded-lg text-xs font-semibold hover:bg-brand-deepMaroon transition-colors shadow disabled:opacity-50"
            >
              Publish
            </button>
          </div>
        </div>
      </form>

      {isEdit && savedProductId && actorRole === 'SUPER_ADMIN' && (
        <div
          className="bg-red-50/70 border border-red-200 rounded-xl p-6 space-y-3"
          data-testid="product-danger-zone"
        >
          <h2 className="text-sm font-semibold text-red-900">Danger Zone — Permanent Delete</h2>
          <p className="text-[13px] text-red-800">
            Permanently deletes this product, variants, and stored photos. Cannot be deleted once referenced by an order or quote.
          </p>
          {deleteError && (
            <div className="p-2.5 bg-white border border-red-300 rounded text-xs text-red-700">
              {deleteError}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              placeholder={`Type "${name}" to confirm`}
              value={deleteConfirmName}
              onChange={(e) => setDeleteConfirmName(e.target.value)}
              className="px-3 py-2 text-xs border border-red-300 rounded bg-white min-h-[44px]"
            />
            <input
              type="text"
              placeholder="Reason for permanent deletion (min 5 chars)"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              className="px-3 py-2 text-xs border border-red-300 rounded bg-white min-h-[44px]"
            />
            <input
              type="password"
              placeholder="Admin password (if re-auth required)"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              className="px-3 py-2 text-xs border border-red-300 rounded bg-white min-h-[44px]"
            />
          </div>
          <button
            type="button"
            disabled={deleteLoading}
            onClick={async () => {
              setDeleteLoading(true);
              setDeleteError(null);
              try {
                if (deletePassword.trim()) {
                  const reauthRes = await fetch('/api/admin/reauth', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ password: deletePassword }),
                  });
                  if (!reauthRes.ok) {
                    const rErr = await reauthRes.json().catch(() => ({}));
                    throw new Error(rErr.error || 'Password re-authentication failed');
                  }
                }
                const delRes = await fetch(`/api/admin/catalog/products/${savedProductId}/permanent-delete`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    confirmName: deleteConfirmName.trim(),
                    reason: deleteReason.trim(),
                  }),
                });
                const delData = await delRes.json().catch(() => ({}));
                if (!delRes.ok) {
                  throw new Error(delData.message || delData.error || 'Permanent delete failed');
                }
                clearLocalDraft();
                window.location.href = '/admin/products';
              } catch (err) {
                setDeleteError(err instanceof Error ? err.message : 'Permanent delete failed');
              } finally {
                setDeleteLoading(false);
              }
            }}
            className="px-4 py-2 min-h-[44px] bg-red-700 text-white rounded text-xs font-semibold hover:bg-red-800 disabled:opacity-50"
          >
            {deleteLoading ? 'Deleting...' : 'Permanently Delete Product'}
          </button>
        </div>
      )}
    </div>
  );
}
