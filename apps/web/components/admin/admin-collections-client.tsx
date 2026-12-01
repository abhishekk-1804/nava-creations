'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { uploadMediaFormData } from '@/lib/client-upload';

interface CollectionProductItem {
  id: string;
  name: string;
  slug: string;
  pricePaise: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  displayOrder: number;
}

interface CollectionItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  coverImageUrl: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  displayOrder: number;
  publishAt?: string | null;
  productCount?: number;
  products?: CollectionProductItem[];
}

interface ProductSummary {
  id: string;
  name: string;
  slug: string;
  pricePaise: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

function toDateTimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatIstDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

export default function AdminCollectionsPage() {
  const [collections, setCollections] = useState<CollectionItem[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<ProductSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PUBLISHED' | 'SCHEDULED' | 'DRAFT' | 'ARCHIVED'>('ALL');
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [status, setStatus] = useState<'DRAFT' | 'PUBLISHED' | 'ARCHIVED'>('DRAFT');
  const [displayOrder, setDisplayOrder] = useState('1');
  const [publishAt, setPublishAt] = useState('');
  const [orderedProductIds, setOrderedProductIds] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [colRes, prodRes] = await Promise.all([
        fetch('/api/admin/catalog/collections'),
        fetch('/api/admin/catalog/products?list=summary'),
      ]);
      if (colRes.ok) {
        const data = await colRes.json();
        setCollections(data.collections || []);
      }
      if (prodRes.ok) {
        const pData = await prodRes.json();
        setCatalogProducts(pData.products || []);
      }
    } catch {
      // handled in UI
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const nonArchivedCollections = useMemo(
    () => collections.filter((c) => c.status !== 'ARCHIVED'),
    [collections]
  );

  const nextAvailableOrder = useMemo(() => {
    const max = nonArchivedCollections.reduce(
      (m, c) => (c.displayOrder > m ? c.displayOrder : m),
      0
    );
    return max + 1;
  }, [nonArchivedCollections]);

  const duplicateNameMatch = useMemo(() => {
    const trimmed = name.trim().toLowerCase();
    if (!trimmed) return null;
    return (
      collections.find(
        (c) => c.id !== editingId && c.name.trim().toLowerCase() === trimmed
      ) || null
    );
  }, [collections, editingId, name]);

  const displayOrderConflict = useMemo(() => {
    if (status === 'ARCHIVED') return null;
    const parsed = parseInt(displayOrder, 10);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return (
      nonArchivedCollections.find(
        (c) => c.id !== editingId && c.displayOrder === parsed
      ) || null
    );
  }, [nonArchivedCollections, editingId, displayOrder, status]);

  const openCreateModal = () => {
    setEditingId(null);
    setName('');
    setSlug('');
    setDescription('');
    setCoverImageUrl('');
    setStatus('DRAFT');
    setDisplayOrder(String(nextAvailableOrder));
    setPublishAt('');
    setOrderedProductIds([]);
    setProductSearch('');
    setModalOpen(true);
  };

  const openEditModal = (col: CollectionItem) => {
    setEditingId(col.id);
    setName(col.name);
    setSlug(col.slug);
    setDescription(col.description || '');
    setCoverImageUrl(col.coverImageUrl || '');
    setStatus(col.status);
    setDisplayOrder(String(col.displayOrder));
    setPublishAt(toDateTimeLocal(col.publishAt));
    setOrderedProductIds((col.products || []).map((p) => p.id));
    setProductSearch('');
    setModalOpen(true);
  };

  const handleCoverUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED_TYPES.has(file.type)) {
      setMessage({ type: 'err', text: 'Unsupported file type: only JPG, PNG, WebP, or AVIF images are allowed.' });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setMessage({ type: 'err', text: 'File too large: cover photo must be 8 MB or smaller.' });
      return;
    }
    setUploadingCover(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const result = await uploadMediaFormData('/api/admin/media/upload', formData);
      const uploadedImage = result.ok ? (result.data.image as { url?: string; cardUrl?: string } | undefined) : undefined;
      if (!result.ok || !uploadedImage?.url) {
        setMessage({ type: 'err', text: result.ok ? 'Could not upload cover photo.' : result.error });
      } else {
        setCoverImageUrl(uploadedImage.cardUrl || uploadedImage.url);
      }
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSaveCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (displayOrderConflict) return;
    setSubmitting(true);
    setMessage(null);

    try {
      const parsedOrder = Math.max(0, parseInt(displayOrder, 10) || 1);
      const payload = {
        name: name.trim(),
        ...(editingId ? {} : { slug: slug.trim() || undefined }),
        description: description.trim() || undefined,
        coverImageUrl: coverImageUrl.trim() || undefined,
        status,
        displayOrder: parsedOrder,
        publishAt: publishAt ? new Date(publishAt).toISOString() : null,
        productIds: orderedProductIds,
      };

      const res = await fetch(
        editingId
          ? `/api/admin/catalog/collections/${editingId}`
          : '/api/admin/catalog/collections',
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setMessage({ type: 'err', text: data.error || 'Could not save collection.' });
      } else {
        setMessage({
          type: 'ok',
          text: editingId
            ? `Updated "${data.collection?.name || name}" cleanly.`
            : `Created "${data.collection?.name || name}" cleanly.`,
        });
        setModalOpen(false);
        await fetchAll();
      }
    } catch {
      setMessage({ type: 'err', text: 'Network error saving collection.' });
    } finally {
      setSubmitting(false);
    }
  };

  const reorderSessionRef = useRef<{ id: string; lastMoveAt: number } | null>(null);

  const handleSwapOrder = async (colId: string, peerId: string) => {
    try {
      const now = Date.now();
      if (!reorderSessionRef.current || now - reorderSessionRef.current.lastMoveAt > 10_000) {
        const sid =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `reord-${now}-${Math.random().toString(36).slice(2, 8)}`;
        reorderSessionRef.current = { id: sid, lastMoveAt: now };
      } else {
        reorderSessionRef.current.lastMoveAt = now;
      }

      const res = await fetch(`/api/admin/catalog/collections/${colId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          swapWithCollectionId: peerId,
          reorderSessionId: reorderSessionRef.current.id,
        }),
      });
      if (res.ok) {
        await fetchAll();
      }
    } catch {
      setMessage({ type: 'err', text: 'Could not reorder collections.' });
    }
  };

  const handleStatusChange = async (col: CollectionItem, nextStatus: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') => {
    const res = await fetch(`/api/admin/catalog/collections/${col.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage({ type: 'err', text: data.error || 'Could not update collection status.' });
    } else {
      await fetchAll();
    }
  };

  const productMap = useMemo(() => {
    const map = new Map<string, ProductSummary>();
    for (const p of catalogProducts) map.set(p.id, p);
    return map;
  }, [catalogProducts]);

  const availableProductsToPick = useMemo(() => {
    const picked = new Set(orderedProductIds);
    const q = productSearch.trim().toLowerCase();
    return catalogProducts
      .filter((p) => !picked.has(p.id) && (!q || p.name.toLowerCase().includes(q)))
      .slice(0, 20);
  }, [catalogProducts, orderedProductIds, productSearch]);

  const filteredCollections = useMemo(() => {
    const now = Date.now();
    return collections.filter((c) => {
      const isFuture = Boolean(c.publishAt && new Date(c.publishAt).getTime() > now);
      if (statusFilter === 'SCHEDULED') return c.status === 'PUBLISHED' && isFuture;
      if (statusFilter === 'PUBLISHED') return c.status === 'PUBLISHED' && !isFuture;
      if (statusFilter === 'DRAFT') return c.status === 'DRAFT';
      if (statusFilter === 'ARCHIVED') return c.status === 'ARCHIVED';
      return true;
    });
  }, [collections, statusFilter]);

  const moveProductInPicker = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= orderedProductIds.length) return;
    const copy = [...orderedProductIds];
    const tmp = copy[index]!;
    copy[index] = copy[target]!;
    copy[target] = tmp;
    setOrderedProductIds(copy);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-stone-900">Curated Collections</h1>
          <p className="text-[13px] text-stone-600 mt-1">
            Organize seasonal lookbooks with cover photography, scheduled launch times, and custom piece ordering.
          </p>
        </div>
        <button
          type="button"
          data-testid="open-create-collection-btn"
          onClick={openCreateModal}
          className="min-h-[44px] px-5 py-2.5 bg-brand-maroon hover:bg-brand-maroon-dark text-white rounded-md text-[13px] font-semibold shadow-sm transition-colors cursor-pointer"
        >
          + Create Collection
        </button>
      </div>

      {message && (
        <div
          className={`p-3 rounded-lg text-[13px] border ${
            message.type === 'ok'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Filter pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { key: 'ALL', label: 'All' },
            { key: 'PUBLISHED', label: 'Live' },
            { key: 'SCHEDULED', label: 'Scheduled' },
            { key: 'DRAFT', label: 'Draft' },
            { key: 'ARCHIVED', label: 'Archived' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap cursor-pointer ${
              statusFilter === tab.key
                ? 'bg-brand-maroon text-white'
                : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-stone-200 p-10 text-center text-[13px] text-stone-600">
          Loading curated collections...
        </div>
      ) : filteredCollections.length === 0 ? (
        <div className="bg-white rounded-xl border border-stone-200 p-10 text-center text-[13px] text-stone-600">
          No collections found for this filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredCollections.map((col, idx) => {
            const isScheduledFuture =
              col.status === 'PUBLISHED' &&
              col.publishAt &&
              new Date(col.publishAt).getTime() > Date.now();
            const prevCol = idx > 0 ? filteredCollections[idx - 1] : null;
            const nextCol = idx < filteredCollections.length - 1 ? filteredCollections[idx + 1] : null;
            return (
              <div
                key={col.id}
                data-testid={`collection-card-${col.slug}`}
                className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden flex flex-col justify-between hover:border-brand-gold transition-colors"
              >
                <div>
                  <div className="h-44 bg-stone-100 relative overflow-hidden">
                    {col.coverImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={col.coverImageUrl}
                        alt={col.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[13px] text-stone-600 font-medium">
                        No Cover Photo
                      </div>
                    )}
                    <div className="absolute top-3 left-3">
                      <span className="text-[12px] font-mono font-bold px-2.5 py-1 rounded bg-white/95 text-stone-900 shadow-sm">
                        Order #{col.displayOrder}
                      </span>
                    </div>
                    <div className="absolute top-3 right-3">
                      <span
                        className={`text-[12px] font-semibold px-2.5 py-1 rounded shadow-sm ${
                          isScheduledFuture
                            ? 'bg-sky-700 text-white'
                            : col.status === 'PUBLISHED'
                              ? 'bg-emerald-700 text-white'
                              : col.status === 'ARCHIVED'
                                ? 'bg-stone-700 text-white'
                                : 'bg-amber-100 text-amber-950'
                        }`}
                      >
                        {isScheduledFuture
                          ? 'Scheduled'
                          : col.status === 'PUBLISHED'
                            ? 'Published'
                            : col.status === 'ARCHIVED'
                              ? 'Archived'
                              : 'Draft'}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 space-y-2">
                    <h3 className="font-serif text-lg font-bold text-stone-900">{col.name}</h3>
                    <p className="text-[13px] text-stone-600 font-mono">/collections/{col.slug}</p>
                    <p className="text-[13px] text-stone-700 line-clamp-2 min-h-[38px]">
                      {col.description || 'Curated collection of handmade pieces.'}
                    </p>
                    {col.publishAt && (
                      <p className="text-[12px] text-sky-800 font-medium">
                        Launch schedule: {formatIstDateTime(col.publishAt)}
                      </p>
                    )}
                    {col.products && col.products.length > 0 && (
                      <p className="text-[12px] text-stone-600">
                        Top piece: {col.products[0]!.name}
                      </p>
                    )}
                  </div>
                </div>

                <div className="px-5 py-3.5 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-stone-800">
                    {col.productCount || 0} pieces
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {prevCol && col.status !== 'ARCHIVED' && prevCol.status !== 'ARCHIVED' && (
                      <button
                        type="button"
                        onClick={() => handleSwapOrder(col.id, prevCol.id)}
                        className="min-h-[36px] px-2.5 py-1 rounded border border-stone-300 bg-white text-stone-800 text-[12px] font-semibold cursor-pointer"
                        title="Move earlier"
                      >
                        Up
                      </button>
                    )}
                    {nextCol && col.status !== 'ARCHIVED' && nextCol.status !== 'ARCHIVED' && (
                      <button
                        type="button"
                        onClick={() => handleSwapOrder(col.id, nextCol.id)}
                        className="min-h-[36px] px-2.5 py-1 rounded border border-stone-300 bg-white text-stone-800 text-[12px] font-semibold cursor-pointer"
                        title="Move later"
                      >
                        Down
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid={`edit-collection-btn-${col.slug}`}
                      onClick={() => openEditModal(col)}
                      className="min-h-[36px] px-3 py-1 rounded bg-white border border-stone-300 text-[13px] font-semibold text-stone-800 hover:bg-stone-100 cursor-pointer"
                    >
                      Edit
                    </button>
                    {col.status !== 'ARCHIVED' && (
                      <button
                        type="button"
                        onClick={() =>
                          handleStatusChange(
                            col,
                            col.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED'
                          )
                        }
                        className="min-h-[36px] px-3 py-1 rounded bg-white border border-stone-300 text-[13px] font-semibold text-brand-maroon hover:bg-stone-100 cursor-pointer"
                      >
                        {col.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Collection Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div
            data-testid="collection-editor-modal"
            className="bg-white rounded-xl shadow-2xl max-w-2xl w-full overflow-hidden border border-stone-200 my-auto max-h-[92vh] flex flex-col"
          >
            <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h3 className="font-serif text-lg font-bold text-stone-900">
                {editingId ? `Edit Collection: ${name}` : 'Create Curated Collection'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[40px] px-3 text-[13px] font-semibold text-stone-600 hover:text-stone-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveCollection} className="p-6 space-y-5 text-[13px] overflow-y-auto">
              <div>
                <label className="block font-semibold text-stone-800 mb-1">Collection Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Bridal Heirloom Edit 2026"
                  data-testid="collection-name-input"
                  className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                />
                {duplicateNameMatch && (
                  <div
                    data-testid="collection-dup-name-warning"
                    className="mt-2 p-2.5 rounded border border-amber-300 bg-amber-50 text-amber-950 text-[13px]"
                  >
                    A collection named &ldquo;{duplicateNameMatch.name}&rdquo; already exists (Order #
                    {duplicateNameMatch.displayOrder}). Consider editing that collection instead of adding another with the same name.
                  </div>
                )}
              </div>

              {!editingId && (
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">
                    Web Link Slug (Optional)
                  </label>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="bridal-heirloom-edit"
                    className="w-full font-mono text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-stone-800 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Exquisite wedding bridal bangles and kadas..."
                  className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                />
              </div>

              {/* Cover Uploader */}
              <div className="space-y-2">
                <label className="block font-semibold text-stone-800">Cover Photo</label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <label className="min-h-[44px] inline-flex items-center justify-center px-4 py-2 rounded-md border border-stone-300 bg-stone-50 hover:bg-stone-100 text-stone-800 font-semibold cursor-pointer">
                    {uploadingCover ? 'Uploading...' : 'Upload Cover Image'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      data-testid="collection-cover-file-input"
                      onChange={(e) => handleCoverUpload(e.target.files?.[0])}
                      className="sr-only"
                    />
                  </label>
                  {coverImageUrl && (
                    <div className="flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={coverImageUrl}
                        alt="Cover preview"
                        data-testid="collection-cover-preview"
                        className="w-16 h-12 object-cover rounded border border-stone-200"
                      />
                      <button
                        type="button"
                        onClick={() => setCoverImageUrl('')}
                        className="text-[13px] font-semibold text-rose-700 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Visibility</label>
                  <select
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as 'DRAFT' | 'PUBLISHED' | 'ARCHIVED')
                    }
                    data-testid="collection-status-select"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 min-h-[44px]"
                  >
                    <option value="DRAFT">Draft (Hidden)</option>
                    <option value="PUBLISHED">Published</option>
                    <option value="ARCHIVED">Archived</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Display Order *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={displayOrder}
                    onChange={(e) => setDisplayOrder(e.target.value)}
                    data-testid="collection-order-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                  {displayOrderConflict && (
                    <p
                      data-testid="collection-order-conflict-error"
                      className="text-[12px] text-rose-700 font-semibold mt-1"
                    >
                      Order #{displayOrder} is used by &ldquo;{displayOrderConflict.name}&rdquo;. Try #{nextAvailableOrder}.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-stone-800 mb-1">
                    Publish Schedule (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={publishAt}
                    onChange={(e) => setPublishAt(e.target.value)}
                    data-testid="collection-publish-at-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              </div>

              {/* Product Ordering Picker */}
              <div className="border-t border-stone-200 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-stone-900">
                    Pieces &amp; Display Order ({orderedProductIds.length})
                  </label>
                  <span className="text-[12px] text-stone-600">
                    Order shown here controls storefront placement
                  </span>
                </div>

                {orderedProductIds.length === 0 ? (
                  <p className="text-[13px] text-stone-600 bg-stone-50 border border-stone-200 rounded p-3">
                    No pieces added yet. Pick pieces below to feature them in this collection.
                  </p>
                ) : (
                  <div
                    data-testid="collection-ordered-products"
                    className="space-y-2 max-h-48 overflow-y-auto pr-1"
                  >
                    {orderedProductIds.map((pid, idx) => {
                      const prod = productMap.get(pid) ||
                        collections
                          .find((c) => c.id === editingId)
                          ?.products?.find((p) => p.id === pid);
                      return (
                        <div
                          key={pid}
                          data-testid={`collection-picked-item-${idx}`}
                          className="flex items-center justify-between gap-2 bg-stone-50 border border-stone-200 rounded-lg px-3 py-2"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-bold text-stone-600 mr-2">
                              #{idx + 1}
                            </span>
                            <span className="font-medium text-stone-900 truncate">
                              {prod?.name || pid}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveProductInPicker(idx, -1)}
                              data-testid={`collection-item-up-${idx}`}
                              className="px-2 py-1 text-[12px] font-semibold border border-stone-300 bg-white rounded disabled:opacity-40 cursor-pointer"
                            >
                              Up
                            </button>
                            <button
                              type="button"
                              disabled={idx === orderedProductIds.length - 1}
                              onClick={() => moveProductInPicker(idx, 1)}
                              data-testid={`collection-item-down-${idx}`}
                              className="px-2 py-1 text-[12px] font-semibold border border-stone-300 bg-white rounded disabled:opacity-40 cursor-pointer"
                            >
                              Down
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setOrderedProductIds((prev) => prev.filter((id) => id !== pid))
                              }
                              className="px-2 py-1 text-[12px] font-semibold text-rose-700 hover:underline cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-2">
                  <input
                    type="search"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Search pieces to add..."
                    data-testid="collection-product-search-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                  <div className="max-h-36 overflow-y-auto border border-stone-200 rounded-lg divide-y divide-stone-100">
                    {availableProductsToPick.length === 0 ? (
                      <p className="p-3 text-[13px] text-stone-600">No more pieces match.</p>
                    ) : (
                      availableProductsToPick.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between px-3 py-2 hover:bg-stone-50"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-stone-900 truncate">{p.name}</p>
                            <p className="text-[12px] text-stone-600">
                              ₹{Math.round(p.pricePaise / 100).toLocaleString('en-IN')} · {p.status}
                            </p>
                          </div>
                          <button
                            type="button"
                            data-testid={`add-piece-to-collection-${p.slug}`}
                            onClick={() => setOrderedProductIds((prev) => [...prev, p.id])}
                            className="px-3 py-1.5 rounded bg-brand-maroon text-white text-[12px] font-semibold shrink-0 cursor-pointer"
                          >
                            + Add
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-4 flex justify-end gap-3 border-t border-stone-100 shrink-0">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-md border border-stone-300 text-stone-700 font-semibold hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || uploadingCover || Boolean(displayOrderConflict)}
                  data-testid="save-collection-submit-btn"
                  className="min-h-[44px] px-5 py-2 rounded-md bg-brand-maroon hover:bg-brand-maroon-dark text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? 'Saving...'
                    : editingId
                      ? 'Save Collection'
                      : 'Create Collection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
