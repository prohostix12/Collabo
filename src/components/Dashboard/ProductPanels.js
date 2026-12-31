import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle, ArrowDownCircle, ArrowUpCircle, Boxes, CheckCircle2, Download, Eye, EyeOff, Film,
  History, Layers, LayoutGrid, List, Package, Pencil, Search, SlidersHorizontal, Trash2, Upload, X, XCircle,
} from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';
import { InventoryHistoryModal, InventoryUploadModal, UploadChangeNote } from './InventoryImport';
import { LOW_STOCK_LIMIT, stockLevel } from '../../utils/stock';

// The Products and Inventory pages, shared by the seller dashboard and the
// admin store dashboard so both look and work the same.

const STATUS_META = {
  pending: { label: 'Pending Review', dot: 'bg-amber-400', text: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-900/20' },
  approved: { label: 'Live', dot: 'bg-emerald-400', text: 'text-emerald-600', bg: 'bg-emerald-50 dark:bg-emerald-900/20' },
  rejected: { label: 'Rejected', dot: 'bg-red-400', text: 'text-red-500', bg: 'bg-red-50 dark:bg-red-900/20' },
};
// Shown instead of "Live" the moment stock hits 0, so the seller sees it's out of stock without
// having to open the Update Stock popover. It reverts to "Live" automatically once stock is restocked.
const OUT_OF_STOCK_META = { label: 'Out of Stock', dot: 'bg-red-400', text: 'text-red-500', bg: 'bg-red-50 dark:bg-red-900/20' };
// Shown when the seller has deactivated an approved listing (is_active=false) — hidden from
// buyers but keeps its stock/order history, distinct from admin rejection.
const INACTIVE_META = { label: 'Inactive', dot: 'bg-red-400', text: 'text-red-500', bg: 'bg-red-50 dark:bg-red-900/20' };

const productStatusMeta = (p) => {
  if (p.status === 'approved' && p.is_active === false) return INACTIVE_META;
  if (p.status === 'approved' && Number(p.stock) <= 0) return OUT_OF_STOCK_META;
  return STATUS_META[p.status] || STATUS_META.pending;
};

export const exportProductsCsv = (rows, filename = 'my-products.csv') => {
  const header = ['ID', 'Name', 'Category', 'Price', 'Sell Price', 'Stock', 'Status'];
  const lines = rows.map(p => [
    p.id, `"${(p.name || '').replace(/"/g, '""')}"`, p.category, p.price, p.discount_price || p.price, p.stock, productStatusMeta(p).label,
  ].join(','));
  const csv = [header.join(','), ...lines].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
};

export const exportInventoryCsv = (rows) => {
  if (!rows?.length) {
    toast.error('No inventory rows to export');
    return;
  }
  const header = ['ID', 'Product Name', 'Category', 'Sell Price', 'Stock', 'Stock Value', 'Stock Health'];
  const lines = rows.map((p) => {
    const stk = Number(p.stock || 0);
    const unit = Number(p.discount_price || p.price || 0);
    const health = { out: 'Out of Stock', low: 'Low Stock', in: 'In Stock' }[stockLevel(stk)];
    return [
      p.id,
      `"${String(p.name || '').replace(/"/g, '""')}"`,
      `"${String(p.category || '').replace(/"/g, '""')}"`,
      unit,
      stk,
      (unit * stk).toFixed(2),
      health,
    ].join(',');
  });
  const csv = [header.join(','), ...lines].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `collabo-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
};

// Downloads the server's CSV of the products matching `params` (every match, not one page).
export const downloadProductsExport = async (params = {}, fallbackName = 'products.csv') => {
  try {
    const res = await api.get('/ecommerce/products/export/', { params, responseType: 'blob', timeout: 120000 });
    const name = (res.headers?.['content-disposition'] || '').match(/filename="([^"]+)"/)?.[1] || fallbackName;
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    toast.error('Could not export. Please try again.');
  }
};

const useDebounced = (value, ms = 300) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
};

// One page of products from the server, plus the totals for the summary cards. Nothing is
// fetched until `enabled`; after that the last page stays on screen while the next loads.
const useServerProducts = ({ enabled, sellerId, params }) => {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [items, setItems] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState(null);
  const [pageKey, setPageKey] = useState(0);
  const [statsKey, setStatsKey] = useState(0);
  const known = useRef(new Map());
  const filterKey = JSON.stringify(params);

  // A new filter starts again from the first page.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    setPage(1);
  }, [filterKey, pageSize]);

  useEffect(() => {
    if (!enabled) return undefined;
    let current = true;
    setLoading(true);
    const query = { ...params, page, page_size: pageSize };
    if (sellerId) query.seller = sellerId;
    api.get('/ecommerce/products/', { params: query })
      .then(res => {
        if (!current) return;
        const rows = res.data.results || res.data;
        rows.forEach(p => known.current.set(p.id, p));
        setItems(rows);
        setCount(res.data.count ?? rows.length);
      })
      .catch(err => {
        if (!current) return;
        // Asking for a page past the end (e.g. after deleting its last product): go back one.
        if (err.response?.status === 404 && page > 1) setPage(p => p - 1);
        else toast.error('Could not load products. Please try again.');
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [enabled, sellerId, filterKey, page, pageSize, pageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!enabled) return undefined;
    let current = true;
    api.get('/ecommerce/products/catalog-stats/', { params: sellerId ? { seller: sellerId } : {} })
      .then(res => { if (current) setStats(res.data); })
      .catch(() => {});
    return () => { current = false; };
  }, [enabled, sellerId, statsKey]);

  const reload = useCallback(() => { setPageKey(k => k + 1); setStatsKey(k => k + 1); }, []);
  const refreshStats = useCallback(() => setStatsKey(k => k + 1), []);
  const replaceItem = useCallback((updated) => {
    known.current.set(updated.id, updated);
    setItems(rows => rows.map(p => (p.id === updated.id ? { ...p, ...updated } : p)));
  }, []);
  const getProduct = useCallback((id) => known.current.get(id), []);

  return {
    items, count, loading, stats, page, setPage, pageSize, setPageSize,
    pageCount: Math.max(1, Math.ceil(count / pageSize)),
    reload, refreshStats, replaceItem, getProduct,
    exportParams: sellerId ? { ...params, seller: sellerId } : params,
  };
};

// Search, filter, view and selection state for ProductsPanel. It lives in the dashboard,
// not the panel, so it survives switching tabs or opening the product form. The server
// does the filtering and sends one page at a time, so any number of products works.
// Products page sort options: label and the server ordering. The id tie-breaker keeps paging stable.
export const PRODUCT_SORTS = {
  newest: ['Newest First', '-id'],
  oldest: ['Oldest First', 'id'],
  updated: ['Recently Updated', '-updated_at,-id'],
  name_asc: ['Name (A–Z)', 'name,id'],
  name_desc: ['Name (Z–A)', '-name,id'],
  price_asc: ['Price: Low to High', 'effective_price,id'],
  price_desc: ['Price: High to Low', '-effective_price,id'],
  stock_asc: ['Stock: Low to High', 'stock,id'],
  stock_desc: ['Stock: High to Low', '-stock,id'],
  best_selling: ['Best Selling', '-purchase_count_annotated,id'],
  top_rated: ['Top Rated', '-rating,id'],
};

export const useProductList = ({ enabled = true, sellerId = null } = {}) => {
  const [productSearch, setProductSearch] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState('all');
  const [productStatusFilter, setProductStatusFilter] = useState('all');
  const [vendorFilter, setVendorFilter] = useState('all');
  // 'all', or 'latest' = only products the latest inventory upload changed.
  const [uploadFilter, setUploadFilter] = useState('all');
  const [productSort, setProductSort] = useState('newest');
  const [selectedProductIds, setSelectedProductIds] = useState([]);
  const [productViewMode, setProductViewMode] = useState('list');
  const [showProductFilters, setShowProductFilters] = useState(false);
  const q = useDebounced(productSearch.trim());

  const params = { ordering: (PRODUCT_SORTS[productSort] || PRODUCT_SORTS.newest)[1], with_upload_changes: 1 };
  if (q) params.q = q;
  if (uploadFilter !== 'all') params.inventory_upload = uploadFilter;
  if (productCategoryFilter !== 'all') params.category = productCategoryFilter;
  if (productStatusFilter !== 'all') params.list_status = productStatusFilter;
  if (vendorFilter !== 'all') params.vendor = vendorFilter;
  const server = useServerProducts({ enabled, sellerId, params });

  return {
    ...server,
    productSearch, setProductSearch, productCategoryFilter, setProductCategoryFilter,
    productStatusFilter, setProductStatusFilter, vendorFilter, setVendorFilter, uploadFilter, setUploadFilter,
    productSort, setProductSort,
    selectedProductIds, setSelectedProductIds, productViewMode, setProductViewMode,
    showProductFilters, setShowProductFilters,
    productCategories: server.stats?.categories || [],
    filteredProducts: server.items,
  };
};

const INVENTORY_ORDERING = {
  stock_asc: 'stock,id', stock_desc: '-stock,id', value_desc: '-stock_value,id', name_asc: 'name,id',
};

// Same for InventoryPanel.
export const useInventoryList = ({ enabled = true, sellerId = null } = {}) => {
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryStockFilter, setInventoryStockFilter] = useState('all');
  const [inventoryCategoryFilter, setInventoryCategoryFilter] = useState('all');
  const [inventorySort, setInventorySort] = useState('name_asc');
  const q = useDebounced(inventorySearch.trim());

  const params = { ordering: INVENTORY_ORDERING[inventorySort] || INVENTORY_ORDERING.name_asc };
  if (q) params.q = q;
  if (inventoryStockFilter !== 'all') params.stock_level = inventoryStockFilter;
  if (inventoryCategoryFilter !== 'all') params.category = inventoryCategoryFilter;
  const server = useServerProducts({ enabled, sellerId, params });
  const s = server.stats;

  return {
    ...server,
    inventorySearch, setInventorySearch, inventoryStockFilter, setInventoryStockFilter,
    inventoryCategoryFilter, setInventoryCategoryFilter, inventorySort, setInventorySort,
    inventoryStats: {
      totalUnits: s?.total_units || 0, totalValue: s?.total_value || 0, skus: s?.total || 0,
      healthy: s?.healthy || 0, low: s?.low_stock || 0, out: s?.out_of_stock || 0,
    },
    filteredInventory: server.items,
    productCategories: s?.categories || [],
  };
};

// "Showing 1–50 of 9,467" with page buttons, under a product table.
const Pager = ({ list, noun = 'products' }) => {
  const { page, setPage, pageCount, pageSize, setPageSize, count, loading } = list;
  if (!count) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, count);
  const btn = 'px-2.5 py-1 rounded-lg border border-slate-200 dark:border-gray-700 text-xs font-semibold text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-gray-700 disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 dark:border-gray-700 text-xs text-slate-500 dark:text-gray-400">
      <span>
        Showing <b className="text-[#0C2538] dark:text-white">{from.toLocaleString('en-IN')}–{to.toLocaleString('en-IN')}</b> of{' '}
        <b className="text-[#0C2538] dark:text-white">{count.toLocaleString('en-IN')}</b> {noun}
        {loading && <span className="ml-2 inline-block w-3 h-3 align-middle border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />}
      </span>
      <div className="flex items-center gap-1.5">
        <select aria-label="Rows per page" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}
          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs font-semibold text-slate-600 dark:text-gray-300">
          {[25, 50, 100].map(n => <option key={n} value={n}>{n} / page</option>)}
        </select>
        <button type="button" className={btn} disabled={page <= 1} onClick={() => setPage(1)} title="First page">«</button>
        <button type="button" className={btn} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span className="px-1.5 font-semibold">Page {page.toLocaleString('en-IN')} of {pageCount.toLocaleString('en-IN')}</span>
        <button type="button" className={btn} disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Next</button>
        <button type="button" className={btn} disabled={page >= pageCount} onClick={() => setPage(pageCount)} title="Last page">»</button>
      </div>
    </div>
  );
};

// vendors, onMedia and onBulkEdit are optional: only the admin dashboard passes them.
export const ProductsPanel = ({
  list, stats, onAdd, onEdit, onToggleActive, togglingActiveId, onDelete, deletingId,
  onBulkDelete, vendors, onMedia, onBulkEdit,
}) => {
  const {
    productSearch, setProductSearch, productCategoryFilter, setProductCategoryFilter,
    productStatusFilter, setProductStatusFilter, vendorFilter, setVendorFilter, uploadFilter, setUploadFilter,
    productSort, setProductSort,
    selectedProductIds, setSelectedProductIds, productViewMode, setProductViewMode,
    showProductFilters, setShowProductFilters, productCategories, filteredProducts, loading,
  } = list;
  const noProductsYet = list.stats?.total === 0;

  return (
      <div className="space-y-4">
        {/* Row 1: 4 Crisp Reference-Style White KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {stats.map(s => (
            <div key={s.label} className="bg-white dark:bg-gray-800 rounded-xl border border-slate-200/80 dark:border-gray-700 px-3.5 py-2.5 shadow-xs hover:shadow-sm transition-shadow">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <s.icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[10px] font-bold tracking-wider uppercase">{s.label}</span>
                </div>
              </div>
              <p className="text-xl font-extrabold text-[#0C2538] dark:text-white leading-tight mt-1">{s.value}</p>
              <div className="flex items-center justify-between gap-2 mt-1.5 pt-1.5 border-t border-slate-100 dark:border-gray-700/70 text-[10px]">
                <span className={`font-semibold truncate ${s.subLeftColor}`}>{s.subLeft}</span>
                <span className="text-slate-400 font-medium shrink-0">{s.subRight}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Main Products Table Card */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs overflow-hidden">
          {/* Unified Toolbar Row (Search + Filter + Grid/List Toggle | Segmented Status Tabs) */}
          {!noProductsYet && (
            <div className="px-4 py-3 border-b border-slate-100 dark:border-gray-700 space-y-2.5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                {/* Left controls */}
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-[200px] max-w-xs">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                    <input
                      type="text"
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      placeholder="Search by name, ID, or category..."
                      className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900 text-[#0C2538] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20 focus:border-[#1B6B6B]"
                    />
                    {productSearch && (
                      <button
                        type="button"
                        onClick={() => setProductSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {vendors && (
                    <select
                      aria-label="Vendor"
                      value={vendorFilter}
                      onChange={(e) => setVendorFilter(e.target.value)}
                      className="max-w-[160px] px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                    >
                      <option value="all">All Vendors</option>
                      {vendors.map(v => <option key={v.id} value={String(v.id)}>{v.name}</option>)}
                    </select>
                  )}

                  <select
                    aria-label="Sort products"
                    value={productSort}
                    onChange={(e) => setProductSort(e.target.value)}
                    className="max-w-[180px] px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                  >
                    {Object.entries(PRODUCT_SORTS).map(([id, [label]]) => <option key={id} value={id}>Sort: {label}</option>)}
                  </select>

                  {/* Filter Toggle Button */}
                  <button
                    type="button"
                    onClick={() => setShowProductFilters(v => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                      showProductFilters || productCategoryFilter !== 'all' || !['all', 'approved', 'pending', 'inactive'].includes(productStatusFilter)
                        ? 'border-[#1B6B6B] bg-[#EAF5F5] text-[#135562] dark:bg-teal-950/50 dark:text-teal-300'
                        : 'border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-slate-600 dark:text-gray-300 hover:bg-slate-50'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Filter</span>
                    {(productCategoryFilter !== 'all' || productStatusFilter !== 'all' || uploadFilter !== 'all') && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#F26B3A]" />
                    )}
                  </button>

                  {/* Grid / List View Switcher */}
                  <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-900 p-0.5">
                    <button
                      type="button"
                      onClick={() => setProductViewMode('grid')}
                      title="Grid view"
                      className={`p-1.5 rounded-lg transition-colors ${
                        productViewMode === 'grid'
                          ? 'bg-white dark:bg-gray-700 text-[#0C2538] dark:text-white shadow-xs'
                          : 'text-slate-400 hover:text-slate-600'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setProductViewMode('list')}
                      title="List view"
                      className={`p-1.5 rounded-lg transition-colors ${
                        productViewMode === 'list'
                          ? 'bg-white dark:bg-gray-700 text-[#0C2538] dark:text-white shadow-xs'
                          : 'text-slate-400 hover:text-slate-600'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Right segmented status tabs */}
                <div className="inline-flex items-center bg-slate-100/90 dark:bg-gray-900 p-1 rounded-xl self-start lg:self-auto overflow-x-auto">
                  {[
                    { key: 'all', label: 'All' },
                    { key: 'approved', label: 'Active' },
                    { key: 'pending', label: 'Drafts' },
                    { key: 'inactive', label: 'Archived' },
                  ].map(tab => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setProductStatusFilter(tab.key)}
                      className={`px-3 py-1 rounded-lg text-[11.5px] font-semibold whitespace-nowrap transition-all ${
                        productStatusFilter === tab.key
                          ? 'bg-white dark:bg-gray-700 text-[#0C2538] dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-[#0C2538] dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Expandable Filter Row (Category + Detailed Status) */}
              {showProductFilters && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-gray-700">
                  <select
                    value={productCategoryFilter}
                    onChange={(e) => setProductCategoryFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                  >
                    <option value="all">All Categories</option>
                    {productCategories.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <select
                    value={productStatusFilter}
                    onChange={(e) => setProductStatusFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                  >
                    <option value="all">All Statuses</option>
                    <option value="pending">Pending Review</option>
                    <option value="approved">Published / Live</option>
                    <option value="out_of_stock">Out of Stock</option>
                    <option value="inactive">Inactive</option>
                    <option value="rejected">Rejected</option>
                  </select>
                  <select
                    value={uploadFilter}
                    onChange={(e) => setUploadFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                  >
                    <option value="all">All Products</option>
                    <option value="latest">Changed by Last Inventory Upload</option>
                  </select>
                  {(productCategoryFilter !== 'all' || productStatusFilter !== 'all' || uploadFilter !== 'all' || productSearch) && (
                    <button
                      type="button"
                      onClick={() => {
                        setProductCategoryFilter('all');
                        setProductStatusFilter('all');
                        setUploadFilter('all');
                        setProductSearch('');
                      }}
                      className="text-[11px] font-semibold text-[#F26B3A] hover:underline px-2"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {loading && filteredProducts.length === 0 ? (
            <div className="flex justify-center py-12">
              <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
            </div>
          ) : noProductsYet ? (
            <div className="text-center py-14">
              <Package className="w-12 h-12 text-slate-300 dark:text-gray-600 mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#0C2538] dark:text-white">You haven't listed any products yet</p>
              <button onClick={onAdd} className="mt-3 text-xs font-bold text-[#F26B3A] hover:underline">
                Add your first product
              </button>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="text-center py-14">
              <Package className="w-12 h-12 text-slate-300 dark:text-gray-600 mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#0C2538] dark:text-white">No products match your filters</p>
              <p className="text-xs text-slate-400 mt-1">Try adjusting your search or status filter.</p>
            </div>
          ) : productViewMode === 'grid' ? (
            /* Grid View */
            <div className={`p-4 grid transition-opacity ${loading ? 'opacity-50' : ''} grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5`}>
              {filteredProducts.map(p => {
                const outOfStock = p.status === 'approved' && Number(p.stock) <= 0;
                const meta = productStatusMeta(p);
                const checked = selectedProductIds.includes(p.id);
                return (
                  <div
                    key={p.id}
                    onClick={() => onEdit(p)}
                    className={`rounded-2xl border transition-all cursor-pointer overflow-hidden flex flex-col justify-between group ${
                      checked
                        ? 'border-[#1B6B6B] bg-[#F4FAFC]/60 dark:bg-teal-950/20'
                        : 'border-slate-200/80 dark:border-gray-700 bg-white dark:bg-gray-800 hover:shadow-md'
                    }`}
                  >
                    <div>
                      <div className="relative h-36 bg-slate-100 dark:bg-gray-700 overflow-hidden">
                        <img loading="lazy" src={p.image} alt={p.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                        <input
                          type="checkbox"
                          checked={checked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setSelectedProductIds(prev => e.target.checked ? [...prev, p.id] : prev.filter(id => id !== p.id))}
                          className="absolute top-2.5 left-2.5 w-4 h-4 accent-[#1B6B6B] rounded cursor-pointer"
                        />
                        <span className={`absolute top-2.5 right-2.5 inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full shadow-xs ${meta.bg} ${meta.text}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} /> {meta.label}
                        </span>
                      </div>
                      <div className="p-3">
                        <p className="text-xs font-bold text-[#0C2538] dark:text-white line-clamp-1">{p.name}</p>
                        <p className="text-[10.5px] text-slate-400 mt-0.5">{p.category} · #{p.id}</p>
                        <div className="flex items-baseline justify-between mt-2">
                          <div>
                            <span className="text-sm font-extrabold text-[#0C2538] dark:text-white">₹{Number(p.discount_price || p.price).toLocaleString('en-IN')}</span>
                            {p.discount_price && Number(p.discount_price) !== Number(p.price) && (
                              <span className="text-[10px] text-slate-400 line-through ml-1.5">₹{Number(p.price).toLocaleString('en-IN')}</span>
                            )}
                          </div>
                          <span className={`text-[11px] font-bold ${outOfStock ? 'text-rose-500' : 'text-slate-500'}`}>
                            {p.stock} in stock
                          </span>
                        </div>
                        {p.sku && <p className="text-[10.5px] text-slate-400 truncate mt-1">SKU {p.sku}</p>}
                        <UploadChangeNote change={p.last_upload_change} />
                      </div>
                    </div>
                    <div className="px-3 py-2 border-t border-slate-100 dark:border-gray-700 flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                      {p.status === 'approved' && (
                        <button
                          onClick={() => onToggleActive(p)}
                          disabled={togglingActiveId === p.id}
                          title={p.is_active === false ? 'Activate' : 'Deactivate'}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#1B6B6B] hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
                        >
                          {p.is_active === false ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      {onMedia && (
                        <button onClick={() => onMedia(p)} title="Upload media for influencers" className="p-1.5 rounded-lg text-slate-400 hover:text-violet-600 hover:bg-violet-50 dark:hover:bg-violet-900/20 transition-colors">
                          <Film className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button onClick={() => onEdit(p)} title="Edit" className="p-1.5 rounded-lg text-slate-400 hover:text-[#F26B3A] hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => onDelete(p)} disabled={deletingId === p.id} title="Delete" className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* List / Table View (matching reference) */
            <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`}>
              <div className="hidden sm:flex items-center gap-3 px-5 py-2.5 text-[11px] font-semibold text-slate-500 dark:text-gray-400 bg-slate-50/70 dark:bg-gray-900/40 border-b border-slate-100 dark:border-gray-700">
                <span className="w-4 shrink-0">
                  <input
                    type="checkbox"
                    checked={filteredProducts.length > 0 && filteredProducts.every(p => selectedProductIds.includes(p.id))}
                    onChange={(e) => {
                      const ids = filteredProducts.map(p => p.id);
                      setSelectedProductIds(prev => e.target.checked ? Array.from(new Set([...prev, ...ids])) : prev.filter(id => !ids.includes(id)));
                    }}
                    className="w-3.5 h-3.5 accent-[#1B6B6B] rounded cursor-pointer"
                  />
                </span>
                <span className="w-10 shrink-0" />
                <span className="flex-1 min-w-0">Product Name</span>
                <span className="shrink-0 w-28">ID &amp; Create Date</span>
                <span className="shrink-0 w-24 text-right">Price</span>
                <span className="shrink-0 w-16 text-right">Stock</span>
                <span className="shrink-0 w-28 text-center">Status</span>
                <span className={`shrink-0 ${onMedia ? 'w-[124px]' : 'w-[96px]'} text-right`}>Actions</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-gray-700">
              {filteredProducts.map(p => {
                const outOfStock = p.status === 'approved' && Number(p.stock) <= 0;
                const meta = productStatusMeta(p);
                const checked = selectedProductIds.includes(p.id);
                return (
                  <div
                    key={p.id}
                    onClick={() => onEdit(p)}
                    className={`flex flex-wrap sm:flex-nowrap items-center gap-3 px-5 py-3 transition-colors cursor-pointer ${
                      checked
                        ? 'bg-[#F4FAFC] dark:bg-teal-950/25'
                        : 'hover:bg-slate-50/70 dark:hover:bg-gray-900/30'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setSelectedProductIds(prev => e.target.checked ? [...prev, p.id] : prev.filter(id => id !== p.id))}
                      className="w-3.5 h-3.5 shrink-0 accent-[#1B6B6B] rounded cursor-pointer"
                    />
                    <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-gray-700 border border-slate-200/70 dark:border-gray-600 overflow-hidden shrink-0 flex items-center justify-center">
                      {p.image ? (
                        <img loading="lazy" src={p.image} alt={p.name} className="w-full h-full object-cover" />
                      ) : (
                        <Package className="w-4 h-4 text-slate-300" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 basis-[60%] sm:basis-0">
                      <p className="text-[13px] font-semibold text-[#0C2538] dark:text-white truncate">{p.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">{p.category}{p.sku ? ` · SKU ${p.sku}` : ''}<span className="sm:hidden"> · {p.stock} in stock</span></p>
                      {(p.hs_code || p.country_of_origin || p.stock_location || p.bin_name) && (
                        <p className="text-[10.5px] text-slate-400 truncate">
                          {[p.hs_code && `HS ${p.hs_code}`, p.country_of_origin && `Origin ${p.country_of_origin}`, p.stock_location, p.bin_name && `Bin ${p.bin_name}`].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <UploadChangeNote change={p.last_upload_change} />
                      {p.status === 'rejected' && p.rejection_reason && (
                        <p className="text-[11px] text-rose-500 mt-0.5">Reason: {p.rejection_reason}</p>
                      )}
                    </div>
                    <div className="hidden sm:block shrink-0 w-28 text-xs text-slate-500 dark:text-gray-400">
                      <div className="font-semibold text-[#0C2538] dark:text-gray-200">#{p.id}</div>
                      <div className="text-[10.5px] text-slate-400">{p.created_at ? new Date(p.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</div>
                    </div>
                    <div className="shrink-0 sm:w-24 sm:text-right">
                      <p className="text-[13px] font-bold text-[#0C2538] dark:text-white">₹{Number(p.discount_price || p.price).toLocaleString('en-IN')}</p>
                      {p.discount_price && Number(p.discount_price) !== Number(p.price) && (
                        <p className="text-[10px] text-slate-400">MRP ₹{Number(p.price).toLocaleString('en-IN')}</p>
                      )}
                    </div>
                    <p className={`hidden sm:block shrink-0 w-16 text-right text-[13px] font-semibold ${outOfStock ? 'text-rose-500' : 'text-slate-700 dark:text-gray-300'}`}>{p.stock}</p>
                    <div className="shrink-0 sm:w-28 flex justify-center">
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold capitalize px-2.5 py-0.5 rounded-full ${meta.bg} ${meta.text}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} /> {meta.label}
                      </span>
                    </div>
                    <div className={`ml-auto sm:ml-0 flex items-center justify-end gap-0.5 shrink-0 ${onMedia ? 'sm:w-[124px]' : 'sm:w-[96px]'}`} onClick={(e) => e.stopPropagation()}>
                      {p.status === 'approved' && (
                        <button
                          onClick={() => onToggleActive(p)}
                          disabled={togglingActiveId === p.id}
                          title={p.is_active === false ? 'Activate (show to buyers)' : 'Deactivate (hide from buyers, keep history)'}
                          className={`p-1.5 rounded-lg transition-colors disabled:opacity-50 ${p.is_active === false ? 'text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20' : 'text-slate-400 hover:text-[#1B6B6B] hover:bg-slate-100 dark:hover:bg-gray-700/40'}`}
                        >
                          {p.is_active === false ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      {onMedia && (
                        <button
                          onClick={() => onMedia(p)}
                          title="Upload media for influencers"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-violet-600 hover:bg-violet-50 dark:hover:bg-violet-900/20 transition-colors"
                        >
                          <Film className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => onEdit(p)}
                        title="Edit"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#F26B3A] hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDelete(p)}
                        disabled={deletingId === p.id}
                        title="Delete"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
              </div>
            </div>
          )}
          <Pager list={list} />
        </div>

        {/* Floating Bottom Bulk-Action Pill Bar (matching reference) */}
        {selectedProductIds.length > 0 && (
          <div className="sticky bottom-4 z-30 flex items-center gap-1.5 bg-white dark:bg-gray-800 text-[#0C2538] dark:text-white px-4 py-2 rounded-2xl shadow-xl border border-slate-200 dark:border-gray-700 w-fit mx-auto">
            <span className="text-xs font-bold pr-2 border-r border-slate-200 dark:border-gray-700">
              {selectedProductIds.length} Selected
            </span>
            <button
              type="button"
              onClick={() => downloadProductsExport({ ...list.exportParams, ids: selectedProductIds.join(',') }, 'selected-products.csv')}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 hover:bg-slate-200/80 dark:hover:bg-gray-600 transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> Export
            </button>
            {selectedProductIds.length === 1 && (
              <button
                type="button"
                onClick={() => {
                  const target = list.getProduct(selectedProductIds[0]);
                  if (target) onEdit(target);
                }}
                className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 hover:bg-slate-200/80 dark:hover:bg-gray-600 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit Info
              </button>
            )}
            {onBulkEdit && (
              <button
                type="button"
                onClick={onBulkEdit}
                className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 hover:bg-slate-200/80 dark:hover:bg-gray-600 transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" /> Price &amp; Stock
              </button>
            )}
            <button
              type="button"
              onClick={onBulkDelete}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 hover:bg-rose-100 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
            <button
              type="button"
              onClick={() => setSelectedProductIds([])}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
              title="Clear selection"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
  );
};

// onStockChanged receives the updated product. onManageVariants is optional: when given,
// products with variants are restocked there instead of at product level. onInventoryUploaded
// runs after an inventory file changed many products at once, so other product lists reload.
export const InventoryPanel = ({ list, onAdd, onStockChanged, onManageVariants, onInventoryUploaded }) => {
  const {
    inventorySearch, setInventorySearch, inventoryStockFilter, setInventoryStockFilter,
    inventoryCategoryFilter, setInventoryCategoryFilter, inventorySort, setInventorySort,
    inventoryStats, filteredInventory, productCategories, loading,
  } = list;
  const noProductsYet = list.stats?.total === 0;
  const [stockProductId, setStockProductId] = useState(null);
  const [stockQty, setStockQty] = useState('1');
  const [stockExact, setStockExact] = useState('');
  const [stockSubmitting, setStockSubmitting] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  // null = closed, true = latest upload, a number = that upload.
  const [historyFor, setHistoryFor] = useState(null);

  const openStockPopover = (product) => {
    setStockProductId(product.id);
    setStockQty('1');
    setStockExact(String(product.stock));
  };

  const closeStockPopover = () => setStockProductId(null);

  const applyStockUpdate = (product, delta) => {
    if (!delta) {
      // Nothing actually changed (e.g. "Set Exact Stock" left at the current value) — say so
      // instead of the button silently doing nothing, which looked like it was broken.
      toast('Stock is already at that value', { icon: 'ℹ️' });
      closeStockPopover();
      return;
    }
    if (product.stock + delta < 0) { toast.error(`Only ${product.stock} in stock`); return; }
    setStockSubmitting(true);
    api.post(`/ecommerce/products/${product.id}/adjust-stock/`, { delta })
      .then(res => {
        list.replaceItem(res.data);
        list.refreshStats();
        onStockChanged?.(res.data);
        setStockExact(String(res.data.stock));
        toast.success(delta > 0 ? `Added ${delta} to stock` : `Removed ${-delta} from stock`);
      })
      .catch(err => toast.error(err.response?.data?.error || 'Failed to update stock'))
      .finally(() => setStockSubmitting(false));
  };

  const handleStockIn = (product) => applyStockUpdate(product, Number(stockQty) || 0);
  const handleStockOut = (product) => applyStockUpdate(product, -(Number(stockQty) || 0));
  const handleSetExactStock = (product) => {
    const target = Number(stockExact);
    if (!Number.isFinite(target) || target < 0) { toast.error('Enter a valid stock quantity'); return; }
    applyStockUpdate(product, target - product.stock);
  };

  return (
    <>
        <div className="space-y-4">
          {/* Compact 4-Card Clickable Inventory KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                label: 'TOTAL UNITS',
                value: inventoryStats.totalUnits.toLocaleString('en-IN'),
                subLeft: `Value ₹${Math.round(inventoryStats.totalValue).toLocaleString('en-IN')}`,
                subLeftColor: 'text-[#1B6B6B] dark:text-teal-400',
                subRight: `${inventoryStats.skus.toLocaleString('en-IN')} SKUs`,
                targetFilter: 'all',
                icon: Boxes,
              },
              {
                label: `IN STOCK (${LOW_STOCK_LIMIT}+)`,
                value: inventoryStats.healthy.toLocaleString('en-IN'),
                subLeft: 'Healthy stock',
                subLeftColor: 'text-emerald-600 dark:text-emerald-400',
                subRight: 'Ready to ship',
                targetFilter: 'in_stock',
                icon: CheckCircle2,
              },
              {
                label: `LOW STOCK (1–${LOW_STOCK_LIMIT - 1})`,
                value: inventoryStats.low.toLocaleString('en-IN'),
                subLeft: 'Needs restock soon',
                subLeftColor: 'text-amber-600 dark:text-amber-400',
                subRight: 'Alert',
                targetFilter: 'low_stock',
                icon: AlertCircle,
              },
              {
                label: 'OUT OF STOCK',
                value: inventoryStats.out.toLocaleString('en-IN'),
                subLeft: 'Unavailable to buy',
                subLeftColor: 'text-rose-600 dark:text-rose-400',
                subRight: 'Urgent',
                targetFilter: 'out_of_stock',
                icon: XCircle,
              },
            ].map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={() => setInventoryStockFilter(card.targetFilter)}
                className={`text-left bg-white dark:bg-gray-800 rounded-xl border px-3.5 py-2.5 shadow-xs hover:shadow-sm transition-all ${
                  inventoryStockFilter === card.targetFilter
                    ? 'border-[#1B6B6B] ring-2 ring-[#1B6B6B]/20'
                    : 'border-slate-200/80 dark:border-gray-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <card.icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[10px] font-bold tracking-wider uppercase">{card.label}</span>
                </div>
                <p className="text-xl font-extrabold text-[#0C2538] dark:text-white leading-tight mt-1">{card.value}</p>
                <div className="flex items-center justify-between gap-2 mt-1.5 pt-1.5 border-t border-slate-100 dark:border-gray-700/70 text-[10px]">
                  <span className={`font-semibold truncate ${card.subLeftColor}`}>{card.subLeft}</span>
                  <span className="text-slate-400 font-medium shrink-0">{card.subRight}</span>
                </div>
              </button>
            ))}
          </div>

          {/* Main Inventory Table Card */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs overflow-hidden">
            {/* Toolbar: Search, Category, Sort, Export + Segmented Tabs */}
            {!noProductsYet && (
              <div className="px-4 py-3 border-b border-slate-100 dark:border-gray-700 space-y-2.5">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <div className="relative flex-1 min-w-[200px] max-w-xs">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        value={inventorySearch}
                        onChange={(e) => setInventorySearch(e.target.value)}
                        placeholder="Search by product, ID, or category..."
                        className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900 text-[#0C2538] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20 focus:border-[#1B6B6B]"
                      />
                      {inventorySearch && (
                        <button
                          type="button"
                          onClick={() => setInventorySearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <select
                      value={inventoryCategoryFilter}
                      onChange={(e) => setInventoryCategoryFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                    >
                      <option value="all">All Categories</option>
                      {productCategories.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>

                    <select
                      value={inventorySort}
                      onChange={(e) => setInventorySort(e.target.value)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                    >
                      <option value="name_asc">Sort: Name (A–Z)</option>
                      <option value="stock_asc">Sort: Lowest Stock</option>
                      <option value="stock_desc">Sort: Highest Stock</option>
                      <option value="value_desc">Sort: Highest Stock Value</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => downloadProductsExport({ ...list.exportParams, kind: 'inventory' }, 'inventory.csv')}
                      disabled={!list.count}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 text-[#0C2538] dark:text-gray-200 hover:bg-slate-200/80 dark:hover:bg-gray-600 text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" /> Export CSV
                    </button>

                    <button
                      type="button"
                      onClick={() => setUploadOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1B6B6B] text-white hover:bg-[#155656] text-xs font-bold transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" /> Upload Inventory
                    </button>

                    <button
                      type="button"
                      onClick={() => setHistoryFor(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 text-[#0C2538] dark:text-gray-200 hover:bg-slate-200/80 dark:hover:bg-gray-600 text-xs font-bold transition-colors"
                    >
                      <History className="w-3.5 h-3.5" /> Upload History
                    </button>
                  </div>

                  {/* Right segmented stock health filter */}
                  <div className="inline-flex items-center bg-slate-100/90 dark:bg-gray-900 p-1 rounded-xl self-start xl:self-auto overflow-x-auto">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'in_stock', label: 'In Stock' },
                      { id: 'low_stock', label: 'Low Stock' },
                      { id: 'out_of_stock', label: 'Out of Stock' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setInventoryStockFilter(tab.id)}
                        className={`px-3 py-1 rounded-lg text-[11.5px] font-semibold whitespace-nowrap transition-all ${
                          inventoryStockFilter === tab.id
                            ? 'bg-white dark:bg-gray-700 text-[#0C2538] dark:text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-[#0C2538] dark:hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {loading && filteredInventory.length === 0 ? (
              <div className="flex justify-center py-12">
                <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
              </div>
            ) : noProductsYet ? (
              <div className="text-center py-14">
                <Boxes className="w-12 h-12 text-slate-300 dark:text-gray-600 mx-auto mb-3" />
                <p className="text-sm font-semibold text-[#0C2538] dark:text-white">You haven't listed any products yet</p>
                <button onClick={onAdd} className="mt-3 text-xs font-bold text-[#F26B3A] hover:underline">
                  Add your first product
                </button>
              </div>
            ) : filteredInventory.length === 0 ? (
              <div className="text-center py-14">
                <Boxes className="w-12 h-12 text-slate-300 dark:text-gray-600 mx-auto mb-3" />
                <p className="text-sm font-semibold text-[#0C2538] dark:text-white">No inventory items match your filters</p>
                <button
                  type="button"
                  onClick={() => { setInventorySearch(''); setInventoryStockFilter('all'); setInventoryCategoryFilter('all'); }}
                  className="mt-2 text-xs font-bold text-[#1B6B6B] hover:underline"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`}>
                <div className="hidden md:grid md:grid-cols-12 items-center gap-3 px-5 py-2.5 text-[10.5px] font-bold text-slate-400 dark:text-gray-500 uppercase tracking-wider bg-slate-50/70 dark:bg-gray-900/40 border-b border-slate-100 dark:border-gray-700">
                  <span className="col-span-4">Product</span>
                  <span className="col-span-2 text-right">Stock Value</span>
                  <span className="col-span-3">Stock Level</span>
                  <span className="col-span-3 text-right">Quick Restock</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-gray-700">
                  {filteredInventory.map(p => {
                    const stk = Number(p.stock || 0);
                    const unitPrice = Number(p.discount_price || p.price || 0);
                    const stockVal = stk * unitPrice;
                    const pct = Math.min(100, Math.round((stk / LOW_STOCK_LIMIT) * 100));
                    const health = stk <= 0
                      ? { label: 'Out of Stock', badge: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200', dot: 'bg-rose-500', bar: 'bg-rose-500' }
                      : stk < LOW_STOCK_LIMIT
                        ? { label: 'Low Stock', badge: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200', dot: 'bg-amber-500', bar: 'bg-amber-500' }
                        : { label: 'In Stock', badge: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200', dot: 'bg-emerald-500', bar: 'bg-[#1B6B6B]' };

                    return (
                      <div key={p.id} className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 px-5 py-3 hover:bg-[#F4FAFC]/60 dark:hover:bg-gray-900/30 transition-colors">
                        {/* Product */}
                        <div className="md:col-span-4 flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-gray-700 border border-slate-200/70 dark:border-gray-600 overflow-hidden shrink-0 flex items-center justify-center">
                            {p.image ? (
                              <img loading="lazy" src={p.image} alt={p.name} className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-4 h-4 text-slate-300" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[#0C2538] dark:text-white truncate">{p.name}</p>
                            <p className="text-[11px] text-slate-400 truncate">{p.category} · #{p.id}{p.sku ? ` · SKU ${p.sku}` : ''}</p>
                          </div>
                        </div>

                        {/* Stock Value */}
                        <div className="md:col-span-2 md:text-right flex md:block items-center justify-between">
                          <p className="text-[13px] font-extrabold text-[#0C2538] dark:text-white">
                            ₹{stockVal.toLocaleString('en-IN')}
                          </p>
                          <p className="text-[10.5px] text-slate-400">₹{unitPrice.toLocaleString('en-IN')} / unit</p>
                        </div>

                        {/* Stock Level + Health Bar */}
                        <div className="md:col-span-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-extrabold text-[#0C2538] dark:text-white">
                              {stk} <span className="text-[10.5px] font-medium text-slate-400">units</span>
                            </span>
                            <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${health.badge}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${health.dot}`} /> {health.label}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-gray-700 overflow-hidden">
                            <div className={`h-full rounded-full transition-all ${health.bar}`} style={{ width: `${stk <= 0 ? 0 : Math.max(8, pct)}%` }} />
                          </div>
                        </div>

                        {/* Quick Restock Controls */}
                        <div className="md:col-span-3 flex items-center md:justify-end gap-1.5 flex-wrap">
                          {onManageVariants && p.has_variants ? (
                            <button
                              type="button"
                              onClick={() => onManageVariants(p)}
                              title="Stock is set per variant"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-[11px] font-bold transition-colors shadow-xs"
                            >
                              <Layers className="w-3 h-3" /> Update variants
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={stockSubmitting || stk <= 0}
                                onClick={() => applyStockUpdate(p, -1)}
                                title="Remove 1 unit"
                                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-600 text-xs font-bold text-slate-600 dark:text-gray-300 transition-colors disabled:opacity-40"
                              >
                                -1
                              </button>
                              <button
                                type="button"
                                disabled={stockSubmitting}
                                onClick={() => applyStockUpdate(p, 1)}
                                title="Add 1 unit"
                                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-700 text-xs font-bold text-slate-600 dark:text-gray-300 transition-colors disabled:opacity-40"
                              >
                                +1
                              </button>
                              <button
                                type="button"
                                disabled={stockSubmitting}
                                onClick={() => applyStockUpdate(p, 10)}
                                title="Restock +10 units"
                                className="px-2 py-1 rounded-lg border border-[#1B6B6B]/30 bg-[#EAF5F5] dark:bg-teal-950/40 hover:bg-[#1B6B6B] hover:text-white text-xs font-bold text-[#135562] dark:text-teal-300 transition-colors disabled:opacity-40"
                              >
                                +10
                              </button>
                              <button
                                type="button"
                                onClick={() => openStockPopover(p)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-[11px] font-bold transition-colors shadow-xs"
                              >
                                <Boxes className="w-3 h-3" /> Update
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <Pager list={list} />
          </div>
        </div>

        {/* Update Stock Modal — Redesigned for clarity & fast seller operations */}
        {stockProductId && (() => {
          const product = filteredInventory.find(p => p.id === stockProductId);
          if (!product) return null;
          const currentStk = Number(product.stock || 0);
          const deltaNum = Math.max(0, Number(stockQty) || 0);
          const afterAdd = currentStk + deltaNum;
          const afterRemove = currentStk - deltaNum;
          const exactNum = Number(stockExact);
          const exactDiff = Number.isFinite(exactNum) ? exactNum - currentStk : 0;
          return (
            <div className="!mt-0 fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4" onClick={closeStockPopover}>
              <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200 dark:border-gray-700 shadow-2xl max-w-md w-full overflow-hidden" onClick={e => e.stopPropagation()}>
                {/* Header */}
                <div className="bg-[#0B353B] text-white px-5 py-3.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Boxes className="w-4 h-4 text-[#F26B3A]" />
                    <h2 className="text-sm font-extrabold tracking-tight">Update Inventory Stock</h2>
                  </div>
                  <button onClick={closeStockPopover} className="p-1 rounded-lg text-teal-200 hover:bg-white/10 hover:text-white transition-colors">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 space-y-5">
                  {/* Product + Prominent Current Stock */}
                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-gray-900/50 border border-slate-100 dark:border-gray-700">
                    <div className="flex items-center gap-3 min-w-0">
                      <img src={product.image} alt={product.name} className="w-11 h-11 rounded-xl object-cover bg-white border border-slate-200/70 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0C2538] dark:text-white truncate">{product.name}</p>
                        <p className="text-[10.5px] text-slate-400 truncate mt-0.5">{product.category} · #{product.id}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 pl-2 border-l border-slate-200 dark:border-gray-700">
                      <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">Current</p>
                      <p className={`text-lg font-extrabold leading-tight ${currentStk <= 0 ? 'text-rose-600' : currentStk < LOW_STOCK_LIMIT ? 'text-amber-600' : 'text-[#1B6B6B]'}`}>
                        {currentStk}
                      </p>
                    </div>
                  </div>

                  {/* Section 1: Add or Remove Units */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] font-bold text-[#0C2538] dark:text-gray-200 uppercase tracking-wide">
                        Add or Remove Units
                      </label>
                      <div className="flex items-center gap-1">
                        {[5, 10, 25, 50].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setStockQty(String(preset))}
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors ${
                              String(stockQty) === String(preset)
                                ? 'bg-[#0B353B] text-white'
                                : 'bg-slate-100 dark:bg-gray-700 text-slate-600 dark:text-gray-300 hover:bg-slate-200'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="number"
                      min="1"
                      value={stockQty}
                      onChange={e => setStockQty(e.target.value)}
                      placeholder="Enter units to add or remove"
                      className="w-full border border-slate-200 dark:border-gray-700 rounded-xl px-3.5 py-2 text-sm font-semibold text-[#0C2538] dark:text-white bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/25 focus:border-[#1B6B6B]"
                    />
                    <div className="grid grid-cols-2 gap-2.5 mt-2.5">
                      <button
                        type="button"
                        disabled={stockSubmitting || deltaNum <= 0}
                        onClick={() => handleStockIn(product)}
                        className="flex flex-col items-center justify-center py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200/80 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/35 transition-colors disabled:opacity-40"
                      >
                        <span className="inline-flex items-center gap-1 text-xs font-bold">
                          <ArrowUpCircle className="w-3.5 h-3.5" /> Add +{deltaNum}
                        </span>
                        <span className="text-[10px] font-medium opacity-80 mt-0.5">
                          New stock: {afterAdd}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={stockSubmitting || deltaNum <= 0 || afterRemove < 0}
                        onClick={() => handleStockOut(product)}
                        className="flex flex-col items-center justify-center py-2 px-3 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200/80 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/35 transition-colors disabled:opacity-40"
                      >
                        <span className="inline-flex items-center gap-1 text-xs font-bold">
                          <ArrowDownCircle className="w-3.5 h-3.5" /> Remove -{deltaNum}
                        </span>
                        <span className="text-[10px] font-medium opacity-80 mt-0.5">
                          {afterRemove < 0 ? 'Exceeds stock' : `New stock: ${afterRemove}`}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Section 2: Set Exact Total Stock */}
                  <div className="pt-4 border-t border-slate-100 dark:border-gray-700">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[11px] font-bold text-[#0C2538] dark:text-gray-200 uppercase tracking-wide">
                        Or Set Exact Total Stock
                      </label>
                      {exactDiff !== 0 && Number.isFinite(exactNum) && exactNum >= 0 && (
                        <span className={`text-[10.5px] font-bold ${exactDiff > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {currentStk} → {exactNum} ({exactDiff > 0 ? `+${exactDiff}` : exactDiff})
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min="0"
                        value={stockExact}
                        onChange={e => setStockExact(e.target.value)}
                        className="flex-1 border border-slate-200 dark:border-gray-700 rounded-xl px-3.5 py-2 text-sm font-semibold text-[#0C2538] dark:text-white bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-[#F26B3A]/25 focus:border-[#F26B3A]"
                      />
                      <button
                        type="button"
                        disabled={stockSubmitting}
                        onClick={() => handleSetExactStock(product)}
                        className="px-4 py-2 text-xs font-bold text-white bg-[#F26B3A] hover:bg-[#E05A2B] rounded-xl disabled:opacity-50 transition-colors shadow-xs"
                      >
                        Save Stock
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      {uploadOpen && (
        <InventoryUploadModal
          onClose={() => setUploadOpen(false)}
          onDone={() => { list.reload(); onInventoryUploaded?.(); }}
          onShowHistory={(id) => { setUploadOpen(false); setHistoryFor(typeof id === 'number' ? id : true); }}
        />
      )}
      {historyFor !== null && (
        <InventoryHistoryModal
          initialImportId={typeof historyFor === 'number' ? historyFor : null}
          onClose={() => setHistoryFor(null)}
        />
      )}
    </>
  );
};
