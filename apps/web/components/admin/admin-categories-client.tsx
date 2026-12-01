'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AdminResponsiveTable,
  type ResponsiveColumn,
} from '@/components/admin/admin-responsive-table';
import { uploadMediaFormData } from '@/lib/client-upload';

interface CategoryItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl?: string | null;
  displayOrder?: number;
  productCount?: number;
  parentId: string | null;
  hsnCode?: string | null;
  isActive: boolean;
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

function normalizeCategoryCompare(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(s)\b/g, '')
    .replace(/ies\b/g, 'y')
    .replace(/es\b/g, '')
    .replace(/s\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function AdminCategoriesPage() {
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [gstStatus, setGstStatus] = useState<'none' | 'composition' | 'regular'>('none');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [displayOrder, setDisplayOrder] = useState('1');
  const [hsnCode, setHsnCode] = useState('7117');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Merge modal state
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [merging, setMerging] = useState(false);

  const showHsnField = gstStatus !== 'none';

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/catalog/categories');
      if (res.ok) {
        const data = await res.json();
        setCategories(data.categories || []);
        if (data.gstStatus) {
          setGstStatus(data.gstStatus);
        }
      }
    } catch {
      // handled in UI
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const nearDuplicateCategory = useMemo(() => {
    const normInput = normalizeCategoryCompare(name);
    if (!normInput || normInput.length < 3) return null;
    return (
      categories.find((cat) => {
        if (cat.id === editingId) return false;
        const normExisting = normalizeCategoryCompare(cat.name);
        if (!normExisting) return false;
        return (
          normExisting === normInput ||
          normExisting.includes(normInput) ||
          normInput.includes(normExisting)
        );
      }) || null
    );
  }, [categories, editingId, name]);

  const nextSortOrder = useMemo(() => {
    const max = categories.reduce((m, c) => Math.max(m, c.displayOrder ?? 0), 0);
    return max + 1;
  }, [categories]);

  const openCreateModal = () => {
    setEditingId(null);
    setName('');
    setSlug('');
    setDescription('');
    setImageUrl('');
    setDisplayOrder(String(nextSortOrder));
    setHsnCode('7117');
    setEditorOpen(true);
  };

  const openEditModal = (cat: CategoryItem) => {
    setEditingId(cat.id);
    setName(cat.name);
    setSlug(cat.slug);
    setDescription(cat.description || '');
    setImageUrl(cat.imageUrl || '');
    setDisplayOrder(String(cat.displayOrder ?? 0));
    setHsnCode(cat.hsnCode || '7117');
    setEditorOpen(true);
  };

  const openMergeModal = (initialSourceId?: string) => {
    const activeList = categories.filter((c) => c.isActive);
    const defaultSource = initialSourceId || activeList[activeList.length - 1]?.id || '';
    const defaultTarget = activeList.find((c) => c.id !== defaultSource)?.id || '';
    setMergeSourceId(defaultSource);
    setMergeTargetId(defaultTarget);
    setMergeOpen(true);
  };

  const handleImageUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED_TYPES.has(file.type)) {
      setMessage({ type: 'err', text: 'Unsupported file type: only JPG, PNG, WebP, or AVIF images are allowed.' });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setMessage({ type: 'err', text: 'File too large: category image must be 8 MB or smaller.' });
      return;
    }
    setUploadingImage(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const result = await uploadMediaFormData('/api/admin/media/upload', formData);
      const uploadedImage = result.ok ? (result.data.image as { url?: string; thumbUrl?: string } | undefined) : undefined;
      if (!result.ok || !uploadedImage?.url) {
        setMessage({ type: 'err', text: result.ok ? 'Could not upload category image.' : result.error });
      } else {
        setImageUrl(uploadedImage.thumbUrl || uploadedImage.url);
      }
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);

    try {
      const parsedOrder = Math.max(0, parseInt(displayOrder, 10) || 0);
      const payload: Record<string, unknown> = {
        name: name.trim(),
        description: description.trim() || undefined,
        imageUrl: imageUrl.trim() || null,
        displayOrder: parsedOrder,
      };
      if (!editingId && slug.trim()) {
        payload.slug = slug.trim();
      }
      if (showHsnField) {
        payload.hsnCode = hsnCode.trim() || '7117';
      }

      const res = await fetch(
        editingId
          ? `/api/admin/catalog/categories/${editingId}`
          : '/api/admin/catalog/categories',
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setMessage({ type: 'err', text: data.error || 'Could not save category.' });
      } else {
        setMessage({
          type: 'ok',
          text: editingId
            ? `Category "${data.category?.name || name}" updated.`
            : `Category "${data.category?.name || name}" added.`,
        });
        setEditorOpen(false);
        await fetchCategories();
      }
    } catch {
      setMessage({ type: 'err', text: 'Network error saving category.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveToggle = async (cat: CategoryItem) => {
    try {
      const res = await fetch(`/api/admin/catalog/categories/${cat.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !cat.isActive }),
      });
      if (res.ok) {
        setMessage({
          type: 'ok',
          text: cat.isActive ? `Archived "${cat.name}".` : `Restored "${cat.name}".`,
        });
        await fetchCategories();
      }
    } catch {
      setMessage({ type: 'err', text: 'Could not update category visibility.' });
    }
  };

  const handleMergeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) return;
    setMerging(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/catalog/categories/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: mergeSourceId, targetId: mergeTargetId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage({ type: 'err', text: data.error || 'Could not merge categories.' });
      } else {
        setMessage({
          type: 'ok',
          text: `Merged "${data.sourceCategory?.name}" into "${data.targetCategory?.name}" (${data.mergedProductsCount || 0} pieces reassigned).`,
        });
        setMergeOpen(false);
        await fetchCategories();
      }
    } catch {
      setMessage({ type: 'err', text: 'Network error merging categories.' });
    } finally {
      setMerging(false);
    }
  };

  const columns: ResponsiveColumn<CategoryItem>[] = [
    {
      key: 'name',
      header: 'Category',
      stickyLeft: true,
      locked: true,
      priority: 'primary',
      renderCell: (cat) => (
        <div className="flex items-center gap-3 min-w-[190px]">
          {cat.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cat.imageUrl}
              alt={cat.name}
              className="w-10 h-10 rounded-md object-cover border border-stone-200 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-md bg-stone-100 border border-stone-200 flex items-center justify-center text-[12px] font-semibold text-stone-600 shrink-0">
              {cat.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="font-semibold text-[13px] text-stone-900">{cat.name}</p>
            <p className="text-[12px] font-mono text-stone-600">/{cat.slug}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'order',
      header: 'Sort Order',
      priority: 'primary',
      renderCell: (cat) => (
        <span className="font-mono text-[13px] text-stone-800 bg-stone-100 px-2.5 py-0.5 rounded">
          #{cat.displayOrder ?? 0}
        </span>
      ),
    },
    ...(showHsnField
      ? [
          {
            key: 'hsn',
            header: 'HSN',
            priority: 'secondary' as const,
            renderExpanderValue: (cat: CategoryItem) => cat.hsnCode || '7117',
            renderCell: (cat: CategoryItem) => (
              <span
                data-testid={`category-hsn-${cat.slug}`}
                className="font-mono text-[13px] bg-stone-100 px-2 py-0.5 rounded text-stone-700"
              >
                {cat.hsnCode || '7117'}
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'pieces',
      header: 'Pieces',
      priority: 'primary',
      renderCell: (cat) => (
        <span className="text-[13px] font-medium text-stone-800">{cat.productCount ?? 0}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      priority: 'primary',
      renderCell: (cat) => (
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-semibold border ${
            cat.isActive
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-stone-100 text-stone-700 border-stone-200'
          }`}
        >
          {cat.isActive ? 'Active' : 'Archived'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      alignRight: true,
      locked: true,
      priority: 'primary',
      renderCell: (cat) => (
        <div className="inline-flex items-center justify-end gap-2">
          <button
            type="button"
            data-testid={`edit-category-btn-${cat.slug}`}
            onClick={() => openEditModal(cat)}
            className="min-h-[36px] px-3 py-1 rounded border border-stone-300 bg-white text-stone-800 text-[13px] font-semibold hover:bg-stone-50 cursor-pointer"
          >
            Edit
          </button>
          <button
            type="button"
            data-testid={`merge-category-btn-${cat.slug}`}
            onClick={() => openMergeModal(cat.id)}
            className="min-h-[36px] px-3 py-1 rounded border border-stone-300 bg-white text-stone-800 text-[13px] font-semibold hover:bg-stone-50 cursor-pointer"
          >
            Merge
          </button>
          <button
            type="button"
            data-testid={`toggle-category-btn-${cat.slug}`}
            onClick={() => handleArchiveToggle(cat)}
            className="min-h-[36px] px-3 py-1 rounded border border-stone-300 bg-white text-stone-700 text-[13px] font-semibold hover:bg-stone-100 cursor-pointer"
          >
            {cat.isActive ? 'Archive' : 'Restore'}
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-stone-900">Categories</h1>
          <p className="text-[13px] text-stone-600 mt-1">
            Organize storefront navigation order, upload category photos, archive unused groups, or merge duplicate categories cleanly.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="open-merge-categories-btn"
            onClick={() => openMergeModal()}
            className="min-h-[44px] px-4 py-2 border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 rounded-md text-[13px] font-semibold cursor-pointer"
          >
            Merge Categories
          </button>
          <button
            type="button"
            data-testid="open-create-category-btn"
            onClick={openCreateModal}
            className="min-h-[44px] px-5 py-2 bg-brand-maroon hover:bg-brand-maroon-dark text-white rounded-md text-[13px] font-semibold shadow-sm transition-colors cursor-pointer"
          >
            + Add Category
          </button>
        </div>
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

      <AdminResponsiveTable<CategoryItem>
        tableId="admin-categories"
        caption="Catalog categories"
        columns={columns}
        rows={categories}
        getRowId={(cat) => cat.id}
        loading={loading}
        loadingText="Loading categories..."
        emptyText="No categories found. Add your first category above."
        renderMobileCard={(cat) => (
          <div
            key={cat.id}
            className="bg-white rounded-xl border border-stone-200 p-4 space-y-3 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {cat.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={cat.imageUrl}
                    alt={cat.name}
                    className="w-11 h-11 rounded-md object-cover border border-stone-200 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-md bg-stone-100 border border-stone-200 flex items-center justify-center text-[13px] font-semibold text-stone-600 shrink-0">
                    {cat.name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-stone-900 truncate">{cat.name}</p>
                  <p className="text-[13px] text-stone-600">
                    Order #{cat.displayOrder ?? 0} · {cat.productCount ?? 0} pieces
                  </p>
                </div>
              </div>
              <span
                className={`text-[12px] font-semibold px-2.5 py-0.5 rounded-full border shrink-0 ${
                  cat.isActive
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                    : 'bg-stone-100 text-stone-700 border-stone-200'
                }`}
              >
                {cat.isActive ? 'Active' : 'Archived'}
              </span>
            </div>

            {showHsnField && (
              <p className="text-[13px] font-mono text-stone-700">
                HSN: {cat.hsnCode || '7117'}
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-2 border-t border-stone-100">
              <button
                type="button"
                data-testid={`edit-category-btn-${cat.slug}`}
                onClick={() => openEditModal(cat)}
                className="min-h-[44px] flex-1 px-3 rounded border border-stone-300 text-[13px] font-semibold text-stone-800 cursor-pointer"
              >
                Edit
              </button>
              <button
                type="button"
                data-testid={`merge-category-btn-${cat.slug}`}
                onClick={() => openMergeModal(cat.id)}
                className="min-h-[44px] flex-1 px-3 rounded border border-stone-300 text-[13px] font-semibold text-stone-800 cursor-pointer"
              >
                Merge
              </button>
              <button
                type="button"
                data-testid={`toggle-category-btn-${cat.slug}`}
                onClick={() => handleArchiveToggle(cat)}
                className="min-h-[44px] px-3 rounded border border-stone-300 text-[13px] font-semibold text-stone-700 cursor-pointer"
              >
                {cat.isActive ? 'Archive' : 'Restore'}
              </button>
            </div>
          </div>
        )}
      />

      {/* Create / Edit Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div
            data-testid="category-editor-modal"
            className="bg-white rounded-xl shadow-2xl max-w-lg w-full overflow-hidden border border-stone-200 my-auto"
          >
            <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
              <h3 className="font-serif text-lg font-bold text-stone-900">
                {editingId ? `Edit Category: ${name}` : 'Create Category'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="min-h-[40px] px-3 text-[13px] font-semibold text-stone-600 hover:text-stone-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="p-6 space-y-4 text-[13px]">
              <div>
                <label className="block font-semibold text-stone-800 mb-1">Category Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Silk Thread Bangles"
                  data-testid="category-name-input"
                  className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                />
                {nearDuplicateCategory && (
                  <div
                    data-testid="category-dup-warning"
                    className="mt-2 p-2.5 rounded border border-amber-300 bg-amber-50 text-amber-950 text-[13px]"
                  >
                    Similar category found: &ldquo;{nearDuplicateCategory.name}&rdquo;. You can merge duplicates cleanly from the Merge tool instead.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Sort Order</label>
                  <input
                    type="number"
                    min="0"
                    value={displayOrder}
                    onChange={(e) => setDisplayOrder(e.target.value)}
                    data-testid="category-order-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                {showHsnField && (
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">HSN Code</label>
                    <input
                      type="text"
                      value={hsnCode}
                      onChange={(e) => setHsnCode(e.target.value)}
                      placeholder="7117"
                      data-testid="category-hsn-input"
                      className="w-full font-mono text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                    />
                  </div>
                )}
              </div>

              {!editingId && (
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">
                    Web Link Path (Optional)
                  </label>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="silk-thread-bangles"
                    className="w-full font-mono text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-stone-800 mb-1">Category Image</label>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="min-h-[44px] inline-flex items-center px-4 py-2 rounded-md border border-stone-300 bg-stone-50 hover:bg-stone-100 text-stone-800 font-semibold cursor-pointer">
                    {uploadingImage ? 'Uploading...' : 'Upload Image'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      data-testid="category-image-file-input"
                      onChange={(e) => handleImageUpload(e.target.files?.[0])}
                      className="sr-only"
                    />
                  </label>
                  {imageUrl && (
                    <div className="flex items-center gap-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imageUrl}
                        alt="Category preview"
                        data-testid="category-image-preview"
                        className="w-12 h-12 rounded object-cover border border-stone-200"
                      />
                      <button
                        type="button"
                        onClick={() => setImageUrl('')}
                        className="text-[13px] font-semibold text-rose-700 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-stone-800 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Handwoven silk thread bangles with stone work..."
                  className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div className="pt-4 flex justify-end gap-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-md border border-stone-300 text-stone-700 font-semibold hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || uploadingImage}
                  data-testid="save-category-submit-btn"
                  className="min-h-[44px] px-5 py-2 rounded-md bg-brand-maroon hover:bg-brand-maroon-dark text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? 'Saving...'
                    : editingId
                      ? 'Save Changes'
                      : 'Create Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Merge Categories Modal */}
      {mergeOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div
            data-testid="merge-categories-modal"
            className="bg-white rounded-xl shadow-2xl max-w-md w-full overflow-hidden border border-stone-200 my-auto"
          >
            <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
              <h3 className="font-serif text-lg font-bold text-stone-900">Merge Categories</h3>
              <button
                type="button"
                onClick={() => setMergeOpen(false)}
                className="min-h-[40px] px-3 text-[13px] font-semibold text-stone-600 hover:text-stone-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleMergeSubmit} className="p-6 space-y-4 text-[13px]">
              <p className="text-stone-700 leading-relaxed">
                All pieces and sub-categories in the source category will move into the destination category, and the source category will be archived.
              </p>
              <div>
                <label className="block font-semibold text-stone-800 mb-1">
                  Category to Move &amp; Archive (Source)
                </label>
                <select
                  value={mergeSourceId}
                  onChange={(e) => setMergeSourceId(e.target.value)}
                  data-testid="merge-source-select"
                  className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 min-h-[44px]"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name} ({cat.productCount ?? 0} pieces)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-stone-800 mb-1">
                  Destination Category (Keeps Pieces)
                </label>
                <select
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                  data-testid="merge-target-select"
                  className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 min-h-[44px]"
                >
                  {categories
                    .filter((cat) => cat.id !== mergeSourceId)
                    .map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name} ({cat.productCount ?? 0} pieces)
                      </option>
                    ))}
                </select>
              </div>

              <div className="pt-4 flex justify-end gap-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setMergeOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-md border border-stone-300 text-stone-700 font-semibold hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={merging || !mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId}
                  data-testid="confirm-merge-categories-btn"
                  className="min-h-[44px] px-5 py-2 rounded-md bg-brand-maroon hover:bg-brand-maroon-dark text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {merging ? 'Merging...' : 'Merge & Archive Source'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
