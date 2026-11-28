'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface ResponsiveColumn<T> {
  key: string;
  header: string;
  /** Primary columns remain visible at all desktop widths; secondary columns collapse into the inline row expander below 1280px (xl). */
  priority?: 'primary' | 'secondary';
  /** Locked columns (e.g. sticky identifier or action controls) cannot be hidden in the column chooser. */
  locked?: boolean;
  stickyLeft?: boolean;
  alignRight?: boolean;
  headerClassName?: string;
  cellClassName?: string;
  renderCell: (row: T, rowIndex: number) => React.ReactNode;
  /** Plain-text label rendered inside the row expander when this column is collapsed or hidden. */
  renderExpanderValue?: (row: T) => React.ReactNode;
}

export interface AdminResponsiveTableProps<T> {
  tableId: string;
  caption: string;
  rows: T[];
  getRowId: (row: T, index: number) => string;
  columns: ResponsiveColumn<T>[];
  loading?: boolean;
  loadingText?: string;
  emptyText?: string;
  enableColumnChooser?: boolean;
  /** Optional mobile card renderer shown below 768px (< md). If omitted, auto-renders a readable stacked card view. */
  renderMobileCard?: (row: T, index: number) => React.ReactNode;
  mobileCardsTestId?: string;
  tableTestId?: string;
  desktopWrapperClassName?: string;
  desktopOnly?: boolean;
}

export function TruncatedCell({
  text,
  maxWidthClass = 'max-w-[260px]',
  className = '',
}: {
  text: string;
  maxWidthClass?: string;
  className?: string;
}) {
  return (
    <span
      title={text}
      aria-label={text}
      className={`block truncate ${maxWidthClass} ${className}`}
    >
      {text}
    </span>
  );
}

/**
 * Responsive admin data table:
 * - Sticky first column (`stickyLeft` / col 0)
 * - Dynamic horizontal scroll shadow indicators
 * - Keyboard scrolling (`Shift + wheel`, Left/Right arrow keys on focused scroll region)
 * - Deliberately skips unsafe mouse drag-to-scroll so selecting IDs/UTRs and clicking row buttons remains crisp
 * - Secondary columns collapse below 1280px (xl) into a toggleable row expander
 * - Column chooser persisted in localStorage
 * - Mobile card stack below 768px
 */
