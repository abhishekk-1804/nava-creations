'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { SAMPLE_PRODUCTS } from '@/lib/sample-data';
import { AlertCircleIcon, CheckIcon } from '@/components/admin-icons';

export interface AdminEditProductImage {
  id: string;
  url: string;
  altText: string | null;
  isPrimary: boolean;
}

export interface AdminEditProductInitial {
  id: string;
  name: string;
  slug?: string;
  shortDescription?: string;
  description: string;
  materialsFinish?: string;
  pricePaise: number;
  compareAtPricePaise: number | null;
  costPricePaise?: number | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  isFeatured: boolean;
  isGenuineMrp: boolean;
  isMadeToOrder?: boolean;
  leadTimeDays?: number | null;
  isCustomisable?: boolean;
  codEligibility?: 'INHERIT' | 'ALLOWED' | 'BLOCKED';
  publishAt?: string;
  seoTitle?: string;
  seoDescription?: string;
  tags?: string[];
  weightGrams?: number | null;
  testLink?: string;
  images?: AdminEditProductImage[];
}

export default function AdminEditProductPage({
  initialProduct,
  actorRole = 'SUPER_ADMIN',
}: {
  initialProduct?: AdminEditProductInitial | null;
  actorRole?: string;
}) {
  const params = useParams();
  const id = (params?.id as string) || initialProduct?.id || '';

  const fallbackSample = SAMPLE_PRODUCTS.find((p) => p.id === id) || SAMPLE_PRODUCTS[0];
  const product = initialProduct || {
    id: fallbackSample?.id || id,
    name: fallbackSample?.name || '',
    description: fallbackSample?.description || '',
    pricePaise: fallbackSample?.pricePaise || 149900,
    compareAtPricePaise: fallbackSample?.compareAtPricePaise ?? null,
    status: (fallbackSample?.status || 'PUBLISHED') as 'DRAFT' | 'PUBLISHED' | 'ARCHIVED',
    isFeatured: Boolean(fallbackSample?.isFeatured),
    isGenuineMrp: Boolean((fallbackSample as any)?.isGenuineMrp),
  };

  const [name, setName] = useState(product.name);
  const [slug, setSlug] = useState(initialProduct?.slug || '');
  const [shortDescription, setShortDescription] = useState(initialProduct?.shortDescription || '');
  const [description, setDescription] = useState(product.description);
  const [materialsFinish, setMaterialsFinish] = useState(initialProduct?.materialsFinish || '');
  const [priceRupees, setPriceRupees] = useState((product.pricePaise / 100).toString());
  const [mrpRupees, setMrpRupees] = useState(
    product.compareAtPricePaise ? (product.compareAtPricePaise / 100).toString() : ''
  );
  const [costRupees, setCostRupees] = useState(
    initialProduct?.costPricePaise != null ? (initialProduct.costPricePaise / 100).toString() : ''
  );
  const [status, setStatus] = useState<'DRAFT' | 'PUBLISHED' | 'ARCHIVED'>(product.status);
  const [isFeatured, setIsFeatured] = useState(product.isFeatured);
  const [isGenuineMrp, setIsGenuineMrp] = useState(Boolean(product.isGenuineMrp));
  const [isMadeToOrder, setIsMadeToOrder] = useState(Boolean(initialProduct?.isMadeToOrder));
  const [leadTimeDays, setLeadTimeDays] = useState(
    initialProduct?.leadTimeDays != null ? String(initialProduct.leadTimeDays) : ''
  );
  const [codEligibility, setCodEligibility] = useState<'INHERIT' | 'ALLOWED' | 'BLOCKED'>(
    initialProduct?.codEligibility || 'INHERIT'
  );
  const [publishAt, setPublishAt] = useState(initialProduct?.publishAt || '');
  const [seoTitle, setSeoTitle] = useState(initialProduct?.seoTitle || '');
  const [seoDescription, setSeoDescription] = useState(initialProduct?.seoDescription || '');
  const [tagsText, setTagsText] = useState((initialProduct?.tags || []).join(', '));
  const [weightGrams, setWeightGrams] = useState(
    initialProduct?.weightGrams != null ? String(initialProduct.weightGrams) : ''
  );
  const [images, setImages] = useState<AdminEditProductImage[]>(initialProduct?.images || []);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (initialProduct) {
      setName(initialProduct.name);
      setDescription(initialProduct.description || '');
      setPriceRupees((initialProduct.pricePaise / 100).toString());
      setMrpRupees(
        initialProduct.compareAtPricePaise ? (initialProduct.compareAtPricePaise / 100).toString() : ''
      );
      setStatus(initialProduct.status);
      setIsFeatured(initialProduct.isFeatured);
      setIsGenuineMrp(Boolean(initialProduct.isGenuineMrp));
    }
  }, [initialProduct]);

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const priceNum = parseFloat(priceRupees);
    if (isNaN(priceNum) || priceNum < 0) {
      setError('Please provide a valid non-negative selling price');
      setLoading(false);
      return;
    }

    const pricePaise = Math.round(priceNum * 100);
    const mrpPaise =
      mrpRupees && !isNaN(parseFloat(mrpRupees)) ? Math.round(parseFloat(mrpRupees) * 100) : null;
    const costPricePaise =
      costRupees && !isNaN(parseFloat(costRupees)) ? Math.round(parseFloat(costRupees) * 100) : null;

    try {
      const res = await fetch(`/api/admin/catalog/products/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim() || undefined,
          shortDescription: shortDescription.trim() || null,
          description: description.trim() || undefined,
          materialsFinish: materialsFinish.trim() || null,
          pricePaise,
          compareAtPricePaise: mrpPaise,
          costPricePaise,
          status,
          isFeatured,
          isGenuineMrp,
          isMadeToOrder,
          leadTimeDays: leadTimeDays ? parseInt(leadTimeDays, 10) : null,
          codEligibility,
          publishAt: publishAt ? new Date(publishAt).toISOString() : null,
          seoTitle: seoTitle.trim() || null,
          seoDescription: seoDescription.trim() || null,
          tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
          weightGrams: weightGrams.trim() ? parseInt(weightGrams, 10) : null,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 401) {
          throw new Error('Authentication expired or unauthorized. Please re-authenticate at /admin/login.');
        }
        if (res.status === 403) {
          throw new Error('Forbidden: Insufficient administrative privileges.');
        }
        if (res.status === 404) {
          throw new Error('Product not found in catalogue.');
        }
        if (res.status === 409) {
          throw new Error(data.error || 'Conflict: Duplicate SKU or slug.');
        }
        if (res.status === 422 || res.status === 400) {
          throw new Error(data.error || 'Validation error: Invalid product pricing or data.');
        }
        if (res.status === 503) {
          throw new Error('Database service is unavailable. Mutation cannot be persisted.');
        }
        throw new Error(data.error || `Server error (${res.status})`);
      }

      setSuccess(true);
      setTimeout(() => {
        window.location.href = '/admin/products';
      }, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update piece');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between border-b border-stone-200 pb-4">
        <div>
          <h1 className="font-serif text-2xl font-medium text-stone-900">
            Edit Jewellery Piece: {product?.name}
          </h1>
          <p className="text-xs text-stone-500 mt-1">
            Update pricing, descriptions, publication status, and featured showcase.
          </p>
        </div>
        <Link href="/admin/products" className="text-xs text-stone-500 hover:text-stone-800">
          &larr; Back to Products
        </Link>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs flex items-center gap-2">
          <AlertCircleIcon className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {(slug === 'nava-1-rupee-upi-trial-bangle' ||
        product.id === 'prod-demo-upi-trial' ||
        name.toLowerCase().includes('1 rupee')) && (
        <div
          data-testid="delete-after-test-banner"
          className="p-4 bg-amber-50 border border-amber-300 text-amber-950 rounded-xl text-xs flex items-start gap-2.5"
        >
          <AlertCircleIcon className="w-4 h-4 flex-shrink-0 text-amber-700 mt-0.5" />
          <div>
            <p className="font-semibold">Test / Verification Product — Delete after test</p>
            <p className="text-amber-800 mt-0.5">
              This item is unlisted/draft and hidden from storefront listings, search, sitemap, and analytics. Delete it permanently using the Danger Zone below before going live.
            </p>
            {initialProduct?.testLink && (
              <p className="mt-1.5 font-mono text-[11px] bg-white px-2 py-1 rounded border border-amber-200 select-all" data-testid="admin-product-test-link">
                Test Link: {initialProduct.testLink}
              </p>
            )}
          </div>
        </div>
      )}

      {success && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center gap-2">
          <CheckIcon className="w-4 h-4 flex-shrink-0" />
          <span>Product updated successfully! Redirecting...</span>
        </div>
      )}

      <form onSubmit={handleUpdate} className="space-y-6">
        <div className="bg-white p-6 rounded-xl border border-stone-200 shadow-sm space-y-4">
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Product Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Selling Price (₹)
              </label>
              <input
                type="number"
                step="1"
                required
                value={priceRupees}
                onChange={(e) => setPriceRupees(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Comparison MRP (₹)
              </label>
              <input
                type="number"
                step="1"
                value={mrpRupees}
                onChange={(e) => setMrpRupees(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Publication Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'DRAFT' | 'PUBLISHED' | 'ARCHIVED')}
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded bg-white focus:border-brand-maroon focus:outline-none"
              >
                <option value="DRAFT">Draft (Hidden)</option>
                <option value="PUBLISHED">Published (Live on Storefront)</option>
                <option value="ARCHIVED">Archived (Retired)</option>
              </select>
            </div>

            <div className="flex flex-col justify-center gap-2 pt-4">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="isFeatured"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="rounded text-brand-maroon focus:ring-brand-maroon"
                />
                <label htmlFor="isFeatured" className="text-xs text-stone-800 font-medium cursor-pointer">
                  Feature on Homepage Showcase
                </label>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="isGenuineMrp"
                  data-testid="admin-is-genuine-mrp"
                  checked={isGenuineMrp}
                  onChange={(e) => setIsGenuineMrp(e.target.checked)}
                  className="rounded text-brand-maroon focus:ring-brand-maroon"
                />
                <label htmlFor="isGenuineMrp" className="text-xs text-stone-800 font-medium cursor-pointer">
                  MRP is genuine (show strike-through MRP &amp; discount)
                </label>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Short Description</label>
            <input
              type="text"
              value={shortDescription}
              onChange={(e) => setShortDescription(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none mb-3"
            />
            <label className="block text-xs font-semibold text-stone-700 mb-1">Description</label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-stone-100">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">URL Slug</label>
              <input
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                data-testid="admin-product-slug"
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none font-mono"
              />
              <p className="text-[11px] text-stone-500 mt-1">Changing the slug creates a 301/308 redirect from the old URL.</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Scheduled Publish (optional)</label>
              <input
                type="datetime-local"
                value={publishAt}
                onChange={(e) => setPublishAt(e.target.value)}
                data-testid="admin-product-publish-at"
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Materials &amp; Finish</label>
              <input
                type="text"
                value={materialsFinish}
                onChange={(e) => setMaterialsFinish(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">COD Eligibility Override</label>
              <select
                value={codEligibility}
                onChange={(e) => setCodEligibility(e.target.value as 'INHERIT' | 'ALLOWED' | 'BLOCKED')}
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
              >
                <option value="INHERIT">Inherit store rules</option>
                <option value="ALLOWED">Always allow (within store cap)</option>
                <option value="BLOCKED">Block COD for this product</option>
              </select>
            </div>
            {(actorRole === 'SUPER_ADMIN' || actorRole === 'STORE_MANAGER') && (
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Cost Price (INR, internal only)</label>
                <input
                  type="number"
                  step="0.01"
                  value={costRupees}
                  onChange={(e) => setCostRupees(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
                />
              </div>
            )}
            <div className="flex items-center gap-3 pt-4">
              <input
                type="checkbox"
                id="isMadeToOrder"
                checked={isMadeToOrder}
                onChange={(e) => setIsMadeToOrder(e.target.checked)}
                className="rounded text-brand-maroon focus:ring-brand-maroon"
              />
              <label htmlFor="isMadeToOrder" className="text-xs text-stone-800 font-medium">
                Made to Order
              </label>
              {isMadeToOrder && (
                <input
                  type="number"
                  min={1}
                  placeholder="Lead days"
                  value={leadTimeDays}
                  onChange={(e) => setLeadTimeDays(e.target.value)}
                  className="w-24 px-2 py-1 text-xs border border-stone-300 rounded"
                />
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Tags (comma-separated)</label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="bridal, kundan, silk-thread"
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Weight (grams)</label>
              <input
                type="number"
                min={0}
                value={weightGrams}
                onChange={(e) => setWeightGrams(e.target.value)}
                placeholder="e.g. 120"
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">SEO Title</label>
              <input
                type="text"
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">SEO Description</label>
              <input
                type="text"
                value={seoDescription}
                onChange={(e) => setSeoDescription(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded focus:border-brand-maroon focus:outline-none"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-stone-100 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="block text-xs font-semibold text-stone-700">Product Photos ({images.length})</label>
                <span
                  data-testid="product-photos-checklist"
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    images.length >= 3
                      ? 'bg-emerald-100 text-emerald-900'
                      : images.length >= 1
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-rose-100 text-rose-900'
                  }`}
                >
                  Photos {images.length}/4 {images.length < 3 ? '(add more angles)' : 'Ready'}
                </span>
              </div>
              <label className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 border border-stone-300 rounded text-xs font-semibold text-stone-800 cursor-pointer">
                {uploadingPhoto ? 'Uploading...' : 'Upload Photo (WebP/JPEG/PNG)'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  className="hidden"
                  disabled={uploadingPhoto}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setUploadingPhoto(true);
                    setError(null);
                    try {
                      const fd = new FormData();
                      fd.append('file', file);
                      fd.append('productId', id);
                      const upRes = await fetch('/api/admin/media/upload', { method: 'POST', body: fd });
                      const upData = await upRes.json().catch(() => ({}));
                      if (!upRes.ok) throw new Error(upData.error || 'Upload failed');
                      if (upData.image) {
                        setImages((prev) => [...prev, upData.image]);
                      }
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Photo upload failed');
                    } finally {
                      setUploadingPhoto(false);
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            </div>
            {images.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                {images.map((img, idx) => (
                  <div key={img.id} className="relative border border-stone-200 rounded-lg p-2 bg-stone-50 space-y-1.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img.url} alt={img.altText || name} className="w-full h-24 object-cover rounded" />
                    <input
                      type="text"
                      defaultValue={img.altText || ''}
                      placeholder="Alt text..."
                      aria-label={`Alt text for photo ${idx + 1}`}
                      onBlur={async (e) => {
                        const val = e.target.value.trim();
                        await fetch(`/api/admin/media/${img.id}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ altText: val }),
                        });
                        setImages((prev) => prev.map((x) => (x.id === img.id ? { ...x, altText: val } : x)));
                      }}
                      className="w-full px-2 py-1 text-[11px] border border-stone-300 rounded bg-white"
                    />
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        disabled={img.isPrimary}
                        onClick={async () => {
                          const res = await fetch(`/api/admin/media/${img.id}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ isPrimary: true }),
                          });
                          if (res.ok) {
                            setImages((prev) => prev.map((x) => ({ ...x, isPrimary: x.id === img.id })));
                          }
                        }}
                        className={`px-2 py-1 rounded text-[10px] font-semibold ${
                          img.isPrimary ? 'bg-brand-maroon text-white' : 'bg-white border border-stone-300 text-stone-700'
                        }`}
                      >
                        {img.isPrimary ? 'Primary' : 'Set Primary'}
                      </button>
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            const prevImg = images[idx - 1];
                            if (!prevImg) return;
                            await Promise.all([
                              fetch(`/api/admin/media/${img.id}`, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ displayOrder: idx - 1 }),
                              }),
                              fetch(`/api/admin/media/${prevImg.id}`, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ displayOrder: idx }),
                              }),
                            ]);
                            setImages((prev) => {
                              const copy = [...prev];
                              const item = copy.splice(idx, 1)[0];
                              if (item) copy.splice(idx - 1, 0, item);
                              return copy;
                            });
                          }}
                          className="px-1.5 py-1 rounded text-[10px] bg-white border border-stone-300 text-stone-700"
                        >
                          &larr;
                        </button>
                      )}
                      {idx < images.length - 1 && (
                        <button
                          type="button"
                          onClick={async () => {
                            const nextImg = images[idx + 1];
                            if (!nextImg) return;
                            await Promise.all([
                              fetch(`/api/admin/media/${img.id}`, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ displayOrder: idx + 1 }),
                              }),
                              fetch(`/api/admin/media/${nextImg.id}`, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ displayOrder: idx }),
                              }),
                            ]);
                            setImages((prev) => {
                              const copy = [...prev];
                              const item = copy.splice(idx, 1)[0];
                              if (item) copy.splice(idx + 1, 0, item);
                              return copy;
                            });
                          }}
                          className="px-1.5 py-1 rounded text-[10px] bg-white border border-stone-300 text-stone-700"
                        >
                          &rarr;
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          const delRes = await fetch(`/api/admin/media/${img.id}`, { method: 'DELETE' });
                          const delData = await delRes.json().catch(() => ({}));
                          if (!delRes.ok) {
                            setError(delData.error || 'Could not remove photo');
                            return;
                          }
                          setImages((prev) => prev.filter((x) => x.id !== img.id));
                      }}
                      className="mt-1 w-full py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 rounded"
                    >
                      Remove
                    </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <Link
            href="/admin/products"
            className="px-5 py-2.5 border border-stone-300 rounded text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={loading || success}
            className="px-6 py-2.5 bg-brand-maroon text-white rounded text-xs font-semibold hover:bg-brand-deepMaroon transition-all shadow disabled:opacity-50"
          >
            {loading ? 'Saving...' : 'Update Piece Details'}
          </button>
        </div>
      </form>

      {actorRole === 'SUPER_ADMIN' && (
        <div className="bg-red-50/70 border border-red-200 rounded-xl p-6 space-y-3" data-testid="product-danger-zone">
          <h2 className="text-sm font-semibold text-red-900">Danger Zone — Permanent Delete</h2>
          <p className="text-xs text-red-800">
            Permanently deletes this product, variants, and stored photos. Blocked (HTTP 409) if referenced by any order or quote.
          </p>
          {deleteError && (
            <div className="p-2.5 bg-white border border-red-300 rounded text-xs text-red-700">{deleteError}</div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              placeholder={`Type "${product.name}" to confirm`}
              value={deleteConfirmName}
              onChange={(e) => setDeleteConfirmName(e.target.value)}
              className="px-3 py-2 text-xs border border-red-300 rounded bg-white"
            />
            <input
              type="text"
              placeholder="Reason for permanent deletion (min 5 chars)"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              className="px-3 py-2 text-xs border border-red-300 rounded bg-white"
            />
            <input
              type="password"
              placeholder="Admin password (if re-auth required)"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              className="px-3 py-2 text-xs border border-red-300 rounded bg-white"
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
                const delRes = await fetch(`/api/admin/catalog/products/${id}/permanent-delete`, {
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
                window.location.href = '/admin/products';
              } catch (err) {
                setDeleteError(err instanceof Error ? err.message : 'Permanent delete failed');
              } finally {
                setDeleteLoading(false);
              }
            }}
            className="px-4 py-2 bg-red-700 text-white rounded text-xs font-semibold hover:bg-red-800 disabled:opacity-50"
          >
            {deleteLoading ? 'Deleting...' : 'Permanently Delete Product'}
          </button>
        </div>
      )}
    </div>
  );
}