export function AdminResponsiveTable<T>({
  tableId,
  caption,
  rows,
  getRowId,
  columns,
  loading = false,
  loadingText = 'Loading records...',
  emptyText = 'No records found.',
  enableColumnChooser = true,
  renderMobileCard,
  mobileCardsTestId,
  tableTestId,
  desktopWrapperClassName = '',
  desktopOnly = false,
}: AdminResponsiveTableProps<T>) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const chooserRef = useRef<HTMLDivElement | null>(null);

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [isBelowXl, setIsBelowXl] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [chooserOpen, setChooserOpen] = useState(false);
  const [hiddenCols, setHiddenCols] = useState<Record<string, boolean>>({});

  const storageKey = `nava_table_cols_${tableId}`;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          setHiddenCols(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, [storageKey]);

  useEffect(() => {
    const mqXl = window.matchMedia('(max-width: 1279px)');
    const mqMob = window.matchMedia('(max-width: 767px)');
    const update = () => {
      setIsBelowXl(mqXl.matches);
      setIsMobileViewport(mqMob.matches);
    };
    update();
    mqXl.addEventListener('change', update);
    mqMob.addEventListener('change', update);
    return () => {
      mqXl.removeEventListener('change', update);
      mqMob.removeEventListener('change', update);
    };
  }, []);

  const updateScrollShadows = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    updateScrollShadows();
    const onResize = () => updateScrollShadows();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [updateScrollShadows, rows.length, hiddenCols, isBelowXl]);

  useEffect(() => {
    if (!chooserOpen) return;
    const onDown = (e: MouseEvent) => {
      if (chooserRef.current && !chooserRef.current.contains(e.target as Node)) {
        setChooserOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setChooserOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [chooserOpen]);

  const toggleColumnVisibility = (key: string) => {
    setHiddenCols((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const resetColumns = () => {
    setHiddenCols({});
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
  };

  const userVisibleColumns = useMemo(
    () => columns.filter((col) => col.locked || !hiddenCols[col.key]),
    [columns, hiddenCols]
  );

  const hasSecondaryCols = useMemo(
    () => userVisibleColumns.some((col) => col.priority === 'secondary'),
    [userVisibleColumns]
  );

  const hasHiddenByChooser = useMemo(
    () => columns.some((col) => !col.locked && hiddenCols[col.key] && col.renderExpanderValue),
    [columns, hiddenCols]
  );

  const showExpanderCol = (isBelowXl && hasSecondaryCols) || hasHiddenByChooser;

  const hiddenCount = useMemo(
    () => columns.filter((col) => !col.locked && hiddenCols[col.key]).length,
    [columns, hiddenCols]
  );

  const toggleRowExpanded = (id: string) => {
    setExpandedRows((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || !e.shiftKey) return;
    if (el.scrollWidth > el.clientWidth) {
      el.scrollLeft += e.deltaY;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== scrollRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    if (e.key === 'ArrowRight') {
      el.scrollBy({ left: 120, behavior: 'smooth' });
    } else if (e.key === 'ArrowLeft') {
      el.scrollBy({ left: -120, behavior: 'smooth' });
    }
  };

  return (
    <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden min-w-0">
      {enableColumnChooser && (
        <div className="px-4 py-2.5 border-b border-stone-100 bg-stone-50/70 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-stone-700">{caption}</span>
          <div className="flex items-center gap-2 relative" ref={chooserRef}>
            {hiddenCount > 0 && (
              <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                {hiddenCount} hidden
              </span>
            )}
            <button
              type="button"
              data-testid={`table-column-chooser-btn-${tableId}`}
              aria-haspopup="true"
              aria-expanded={chooserOpen}
              onClick={() => setChooserOpen((v) => !v)}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-100 transition-colors"
            >
              <span>Columns</span>
            </button>
            {chooserOpen && (
              <div
                data-testid={`table-column-chooser-menu-${tableId}`}
                className="absolute right-0 top-full mt-1.5 w-60 bg-white border border-stone-200 rounded-xl shadow-xl z-40 p-3 space-y-2 text-[13px]"
              >
                <div className="flex items-center justify-between border-b border-stone-100 pb-1.5">
                  <span className="text-xs font-semibold text-stone-900">Visible Columns</span>
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      onClick={resetColumns}
                      className="text-xs font-semibold text-brand-maroon hover:underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <div className="space-y-1 max-h-64 overflow-y-auto">
                  {columns
                    .filter((c) => !c.locked)
                    .map((col) => {
                      const checked = !hiddenCols[col.key];
                      return (
                        <label
                          key={col.key}
                          className="flex items-center gap-2 py-1 px-1.5 rounded hover:bg-stone-50 cursor-pointer text-xs text-stone-800"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            data-testid={`table-col-toggle-${tableId}-${col.key}`}
                            onChange={() => toggleColumnVisibility(col.key)}
                            className="rounded border-stone-300 text-brand-maroon"
                          />
                          <span className="truncate">{col.header}</span>
                        </label>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="p-10 text-center text-[13px] text-stone-700">{loadingText}</div>
      ) : rows.length === 0 ? (
        <div className="p-10 text-center text-[13px] text-stone-700">{emptyText}</div>
      ) : !desktopOnly && isMobileViewport ? (
          <div className="md:hidden divide-y divide-stone-200" data-testid={mobileCardsTestId}>
            {rows.map((row, idx) => {
              const id = getRowId(row, idx);
              if (renderMobileCard) {
                return <React.Fragment key={id}>{renderMobileCard(row, idx)}</React.Fragment>;
              }
              return (
                <div key={id} className="p-4 space-y-2 text-[13px] bg-white">
                  {userVisibleColumns.map((col) => (
                    <div
                      key={col.key}
                      className={
                        col.alignRight
                          ? 'pt-2 border-t border-stone-100 flex flex-wrap gap-2 justify-end'
                          : 'flex items-start justify-between gap-3'
                      }
                    >
                      {!col.alignRight && (
                        <span className="text-xs font-semibold text-stone-600 shrink-0">
                          {col.header}
                        </span>
                      )}
                      <div className="text-stone-900 min-w-0 break-words">
                        {col.renderCell(row, idx)}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
      ) : (
          <div className={`hidden md:block relative ${desktopWrapperClassName}`}>
            {canScrollLeft && (
              <div
                aria-hidden="true"
                data-testid={`table-scroll-shadow-left-${tableId}`}
                className="pointer-events-none absolute inset-y-0 left-0 w-5 z-20 bg-gradient-to-r from-stone-900/10 to-transparent"
              />
            )}
            {canScrollRight && (
              <div
                aria-hidden="true"
                data-testid={`table-scroll-shadow-right-${tableId}`}
                className="pointer-events-none absolute inset-y-0 right-0 w-6 z-20 bg-gradient-to-l from-stone-900/15 to-transparent"
              />
            )}
            <div
              ref={scrollRef}
              onScroll={updateScrollShadows}
              onWheel={handleWheel}
              onKeyDown={handleKeyDown}
              tabIndex={0}
              role="region"
              aria-label={caption}
              data-testid={`table-scroll-region-${tableId}`}
              className="overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-maroon/40"
            >
              <table
                className="w-full text-left text-[13px] border-collapse"
                data-testid={tableTestId}
              >
                <thead>
                  <tr className="bg-stone-50 text-stone-800 font-semibold border-b border-stone-200">
                    {userVisibleColumns.map((col, colIdx) => {
                      const isSticky = col.stickyLeft ?? colIdx === 0;
                      const secondaryHideClass =
                        col.priority === 'secondary' ? 'hidden xl:table-cell' : '';
                      return (
                        <th
                          key={col.key}
                          className={`p-3.5 whitespace-nowrap ${
                            col.alignRight ? 'text-right' : ''
                          } ${
                            isSticky
                              ? 'sticky left-0 z-10 bg-stone-50 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]'
                              : ''
                          } ${secondaryHideClass} ${col.headerClassName || ''}`}
                        >
                          {col.header}
                        </th>
                      );
                    })}
                    {showExpanderCol && (
                      <th className="p-3.5 text-right whitespace-nowrap w-16">More</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-stone-800">
                  {rows.map((row, idx) => {
                    const rowId = getRowId(row, idx);
                    const isExpanded = Boolean(expandedRows[rowId]);
                    const detailColumns = columns.filter(
                      (c) =>
                        ((isBelowXl && c.priority === 'secondary') ||
                          (!c.locked && hiddenCols[c.key])) &&
                        (c.renderExpanderValue || true)
                    );
                    const visibleColSpan =
                      userVisibleColumns.length + (showExpanderCol ? 1 : 0);

                    return (
                      <React.Fragment key={rowId}>
                        <tr className="hover:bg-stone-50/70 transition-colors">
                          {userVisibleColumns.map((col, colIdx) => {
                            const isSticky = col.stickyLeft ?? colIdx === 0;
                            const secondaryHideClass =
                              col.priority === 'secondary' ? 'hidden xl:table-cell' : '';
                            return (
                              <td
                                key={col.key}
                                className={`p-3.5 align-top ${
                                  col.alignRight ? 'text-right' : ''
                                } ${
                                  isSticky
                                    ? 'sticky left-0 z-10 bg-white shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]'
                                    : ''
                                } ${secondaryHideClass} ${col.cellClassName || ''}`}
                              >
                                {col.renderCell(row, idx)}
                              </td>
                            );
                          })}
                          {showExpanderCol && (
                            <td className="p-3.5 text-right align-top whitespace-nowrap">
                              <button
                                type="button"
                                data-testid={`table-row-expand-btn-${tableId}-${rowId}`}
                                aria-expanded={isExpanded}
                                onClick={() => toggleRowExpanded(rowId)}
                                className="px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-brand-maroon bg-brand-cream/60 hover:bg-brand-cream rounded border border-brand-sand"
                              >
                                {isExpanded ? 'Less' : 'More'}
                              </button>
                            </td>
                          )}
                        </tr>
                        {isExpanded && showExpanderCol && detailColumns.length > 0 && (
                          <tr
                            className="bg-stone-50/90"
                            data-testid={`table-row-expanded-${tableId}-${rowId}`}
                          >
                            <td colSpan={visibleColSpan} className="p-4">
                              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                                {detailColumns.map((col) => (
                                  <div
                                    key={col.key}
                                    className="bg-white p-2.5 rounded border border-stone-200 min-w-0"
                                  >
                                    <dt className="font-semibold text-stone-600 mb-1">
                                      {col.header}
                                    </dt>
                                    <dd className="text-stone-900 break-words">
                                      {col.renderExpanderValue
                                        ? col.renderExpanderValue(row)
                                        : col.renderCell(row, idx)}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
      )}
    </div>
  );
}
