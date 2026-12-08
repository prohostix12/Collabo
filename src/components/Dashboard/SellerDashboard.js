import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Store, Package, Plus, X, Clock, CheckCircle2, XCircle,
  IndianRupee, Boxes, ImagePlus, Upload, ShoppingBag, Pencil, Trash2, Truck,
  TrendingUp, ArrowUpCircle, ArrowDownCircle, ShoppingCart, LayoutGrid, Download, FileSpreadsheet, Search,
  LayoutDashboard, ClipboardList, Tag, Wallet, Star, RotateCcw, Ban, Calendar, Layers,
  Eye, EyeOff, LogOut, ChevronRight, ChevronDown, AlertCircle, Copy, User, List, SlidersHorizontal, Megaphone,
} from 'lucide-react';
import SellerAds from '../Ads/SellerAds';
import {
  ResponsiveContainer, ComposedChart, Area, Line, Bar, BarChart, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
} from 'recharts';
import api from '../../services/api';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import StoreBuilder from './StoreBuilder';
import VariantManagerModal from './VariantManagerModal';
import ColorSwatchPicker from './ColorSwatchPicker';

const emptyForm = {
  name: '',
  category: '',
  brand: '',
  price: '',
  discount_price: '',
  stock: '10',
  image: '',
  images: '',
  description: '',
  delivery: 'Free delivery by Tomorrow',
  shipping_charge: '0',
  seller_info: '',
  highlights: '',
  offers: '',
  specifications: '',
};

const emptyQaRow = () => ({ q: '', a: '' });

// Matches the "Key: Value" per-line format the admin product form also
// accepts — kept plain-text only here since sellers shouldn't need to author
// raw JSON to list a product.
const parseSpecifications = (val) => val.split('\n')
  .filter(line => line.includes(':'))
  .map(line => {
    const [k, ...v] = line.split(':');
    return { name: k.trim(), value: v.join(':').trim() };
  })
  .filter(s => s.name);

const specsToText = (specs) => (specs || []).map(s => `${s.name}: ${s.value}`).join('\n');

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const fileToDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onloadend = () => resolve(reader.result);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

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

const RevenueChartTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  const fulfilled = payload.find(p => p.dataKey === 'revenue');
  const cancelled = payload.find(p => p.dataKey === 'cancelled_revenue');
  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-100 dark:border-gray-700 px-4 py-3 space-y-1.5">
      <p className="text-sm font-bold text-gray-900 dark:text-white mb-0.5">{label}</p>
      {fulfilled && (
        <div className="flex items-center gap-2 text-xs">
          <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
          <span className="text-gray-500 dark:text-gray-400">Fulfilled</span>
          <span className="font-semibold text-gray-900 dark:text-white ml-auto">₹{Number(fulfilled.value).toLocaleString('en-IN')}</span>
        </div>
      )}
      {cancelled && (
        <div className="flex items-center gap-2 text-xs">
          <span className="w-2 h-2 rounded-full bg-gray-400 shrink-0" />
          <span className="text-gray-500 dark:text-gray-400">Cancelled</span>
          <span className="font-semibold text-gray-900 dark:text-white ml-auto">₹{Number(cancelled.value).toLocaleString('en-IN')}</span>
        </div>
      )}
    </div>
  );
};

const SellerDashboard = () => {
  const { user, updateUser, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState('all');
  const [productStatusFilter, setProductStatusFilter] = useState('all');
  const [selectedProductIds, setSelectedProductIds] = useState([]);
  const [togglingActiveId, setTogglingActiveId] = useState(null);

  const productCategories = useMemo(
    () => Array.from(new Set(products.map(p => p.category).filter(Boolean))).sort(),
    [products]
  );
  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter(p => {
      if (q && !p.name?.toLowerCase().includes(q)) return false;
      if (productCategoryFilter !== 'all' && p.category !== productCategoryFilter) return false;
      if (productStatusFilter !== 'all') {
        if (productStatusFilter === 'inactive') {
          if (!(p.status === 'approved' && p.is_active === false)) return false;
        } else if (productStatusFilter === 'approved') {
          if (!(p.status === 'approved' && p.is_active !== false && Number(p.stock) > 0)) return false;
        } else {
          const outOfStock = p.status === 'approved' && Number(p.stock) <= 0;
          const effectiveStatus = outOfStock ? 'out_of_stock' : p.status;
          if (effectiveStatus !== productStatusFilter) return false;
        }
      }
      return true;
    });
  }, [products, productSearch, productCategoryFilter, productStatusFilter]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [variantManagerProduct, setVariantManagerProduct] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [uploadedImages, setUploadedImages] = useState([]);
  const [qaRows, setQaRows] = useState([emptyQaRow()]);
  // New-product variant builder: up to 2 options (e.g. Size, Color), each with
  // comma-separated values. Rows are the cartesian product, editable per-row
  // before the variants are actually created (right after the product itself).
  const [variantOption1, setVariantOption1] = useState({ name: '', values: '' });
  const [variantColors, setVariantColors] = useState([]); // [{name, hex}]
  const [variantRowOverrides, setVariantRowOverrides] = useState({});
  // "Others" in the category dropdown lets a seller type a category name that
  // isn't in the admin-curated list yet — saved as free text on the product
  // (Product.category is a plain CharField, no FK, so this needs no new endpoint).
  const [isOtherCategory, setIsOtherCategory] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null); // { title, message, confirmLabel, onConfirm }
  const SELLER_TABS = ['overview', 'orders', 'products', 'inventory', 'pricing', 'payouts', 'ads', 'reviews', 'analytics', 'store'];
  const getTabFromPath = (pathname) => {
    const seg = pathname.replace(/^\/dashboard\/?/, '').split('/').filter(Boolean)[0];
    return SELLER_TABS.includes(seg) ? seg : 'overview';
  };
  const [activeTab, setActiveTabState] = useState(() => getTabFromPath(location.pathname));
  const setActiveTab = useCallback((tab) => {
    setActiveTabState(tab);
    const targetPath = tab === 'overview' ? '/dashboard' : `/dashboard/${tab}`;
    if (location.pathname !== targetPath) {
      navigate(targetPath);
    }
  }, [navigate, location.pathname]);
  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [salesSearch, setSalesSearch] = useState('');
  const [salesSortBy, setSalesSortBy] = useState('revenue');
  const [showAllSalesProducts, setShowAllSalesProducts] = useState(false);

  // Earnings & payouts
  const [earnings, setEarnings] = useState(null);
  const [earningsLoading, setEarningsLoading] = useState(false);
  const [payouts, setPayouts] = useState(null);
  const [payoutsLoading, setPayoutsLoading] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);

  // Reviews
  const [reviews, setReviews] = useState(null);
  const [reviewsLoading, setReviewsLoading] = useState(false);

  // Orders
  const [orders, setOrders] = useState(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');

  const filteredSalesProducts = useMemo(() => {
    if (!analytics?.products) return [];
    const q = salesSearch.trim().toLowerCase();
    const list = q ? analytics.products.filter(p => p.name?.toLowerCase().includes(q)) : [...analytics.products];
    const sorters = {
      revenue: (a, b) => b.revenue - a.revenue,
      units_sold: (a, b) => b.units_sold - a.units_sold,
      stock: (a, b) => a.stock - b.stock,
      name: (a, b) => (a.name || '').localeCompare(b.name || ''),
    };
    return list.sort(sorters[salesSortBy] || sorters.revenue);
  }, [analytics, salesSearch, salesSortBy]);
  const [stockProductId, setStockProductId] = useState(null);
  const [stockQty, setStockQty] = useState('1');
  const [stockExact, setStockExact] = useState('');
  const [stockSubmitting, setStockSubmitting] = useState(false);

  // Bulk upload (Excel / CSV)
  const [showBulk, setShowBulk] = useState(false);
  const [bulkFile, setBulkFile] = useState(null);
  const [bulkStock, setBulkStock] = useState('10');
  const [bulkPreview, setBulkPreview] = useState(null);
  const [bulkFilter, setBulkFilter] = useState('all');
  const [bulkBusy, setBulkBusy] = useState(false);

  const closeBulk = () => { setShowBulk(false); setBulkFile(null); setBulkPreview(null); setBulkFilter('all'); setBulkBusy(false); };

  const downloadTemplate = async (fileFormat) => {
    try {
      const res = await api.get('/ecommerce/products/import-template/', { params: { file_format: fileFormat }, responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `collabo-seller-template.${fileFormat}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error('Could not download the template. Please try again.');
    }
  };

  const sendBulk = async (dryRun) => {
    if (!bulkFile) { toast.error('Choose a file first'); return; }
    setBulkBusy(true);
    try {
      const body = new FormData();
      body.append('file', bulkFile);
      body.append('default_stock', bulkStock === '' ? '' : String(Math.max(0, parseInt(bulkStock, 10) || 0)));
      if (dryRun) body.append('dry_run', 'true');
      const res = await api.post('/ecommerce/products/import-csv/', body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 });
      if (dryRun) {
        setBulkFilter('all');
        setBulkPreview(res.data);
      } else {
        toast.success(res.data.message || 'Products imported');
        fetchProducts();
        closeBulk();
      }
    } catch (err) {
      const d = err.response?.data;
      if (d?.items) setBulkPreview(d);
      toast.error(d?.error || 'Could not read that file. Please check it and try again.');
    } finally {
      setBulkBusy(false);
    }
  };

  const fetchProducts = useCallback(() => {
    if (!user?.id) return;
    setLoading(true);
    api.get(`/ecommerce/products/?seller=${user.id}&page_size=200`)
      .then(res => {
        const data = res.data.results || res.data;
        setProducts(Array.isArray(data) ? data : []);
      })
      .catch(() => setProducts([]))
      .finally(() => setLoading(false));
  }, [user?.id]);

  useEffect(() => { fetchProducts(); }, [fetchProducts]);

  useEffect(() => {
    api.get('/ecommerce/categories/?page_size=1000')
      .then(res => setCategories(res.data.results || res.data || []))
      .catch(() => setCategories([]));
  }, []);

  const fetchAnalytics = useCallback(() => {
    setAnalyticsLoading(true);
    api.get('/ecommerce/seller/analytics/')
      .then(res => setAnalytics(res.data))
      .catch(() => setAnalytics(null))
      .finally(() => setAnalyticsLoading(false));
  }, []);

  useEffect(() => {
    if ((activeTab === 'analytics' || activeTab === 'overview') && !analytics) fetchAnalytics();
  }, [activeTab, analytics, fetchAnalytics]);

  const [chartRange, setChartRange] = useState('6m');
  const [chartCustomStart, setChartCustomStart] = useState('');
  const [chartCustomEnd, setChartCustomEnd] = useState('');
  const [chartMonthly, setChartMonthly] = useState(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [liveChartEnabled, setLiveChartEnabled] = useState(true);
  const [lastLiveSync, setLastLiveSync] = useState(() => new Date());
  const [liveSaleDelta, setLiveSaleDelta] = useState(null);
  const prevLiveMetricsRef = useRef({ revenue: null, orders: null });

  const buildRangeQuery = useCallback((range, customStart, customEnd) => {
    const now = new Date();
    const toISO = (d) => d.toISOString().slice(0, 10);
    if (range === 'custom') {
      if (!customStart || !customEnd) return null;
      return `?start_date=${customStart}&end_date=${customEnd}`;
    }
    const days = { '1d': 1, '7d': 7, '30d': 30, '90d': 90, '6m': 183, '12m': 365 }[range] || 183;
    const startD = new Date(now);
    startD.setDate(startD.getDate() - days);
    return `?start_date=${toISO(startD)}&end_date=${toISO(now)}`;
  }, []);

  const fetchChartRange = useCallback((range, customStart, customEnd, silent = false) => {
    const query = buildRangeQuery(range, customStart, customEnd);
    if (!query) return;
    if (!silent) setChartLoading(true);
    api.get(`/ecommerce/seller/analytics/${query}`)
      .then(res => {
        setChartMonthly(res.data.monthly);
        setLastLiveSync(new Date());
      })
      .catch(() => {})
      .finally(() => { if (!silent) setChartLoading(false); });
  }, [buildRangeQuery]);

  useEffect(() => {
    if (analytics && chartMonthly === null) setChartMonthly(analytics.monthly);
    if (analytics?.summary) {
      const curRev = Number(analytics.summary.total_revenue || 0);
      const curOrd = Number(analytics.summary.total_orders || 0);
      if (prevLiveMetricsRef.current.revenue === null) {
        prevLiveMetricsRef.current = { revenue: curRev, orders: curOrd };
      }
    }
  }, [analytics, chartMonthly]);

  // Silent live-trading polling every 8 seconds while viewing Dashboard or Sales Analytics
  useEffect(() => {
    if (!liveChartEnabled || (activeTab !== 'analytics' && activeTab !== 'overview')) return;
    const poll = async () => {
      try {
        const res = await api.get('/ecommerce/seller/analytics/');
        const next = res.data;
        if (next?.summary) {
          const nextRev = Number(next.summary.total_revenue || 0);
          const nextOrd = Number(next.summary.total_orders || 0);
          const prevRev = prevLiveMetricsRef.current.revenue;
          const prevOrd = prevLiveMetricsRef.current.orders;
          if (prevRev !== null && (nextRev > prevRev || nextOrd > prevOrd)) {
            const diff = Math.max(0, nextRev - prevRev);
            setLiveSaleDelta({ amount: diff, orders: Math.max(0, nextOrd - (prevOrd || 0)) });
            setTimeout(() => setLiveSaleDelta(null), 8000);
          }
          prevLiveMetricsRef.current = { revenue: nextRev, orders: nextOrd };
        }
        setAnalytics(next);
        setLastLiveSync(new Date());
        if (chartRange === '6m') {
          setChartMonthly(next.monthly);
        } else {
          fetchChartRange(chartRange, chartCustomStart, chartCustomEnd, true);
        }
      } catch {
        // silent live poll failure should never disturb the seller
      }
    };
    const interval = setInterval(poll, 8000);
    return () => clearInterval(interval);
  }, [liveChartEnabled, activeTab, chartRange, chartCustomStart, chartCustomEnd, fetchChartRange]);

  useEffect(() => {
    if (activeTab !== 'analytics' && activeTab !== 'overview') return;
    if (chartRange === '6m') {
      if (analytics) setChartMonthly(analytics.monthly);
    } else {
      fetchChartRange(chartRange, chartCustomStart, chartCustomEnd);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartRange, chartCustomStart, chartCustomEnd, activeTab]);

  const handleDownloadAnalytics = useCallback(() => {
    const rows = chartMonthly || analytics?.monthly || [];
    const rangeLabels = { '1d': '1 Day', '7d': '7 Days', '30d': '30 Days', '6m': '6 Months', '12m': '12 Months', 'custom': 'Custom Range' };
    const rangeLabel = chartRange === 'custom'
      ? `${chartCustomStart || '?'} to ${chartCustomEnd || '?'}`
      : (rangeLabels[chartRange] || chartRange);

    const lines = [];
    lines.push('Seller Analytics Export');
    lines.push(`Store,${user?.seller_profile?.store_name || ''}`);
    lines.push(`Range,${rangeLabel}`);
    lines.push(`Generated At,${new Date().toLocaleString('en-IN')}`);
    lines.push('');

    if (analytics?.summary) {
      lines.push('Summary (all-time)');
      lines.push('Total Revenue,Units Sold,Total Orders,Total Products,Total Stock');
      lines.push([
        analytics.summary.total_revenue,
        analytics.summary.total_units_sold,
        analytics.summary.total_orders,
        analytics.summary.total_products,
        analytics.summary.total_stock,
      ].join(','));
      lines.push('');
    }

    lines.push('Revenue Breakdown (selected range)');
    lines.push('Period,Fulfilled Revenue,Units,Cancelled Revenue');
    rows.forEach(r => {
      lines.push([r.month, r.revenue, r.units, r.cancelled_revenue].join(','));
    });

    if (analytics?.products?.length) {
      lines.push('');
      lines.push('Sales by Product (all-time)');
      lines.push('Product,Units Sold,Revenue,Stock');
      analytics.products.forEach(p => {
        const name = `"${String(p.name || '').replace(/"/g, '""')}"`;
        lines.push([name, p.units_sold, p.revenue, p.stock].join(','));
      });
    }

    const csv = lines.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `collabo-analytics-${chartRange}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [chartMonthly, analytics, chartRange, chartCustomStart, chartCustomEnd, user]);

  const renderRevenueChart = (gradientId) => {
    const series = chartMonthly || analytics?.monthly || [];
    const periodRevenue = series.reduce((s, r) => s + Number(r.revenue || 0), 0);
    const periodUnits = series.reduce((s, r) => s + Number(r.units || 0), 0);
    const maxRev = series.reduce((m, r) => Math.max(m, Number(r.revenue || 0)), 0);
    const avgRev = series.length > 0 ? Math.round(periodRevenue / series.length) : 0;
    const lastIdx = series.length - 1;
    const lastRev = lastIdx >= 0 ? Number(series[lastIdx]?.revenue || 0) : 0;
    const prevRev = lastIdx >= 1 ? Number(series[lastIdx - 1]?.revenue || 0) : 0;
    const momentumUp = lastRev >= prevRev;

    const renderLiveBeaconDot = (dotProps) => {
      const { cx, cy, index } = dotProps;
      if (index !== lastIdx || cx == null || cy == null) return null;
      return (
        <g key={`live-dot-${index}`}>
          <circle cx={cx} cy={cy} r={10} fill="#1B6B6B" fillOpacity="0.18">
            <animate attributeName="r" from="5" to="14" dur="1.8s" repeatCount="indefinite" />
            <animate attributeName="fill-opacity" from="0.38" to="0" dur="1.8s" repeatCount="indefinite" />
          </circle>
          <circle cx={cx} cy={cy} r={4.5} fill="#1B6B6B" stroke="#FFFFFF" strokeWidth={2} />
        </g>
      );
    };

    return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs p-5 h-full flex flex-col justify-between overflow-hidden relative">
      {/* Subtle live top accent bar */}
      <div className="absolute top-0 left-0 right-0 h-[2.5px] bg-gradient-to-r from-[#1B6B6B] via-[#2DD4BF] to-[#F26B3A] opacity-80" />

      {/* Live Fintech Ticker Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white tracking-tight">Sales Overview</h3>
            <button
              type="button"
              onClick={() => setLiveChartEnabled(v => !v)}
              title={liveChartEnabled ? 'Live auto-refresh every 8s (click to pause)' : 'Live paused (click to resume)'}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider transition-colors ${
                liveChartEnabled
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/90 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-slate-100 text-slate-500 ring-1 ring-slate-200'
              }`}
            >
              <span className="relative flex h-2 w-2">
                {liveChartEnabled && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                )}
                <span className={`relative inline-flex rounded-full h-2 w-2 ${liveChartEnabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
              </span>
              {liveChartEnabled ? 'Live' : 'Paused'}
            </button>
            {liveSaleDelta && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFF3EE] text-[#F26B3A] ring-1 ring-orange-200 text-[10.5px] font-extrabold animate-bounce">
                +₹{Number(liveSaleDelta.amount || 0).toLocaleString('en-IN')} New Sale!
              </span>
            )}
          </div>

          {/* Live Ticker Metrics Strip */}
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 mt-1.5">
            <span className="text-2xl font-black text-[#0C2538] dark:text-white tracking-tight">
              ₹{periodRevenue.toLocaleString('en-IN')}
            </span>
            <span className={`inline-flex items-center gap-0.5 text-[11px] font-bold px-1.5 py-0.5 rounded-md ${
              momentumUp ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
            }`}>
              {momentumUp ? '▲' : '●'} {periodUnits} units
            </span>
            <span className="text-[10.5px] font-medium text-slate-400 hidden sm:inline">
              Peak <strong className="text-slate-600 dark:text-gray-300">₹{maxRev.toLocaleString('en-IN')}</strong>
            </span>
            <span className="text-[10.5px] font-medium text-slate-400 hidden sm:inline">
              Avg <strong className="text-slate-600 dark:text-gray-300">₹{avgRev.toLocaleString('en-IN')}</strong>
            </span>
            <span className="text-[10px] text-slate-400">
              Synced {lastLiveSync.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          </div>
        </div>

        {/* Right Controls: Legend + Range Dropdown + Download */}
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-gray-500 dark:text-gray-400">
          <div className="hidden md:flex items-center gap-3 mr-1">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#1B6B6B]" /> Fulfilled</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-0.5 bg-[#F26B3A] rounded-full" /> Cancelled</span>
          </div>
          <div className="relative">
            <select
              value={chartRange}
              onChange={(e) => setChartRange(e.target.value)}
              aria-label="Filter revenue date range"
              className="appearance-none pl-3 pr-7 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 text-[#0C2538] dark:text-gray-200 text-[11px] font-bold hover:bg-slate-200/80 dark:hover:bg-gray-600 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/30"
            >
              <option value="1d">Last 1D</option>
              <option value="7d">Last 7D</option>
              <option value="30d">Last 30D</option>
              <option value="6m">Last 6M</option>
              <option value="12m">Last 12M</option>
              <option value="custom">Custom</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-gray-300 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
          </div>
          <button
            onClick={handleDownloadAnalytics}
            disabled={!analytics}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 text-[#0C2538] dark:text-gray-200 font-bold hover:bg-slate-200/80 dark:hover:bg-gray-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Download analytics for this range"
          >
            <Download className="w-3.5 h-3.5" /> Download
          </button>
        </div>
      </div>

      {chartRange === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <div className="relative">
            <Calendar className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 pointer-events-none" />
            <input
              type="date"
              value={chartCustomStart}
              max={chartCustomEnd || undefined}
              onChange={(e) => setChartCustomStart(e.target.value)}
              className="pl-6 pr-2 py-1.5 rounded-lg text-[11px] font-semibold bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-600 focus:outline-none focus:ring-1 focus:ring-[#1B6B6B]"
            />
          </div>
          <span className="text-[11px] text-gray-400">to</span>
          <div className="relative">
            <Calendar className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400 pointer-events-none" />
            <input
              type="date"
              value={chartCustomEnd}
              min={chartCustomStart || undefined}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setChartCustomEnd(e.target.value)}
              className="pl-6 pr-2 py-1.5 rounded-lg text-[11px] font-semibold bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-600 focus:outline-none focus:ring-1 focus:ring-[#1B6B6B]"
            />
          </div>
        </div>
      )}

      {/* Luminous Light-Mode Trading Terminal Chart Canvas */}
      <div className="rounded-xl border border-[#E2EEF2] dark:border-gray-700 bg-gradient-to-b from-[#FAFDFF] via-white to-[#F4FAFC] dark:from-gray-900/60 dark:to-gray-900/30 p-3 relative overflow-hidden">
        {chartLoading && (
          <div className="absolute inset-0 bg-white/65 dark:bg-gray-900/60 flex items-center justify-center rounded-xl z-10">
            <div className="w-5 h-5 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
          </div>
        )}
        <ResponsiveContainer width="100%" height={245}>
          <ComposedChart data={series} margin={{ top: 10, right: 8, left: 8, bottom: 0 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1B6B6B" stopOpacity={0.28} />
                <stop offset="65%" stopColor="#2DD4BF" stopOpacity={0.09} />
                <stop offset="100%" stopColor="#1B6B6B" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2EEF2" vertical={true} horizontal={true} />
            <XAxis
              dataKey="month"
              tick={{ fontSize: 10.5, fill: '#64748B', fontWeight: 600 }}
              stroke="#CBD5E1"
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              yAxisId="rev"
              orientation="right"
              tick={{ fontSize: 10.5, fill: '#64748B', fontWeight: 600 }}
              tickFormatter={(v) => v >= 1000 ? `₹${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `₹${v}`}
              stroke="#CBD5E1"
              axisLine={false}
              tickLine={false}
              width={48}
            />
            <YAxis yAxisId="vol" hide domain={[0, (dataMax) => Math.max(4, (dataMax || 1) * 4)]} />
            <Tooltip
              content={<RevenueChartTooltip />}
              cursor={{ stroke: '#1B6B6B', strokeWidth: 1.25, strokeDasharray: '3 3' }}
            />
            {avgRev > 0 && (
              <ReferenceLine
                yAxisId="rev"
                y={avgRev}
                stroke="#1B6B6B"
                strokeOpacity={0.35}
                strokeDasharray="4 4"
                label={{ value: `Avg ₹${avgRev.toLocaleString('en-IN')}`, position: 'insideTopLeft', fill: '#135562', fontSize: 10, fontWeight: 700 }}
              />
            )}
            <Bar
              yAxisId="vol"
              dataKey="units"
              barSize={14}
              fill="#1B6B6B"
              fillOpacity={0.14}
              radius={[4, 4, 0, 0]}
              isAnimationActive={true}
              animationDuration={650}
            />
            <Area
              yAxisId="rev"
              type="monotone"
              dataKey="revenue"
              stroke="#1B6B6B"
              strokeWidth={2.5}
              fill={`url(#${gradientId})`}
              dot={renderLiveBeaconDot}
              activeDot={{ r: 5.5, fill: '#1B6B6B', strokeWidth: 2.5, stroke: '#FFFFFF' }}
              isAnimationActive={true}
              animationDuration={750}
            />
            <Line
              yAxisId="rev"
              type="monotone"
              dataKey="cancelled_revenue"
              stroke="#F26B3A"
              strokeWidth={1.8}
              strokeDasharray="4 3"
              dot={false}
              activeDot={{ r: 4, fill: '#F26B3A', strokeWidth: 2, stroke: '#FFFFFF' }}
              isAnimationActive={true}
              animationDuration={750}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
    );
  };

  const fetchEarnings = useCallback(() => {
    setEarningsLoading(true);
    api.get('/ecommerce/seller/earnings/')
      .then(res => setEarnings(res.data))
      .catch(() => setEarnings(null))
      .finally(() => setEarningsLoading(false));
  }, []);

  useEffect(() => {
    if ((activeTab === 'payouts' || activeTab === 'overview' || activeTab === 'products') && !earnings) fetchEarnings();
  }, [activeTab, earnings, fetchEarnings]);

  const fetchPayouts = useCallback(() => {
    setPayoutsLoading(true);
    api.get('/ecommerce/seller/payouts/')
      .then(res => setPayouts(res.data.results || res.data || []))
      .catch(() => setPayouts([]))
      .finally(() => setPayoutsLoading(false));
  }, []);

  useEffect(() => {
    if (activeTab === 'payouts' && !payouts) fetchPayouts();
  }, [activeTab, payouts, fetchPayouts]);

  const handleWithdraw = async () => {
    const amount = Number(withdrawAmount);
    if (!amount || amount < 100) { toast.error('Minimum withdrawal is ₹100'); return; }
    if (earnings && amount > Number(earnings.available_balance)) { toast.error('Amount exceeds your available balance'); return; }
    setWithdrawing(true);
    try {
      await api.post('/ecommerce/seller/withdraw/', { amount });
      toast.success('Payout requested');
      setWithdrawAmount('');
      fetchEarnings();
      fetchPayouts();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not request payout');
    } finally {
      setWithdrawing(false);
    }
  };

  const fetchReviews = useCallback(() => {
    if (!user?.id) return;
    setReviewsLoading(true);
    api.get(`/ecommerce/sellers/${user.id}/reviews/`)
      .then(res => setReviews(Array.isArray(res.data) ? res.data : []))
      .catch(() => setReviews([]))
      .finally(() => setReviewsLoading(false));
  }, [user?.id]);

  useEffect(() => {
    if ((activeTab === 'reviews' || activeTab === 'overview') && !reviews) fetchReviews();
  }, [activeTab, reviews, fetchReviews]);

  const fetchOrders = useCallback((statusFilter) => {
    setOrdersLoading(true);
    const params = statusFilter && statusFilter !== 'all' ? { status: statusFilter } : {};
    api.get('/ecommerce/seller/orders/', { params })
      .then(res => setOrders(res.data))
      .catch(() => setOrders({ counts: {}, results: [] }))
      .finally(() => setOrdersLoading(false));
  }, []);

  useEffect(() => {
    if (activeTab === 'orders') fetchOrders(orderStatusFilter);
  }, [activeTab, orderStatusFilter, fetchOrders]);

  // Overview and Products tabs also display live order/shipment stats — fetch once, lazily.
  useEffect(() => {
    if ((activeTab === 'products' || activeTab === 'overview') && !orders) fetchOrders(null);
  }, [activeTab, orders, fetchOrders]);

  // Show the review notice banner on load / returning to Dashboard, then auto-hide after 5s.
  const [showReviewNotice, setShowReviewNotice] = useState(true);
  useEffect(() => {
    if (activeTab !== 'overview') return;
    setShowReviewNotice(true);
    const timer = setTimeout(() => setShowReviewNotice(false), 5000);
    return () => clearTimeout(timer);
  }, [activeTab]);

  // Order Management & Products & Inventory UX helpers
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedOrderItem, setSelectedOrderItem] = useState(null);
  const [productViewMode, setProductViewMode] = useState('list');
  const [showProductFilters, setShowProductFilters] = useState(false);
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryStockFilter, setInventoryStockFilter] = useState('all');
  const [inventoryCategoryFilter, setInventoryCategoryFilter] = useState('all');
  const [inventorySort, setInventorySort] = useState('stock_asc');

  const inventoryStats = useMemo(() => {
    const totalUnits = products.reduce((sum, p) => sum + Math.max(0, Number(p.stock || 0)), 0);
    const totalValue = products.reduce((sum, p) => sum + Math.max(0, Number(p.stock || 0)) * Number(p.discount_price || p.price || 0), 0);
    const healthy = products.filter(p => Number(p.stock) >= 10).length;
    const low = products.filter(p => Number(p.stock) > 0 && Number(p.stock) < 10).length;
    const out = products.filter(p => Number(p.stock) <= 0).length;
    return { totalUnits, totalValue, healthy, low, out };
  }, [products]);

  const filteredInventory = useMemo(() => {
    const q = inventorySearch.trim().toLowerCase();
    const list = products.filter((p) => {
      const stk = Number(p.stock || 0);
      if (inventoryStockFilter === 'in_stock' && stk < 10) return false;
      if (inventoryStockFilter === 'low_stock' && !(stk > 0 && stk < 10)) return false;
      if (inventoryStockFilter === 'out_of_stock' && stk > 0) return false;
      if (inventoryCategoryFilter !== 'all' && p.category !== inventoryCategoryFilter) return false;
      if (q) {
        const hit =
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.id || '').includes(q) ||
          String(p.category || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (inventorySort === 'stock_desc') return Number(b.stock) - Number(a.stock);
      if (inventorySort === 'value_desc') {
        return (Number(b.stock) * Number(b.discount_price || b.price || 0)) - (Number(a.stock) * Number(a.discount_price || a.price || 0));
      }
      if (inventorySort === 'name_asc') return String(a.name || '').localeCompare(String(b.name || ''));
      return Number(a.stock) - Number(b.stock);
    });
  }, [products, inventorySearch, inventoryStockFilter, inventoryCategoryFilter, inventorySort]);

  const exportInventoryCsv = (rows) => {
    if (!rows?.length) {
      toast.error('No inventory rows to export');
      return;
    }
    const header = ['ID', 'Product Name', 'Category', 'Sell Price', 'Stock', 'Stock Value', 'Stock Health'];
    const lines = rows.map((p) => {
      const stk = Number(p.stock || 0);
      const unit = Number(p.discount_price || p.price || 0);
      const health = stk <= 0 ? 'Out of Stock' : stk < 10 ? 'Low Stock' : 'In Stock';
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

  // Pricing & Discounts UX helpers (filters, stats, quick price modal, CSV export)
  const [pricingSearch, setPricingSearch] = useState('');
  const [pricingFilter, setPricingFilter] = useState('all'); // 'all' | 'discounted' | 'no_discount'
  const [pricingCategory, setPricingCategory] = useState('all');
  const [pricingSort, setPricingSort] = useState('discount_desc');
  const [quickPriceProduct, setQuickPriceProduct] = useState(null);
  const [quickMrp, setQuickMrp] = useState('');
  const [quickSale, setQuickSale] = useState('');
  const [savingQuickPrice, setSavingQuickPrice] = useState(false);

  const openQuickPriceModal = (p) => {
    setQuickPriceProduct(p);
    setQuickMrp(String(p.price || ''));
    setQuickSale(String(p.discount_price || p.price || ''));
  };

  const handleSaveQuickPrice = async (e) => {
    e.preventDefault();
    if (!quickPriceProduct) return;
    const mrp = Number(quickMrp);
    const sale = Number(quickSale || quickMrp);
    if (!Number.isFinite(mrp) || mrp <= 0) {
      toast.error('Enter a valid MRP price');
      return;
    }
    if (!Number.isFinite(sale) || sale <= 0) {
      toast.error('Enter a valid sale price');
      return;
    }
    if (sale > mrp) {
      toast.error('Sale price cannot be higher than MRP');
      return;
    }
    setSavingQuickPrice(true);
    try {
      const res = await api.patch(`/ecommerce/products/${quickPriceProduct.id}/`, {
        price: mrp,
        discount_price: sale,
      });
      setProducts(prev => prev.map(item => item.id === quickPriceProduct.id ? { ...item, ...res.data, price: mrp, discount_price: sale } : item));
      toast.success('Pricing updated');
      setQuickPriceProduct(null);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update price');
    } finally {
      setSavingQuickPrice(false);
    }
  };

  const pricingStats = useMemo(() => {
    let discounted = 0;
    let noDiscount = 0;
    let totalOff = 0;
    let maxOff = 0;
    let totalSale = 0;
    let minSale = Infinity;
    let maxSale = 0;
    products.forEach((p) => {
      const mrp = Number(p.price) || 0;
      const sale = Number(p.discount_price ?? p.price) || 0;
      const off = mrp > 0 && sale < mrp ? Math.round(((mrp - sale) / mrp) * 100) : 0;
      if (off > 0) {
        discounted += 1;
        totalOff += off;
        if (off > maxOff) maxOff = off;
      } else {
        noDiscount += 1;
      }
      if (sale > 0) {
        totalSale += sale;
        if (sale < minSale) minSale = sale;
        if (sale > maxSale) maxSale = sale;
      }
    });
    const avgOff = discounted > 0 ? Math.round(totalOff / discounted) : 0;
    const avgSale = products.length > 0 ? Math.round(totalSale / products.length) : 0;
    return {
      discounted,
      noDiscount,
      avgOff,
      maxOff,
      avgSale,
      minSale: minSale === Infinity ? 0 : minSale,
      maxSale,
    };
  }, [products]);

  const filteredPricing = useMemo(() => {
    const q = pricingSearch.trim().toLowerCase();
    const list = products.filter((p) => {
      const mrp = Number(p.price) || 0;
      const sale = Number(p.discount_price ?? p.price) || 0;
      const off = mrp > 0 && sale < mrp ? Math.round(((mrp - sale) / mrp) * 100) : 0;
      if (pricingFilter === 'discounted' && off <= 0) return false;
      if (pricingFilter === 'no_discount' && off > 0) return false;
      if (pricingCategory !== 'all' && p.category !== pricingCategory) return false;
      if (q) {
        const hit =
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.id || '').includes(q) ||
          String(p.category || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const mrpA = Number(a.price) || 0, saleA = Number(a.discount_price ?? a.price) || 0;
      const mrpB = Number(b.price) || 0, saleB = Number(b.discount_price ?? b.price) || 0;
      const offA = mrpA > 0 && saleA < mrpA ? ((mrpA - saleA) / mrpA) * 100 : 0;
      const offB = mrpB > 0 && saleB < mrpB ? ((mrpB - saleB) / mrpB) * 100 : 0;
      if (pricingSort === 'discount_asc') return offA - offB;
      if (pricingSort === 'price_asc') return saleA - saleB;
      if (pricingSort === 'price_desc') return saleB - saleA;
      if (pricingSort === 'name_asc') return String(a.name || '').localeCompare(String(b.name || ''));
      return offB - offA;
    });
  }, [products, pricingSearch, pricingFilter, pricingCategory, pricingSort]);

  const exportPricingCsv = (rows) => {
    if (!rows?.length) {
      toast.error('No pricing rows to export');
      return;
    }
    const header = ['ID', 'Product Name', 'Category', 'MRP', 'Sale Price', 'Discount %', 'Customer Savings'];
    const lines = rows.map((p) => {
      const mrp = Number(p.price) || 0;
      const sale = Number(p.discount_price ?? p.price) || 0;
      const off = mrp > 0 && sale < mrp ? Math.round(((mrp - sale) / mrp) * 100) : 0;
      const savings = Math.max(0, mrp - sale);
      return [
        p.id,
        `"${String(p.name || '').replace(/"/g, '""')}"`,
        `"${String(p.category || '').replace(/"/g, '""')}"`,
        mrp,
        sale,
        `${off}%`,
        savings,
      ].join(',');
    });
    const csv = [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `collabo-pricing-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Payout History UX helpers (status filter + CSV export)
  const [payoutStatusFilter, setPayoutStatusFilter] = useState('all');

  const filteredPayouts = useMemo(() => {
    const list = Array.isArray(payouts) ? payouts : [];
    if (payoutStatusFilter === 'all') return list;
    return list.filter(p => String(p.status || '').toLowerCase() === payoutStatusFilter);
  }, [payouts, payoutStatusFilter]);

  const exportPayoutsCsv = (rows) => {
    if (!rows?.length) {
      toast.error('No payout history to export');
      return;
    }
    const header = ['Payout ID', 'Requested Date', 'Amount', 'Status'];
    const lines = rows.map(p => [
      p.id,
      p.requested_at ? new Date(p.requested_at).toLocaleDateString('en-IN') : '',
      p.amount,
      p.status,
    ].join(','));
    const csv = [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `collabo-payouts-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Customer Reviews UX helpers (stats, star filter, product filter, search, sort, CSV export)
  const [reviewSearch, setReviewSearch] = useState('');
  const [reviewStarFilter, setReviewStarFilter] = useState('all'); // 'all' | 'positive' | 'attention' | '5' | '4' | '3' | '2' | '1'
  const [reviewProductFilter, setReviewProductFilter] = useState('all'); // 'all' | 'store' | '<product_id>'
  const [reviewSort, setReviewSort] = useState('newest');

  const reviewProductOptions = useMemo(() => {
    const map = new Map();
    products.forEach((p) => {
      map.set(String(p.id), p.name);
    });
    (Array.isArray(reviews) ? reviews : []).forEach((r) => {
      if (r.product_id && r.product_name && !map.has(String(r.product_id))) {
        map.set(String(r.product_id), r.product_name);
      }
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, reviews]);

  const reviewStats = useMemo(() => {
    const list = Array.isArray(reviews) ? reviews : [];
    const total = list.length;
    const dist = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sum = 0;
    list.forEach((r) => {
      const val = Math.min(5, Math.max(1, Math.round(Number(r.rating || 0))));
      if (dist[val] !== undefined) dist[val] += 1;
      sum += Number(r.rating || 0);
    });
    const positive = dist[5] + dist[4];
    const attention = dist[3] + dist[2] + dist[1];
    const avg = total > 0 ? (sum / total).toFixed(1) : '—';
    const positivePct = total > 0 ? Math.round((positive / total) * 100) : 0;
    return { total, dist, positive, attention, avg, positivePct };
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    const list = Array.isArray(reviews) ? reviews : [];
    const q = reviewSearch.trim().toLowerCase();
    const matched = list.filter((r) => {
      const rating = Math.round(Number(r.rating || 0));
      if (reviewStarFilter === 'positive' && rating < 4) return false;
      if (reviewStarFilter === 'attention' && rating >= 4) return false;
      if (['5', '4', '3', '2', '1'].includes(reviewStarFilter) && rating !== Number(reviewStarFilter)) return false;
      if (reviewProductFilter === 'store' && r.review_type !== 'store') return false;
      if (reviewProductFilter !== 'all' && reviewProductFilter !== 'store' && String(r.product_id || '') !== reviewProductFilter) return false;
      if (q) {
        const hit =
          String(r.buyer_username || '').toLowerCase().includes(q) ||
          String(r.comment || '').toLowerCase().includes(q) ||
          String(r.product_name || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
    return [...matched].sort((a, b) => {
      if (reviewSort === 'highest') return Number(b.rating || 0) - Number(a.rating || 0);
      if (reviewSort === 'lowest') return Number(a.rating || 0) - Number(b.rating || 0);
      if (reviewSort === 'product_asc') return String(a.product_name || 'Store Review').localeCompare(String(b.product_name || 'Store Review'));
      if (reviewSort === 'product_desc') return String(b.product_name || 'Store Review').localeCompare(String(a.product_name || 'Store Review'));
      return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    });
  }, [reviews, reviewSearch, reviewStarFilter, reviewProductFilter, reviewSort]);

  const exportReviewsCsv = (rows) => {
    if (!rows?.length) {
      toast.error('No reviews to export');
      return;
    }
    const header = ['Review ID', 'Product', 'Buyer', 'Rating', 'Comment', 'Date'];
    const lines = rows.map(r => [
      r.id,
      `"${String(r.product_name || 'Store Review').replace(/"/g, '""')}"`,
      `"${String(r.buyer_username || 'Buyer').replace(/"/g, '""')}"`,
      r.rating,
      `"${String(r.comment || '').replace(/"/g, '""')}"`,
      r.created_at ? new Date(r.created_at).toLocaleDateString('en-IN') : '',
    ].join(','));
    const csv = [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `collabo-reviews-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredOrders = useMemo(() => {
    const list = orders?.results || [];
    const q = orderSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((it) =>
      String(it.order_id || '').toLowerCase().includes(q) ||
      String(it.product_name || '').toLowerCase().includes(q) ||
      String(it.buyer_username || '').toLowerCase().includes(q) ||
      String(it.variant_sku || '').toLowerCase().includes(q)
    );
  }, [orders, orderSearch]);

  const exportOrdersCsv = (rows) => {
    if (!rows?.length) {
      toast.error('No orders to export');
      return;
    }
    const header = ['Order ID', 'Date', 'Customer', 'Product', 'SKU', 'Qty', 'Unit Price', 'Total Amount', 'Payment Status', 'Order Status'];
    const lines = rows.map((it) => [
      it.order_id,
      it.created_at ? new Date(it.created_at).toLocaleDateString('en-IN') : '',
      `"${String(it.buyer_username || 'Guest').replace(/"/g, '""')}"`,
      `"${String(it.product_name || '').replace(/"/g, '""')}"`,
      it.variant_sku || '',
      it.quantity,
      it.price,
      (Number(it.price || 0) * Number(it.quantity || 1)).toFixed(2),
      it.payment_status || '',
      it.order_status || '',
    ].join(','));
    const csv = [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `collabo-orders-${orderStatusFilter}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getOrderStatusStyle = (status) => {
    const s = String(status || '').toLowerCase();
    if (s === 'delivered' || s === 'completed') {
      return { badge: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800', dot: 'bg-emerald-500' };
    }
    if (s === 'shipped') {
      return { badge: 'bg-[#EAF5F5] text-[#135562] ring-1 ring-[#CBEBE8] dark:bg-teal-950/40 dark:text-teal-300 dark:ring-teal-800', dot: 'bg-[#1B6B6B]' };
    }
    if (s === 'processing' || s === 'pending') {
      return { badge: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800', dot: 'bg-amber-500' };
    }
    if (s === 'cancelled') {
      return { badge: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800', dot: 'bg-rose-500' };
    }
    if (s === 'refunded' || s === 'return_requested') {
      return { badge: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-800', dot: 'bg-violet-500' };
    }
    return { badge: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-700', dot: 'bg-slate-400' };
  };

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
        setProducts(prev => prev.map(p => p.id === product.id ? res.data : p));
        setStockExact(String(res.data.stock));
        toast.success(delta > 0 ? `Added ${delta} to stock` : `Removed ${-delta} from stock`);
        if (analytics) fetchAnalytics();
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

  const counts = {
    all: products.length,
    pending: products.filter(p => p.status === 'pending').length,
    approved: products.filter(p => p.status === 'approved').length,
    rejected: products.filter(p => p.status === 'rejected').length,
  };

  const productTabStats = {
    totalOrders: orders?.results ? new Set(orders.results.map(r => r.order_id)).size : 0,
    customers: orders?.results ? new Set(orders.results.map(r => r.buyer_username).filter(Boolean)).size : 0,
  };

  const resetForm = () => {
    setForm(emptyForm); setUploadedImages([]); setQaRows([emptyQaRow()]); setFormError(''); setEditingProduct(null);
    setVariantOption1({ name: '', values: '' }); setVariantColors([]); setVariantRowOverrides({});
    setIsOtherCategory(false);
  };

  // activateAddForm/activateEditForm are pure state-setters (no navigation) so the
  // location-sync effect below can call them when the URL changes (e.g. back button)
  // without re-triggering a navigation loop. openAddForm/openEditForm are what the UI
  // actually calls — they just change the URL; the effect does the rest.
  const activateAddForm = () => { resetForm(); setShowAddForm(true); };
  const openAddForm = () => navigate('/dashboard/products/new');

  // Cartesian product of Option1 values (e.g. Size: S,M) and the selected colors
  // (e.g. Black, Navy) — becomes 4 rows ({Size: S, Color: Black}, ...). Either can
  // be used alone (color-only or size-only variants). Each row carries a stable
  // key so per-row price/stock/images (variantRowOverrides) survive re-typing.
  const variantRows = useMemo(() => {
    const vals1 = variantOption1.name.trim() && variantOption1.values.trim()
      ? variantOption1.values.split(',').map(v => v.trim()).filter(Boolean) : [];
    const colorList = variantColors;
    if (vals1.length === 0 && colorList.length === 0) return [];

    let combos;
    if (vals1.length > 0 && colorList.length > 0) {
      combos = vals1.flatMap(v1 => colorList.map(c => ({ attributes: { [variantOption1.name.trim()]: v1, Color: c.name }, hex: c.hex })));
    } else if (vals1.length > 0) {
      combos = vals1.map(v1 => ({ attributes: { [variantOption1.name.trim()]: v1 }, hex: '' }));
    } else {
      combos = colorList.map(c => ({ attributes: { Color: c.name }, hex: c.hex }));
    }

    return combos.map(({ attributes, hex }) => {
      const key = Object.entries(attributes).map(([k, v]) => `${k}:${v}`).join('|');
      const override = variantRowOverrides[key] || {};
      return {
        key,
        attributes,
        hex,
        regularPrice: override.regularPrice ?? '',
        price: override.price ?? form.price ?? '',
        stock: override.stock ?? form.stock ?? '',
        images: override.images ?? [],
      };
    });
  }, [variantOption1, variantColors, variantRowOverrides, form.price, form.stock]);

  const updateVariantRow = (key, field, value) => {
    setVariantRowOverrides(prev => ({ ...prev, [key]: { ...prev[key], [field]: value } }));
  };

  // Appends rather than replacing — safe to call repeatedly in a loop (e.g.
  // uploading several files at once) without racing against a stale `row.images`
  // closure the way updateVariantRow(key, 'images', [...row.images, x]) would.
  const appendVariantRowImage = (key, img) => {
    setVariantRowOverrides(prev => ({ ...prev, [key]: { ...prev[key], images: [...(prev[key]?.images || []), img] } }));
  };

  const openEditForm = (product) => navigate(`/dashboard/products/edit/${product.id}`);

  const activateEditForm = (product) => {
    const [main, ...extra] = product.images?.length ? product.images : [product.image];
    setForm({
      name: product.name || '',
      category: product.category || '',
      brand: product.brand || '',
      price: String(product.price ?? ''),
      discount_price: product.discount_price != null && product.discount_price !== product.price ? String(product.discount_price) : '',
      stock: String(product.stock ?? '0'),
      image: main || product.image || '',
      images: extra.filter(img => img !== product.image).join(', '),
      description: product.description || '',
      delivery: product.delivery || 'Free delivery by Tomorrow',
      shipping_charge: String(product.product_shipping_charge ?? '0'),
      seller_info: product.seller_info || '',
      highlights: (product.highlights || []).join('\n'),
      offers: (product.offers || []).join('\n'),
      specifications: specsToText(product.specifications),
    });
    setUploadedImages([]);
    setQaRows(product.qa_section?.length ? product.qa_section.map(r => ({ q: r.q || '', a: r.a || '' })) : [emptyQaRow()]);
    setFormError('');
    setIsOtherCategory(!!product.category && !categories.some(c => c.name === product.category));
    setEditingProduct(product);
    setShowAddForm(true);
  };

  const updateQaRow = (i, field, value) => setQaRows(rows => rows.map((r, idx) => idx === i ? { ...r, [field]: value } : r));
  const addQaRow = () => setQaRows(rows => [...rows, emptyQaRow()]);
  const removeQaRow = (i) => setQaRows(rows => rows.length > 1 ? rows.filter((_, idx) => idx !== i) : rows);

  // Keeps the Add/Edit Product page in sync with the URL — /dashboard/products/new
  // and /dashboard/products/edit/:id are real, bookmarkable/back-button-able routes
  // (App.js mounts this whole dashboard at "/dashboard/*"), not just a client-side
  // flag. Runs again once `products` finishes loading so a direct link to an edit
  // URL (page refresh, shared link) still resolves correctly.
  useEffect(() => {
    const rest = location.pathname.replace(/^\/dashboard\/?/, '');
    const segments = rest.split('/').filter(Boolean);
    if (segments[0] === 'products' && segments[1] === 'new') {
      setActiveTabState('products');
      if (!showAddForm || editingProduct) activateAddForm();
    } else if (segments[0] === 'products' && segments[1] === 'edit' && segments[2]) {
      setActiveTabState('products');
      const product = products.find(p => String(p.id) === segments[2]);
      if (product && editingProduct?.id !== product.id) activateEditForm(product);
    } else {
      setActiveTabState(getTabFromPath(location.pathname));
      if (showAddForm) setShowAddForm(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, products]);

  const handleDelete = (product) => {
    setConfirmDialog({
      title: 'Delete this product?',
      message: `"${product.name}" will be permanently removed. This can't be undone.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setConfirmDialog(null);
        setDeletingId(product.id);
        try {
          await api.delete(`/ecommerce/products/${product.id}/`);
          toast.success('Product deleted');
          fetchProducts();
        } catch (err) {
          toast.error(err.response?.data?.error || 'Failed to delete product');
        } finally {
          setDeletingId(null);
        }
      },
    });
  };

  const handleToggleActive = async (product) => {
    setTogglingActiveId(product.id);
    try {
      await api.post(`/ecommerce/products/${product.id}/toggle-active/`);
      toast.success(product.is_active === false ? 'Listing activated' : 'Listing deactivated');
      fetchProducts();
    } catch (err) {
      toast.error('Failed to update listing visibility');
    } finally {
      setTogglingActiveId(null);
    }
  };

  const handleBulkDelete = () => {
    setConfirmDialog({
      title: 'Delete selected products?',
      message: `${selectedProductIds.length} selected product(s) will be permanently removed. This can't be undone.`,
      confirmLabel: 'Delete all',
      onConfirm: async () => {
        setConfirmDialog(null);
        for (const id of selectedProductIds) {
          try { await api.delete(`/ecommerce/products/${id}/`); } catch (err) { console.error('Delete failed', id, err); }
        }
        setSelectedProductIds([]);
        toast.success('Selected products deleted');
        fetchProducts();
      },
    });
  };

  const exportProductsCsv = (rows) => {
    const header = ['ID', 'Name', 'Category', 'Price', 'Sell Price', 'Stock', 'Status'];
    const lines = rows.map(p => [
      p.id, `"${(p.name || '').replace(/"/g, '""')}"`, p.category, p.price, p.discount_price || p.price, p.stock, productStatusMeta(p).label,
    ].join(','));
    const csv = [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'my-products.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  const handleLogoFile = async (file) => {
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { toast.error('Image must be under 5MB'); return; }
    setUploadingLogo(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      await api.patch('/auth/seller-profile/', { store_logo: dataUrl });
      updateUser({ seller_profile: { ...user.seller_profile, store_logo: dataUrl } });
      toast.success('Logo updated');
    } catch (err) {
      console.error(err);
      toast.error('Could not update logo');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleMainImageFile = async (file) => {
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE) { setFormError('Image must be under 5MB'); return; }
    const dataUrl = await fileToDataUrl(file);
    setForm(f => ({ ...f, image: dataUrl }));
  };

  const handleExtraImageFiles = async (files) => {
    for (const file of Array.from(files)) {
      if (file.size > MAX_IMAGE_SIZE) { setFormError(`${file.name} is over 5MB and was skipped`); continue; }
      const dataUrl = await fileToDataUrl(file);
      setUploadedImages(prev => [...prev, dataUrl]);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!form.name.trim()) return setFormError('Product name is required');
    if (!form.category) return setFormError('Please select a category');
    if (!form.price || Number(form.price) <= 0) return setFormError('Enter a valid price');
    if (!form.image.trim()) return setFormError('A main image (URL or upload) is required');
    if (!form.description.trim()) return setFormError('Description is required');

    setSubmitting(true);
    try {
      const extraUrls = form.images.split(',').map(s => s.trim()).filter(Boolean);
      const payload = {
        name: form.name.trim(),
        category: form.category,
        brand: form.brand.trim(),
        price: Number(form.price),
        discount_price: form.discount_price ? Number(form.discount_price) : Number(form.price),
        stock: Number(form.stock) || 0,
        image: form.image.trim(),
        images: [form.image.trim(), ...extraUrls, ...uploadedImages],
        description: form.description.trim(),
        delivery: form.delivery.trim() || 'Free delivery by Tomorrow',
        product_shipping_charge: Number(form.shipping_charge) || 0,
        seller_info: form.seller_info.trim(),
        highlights: form.highlights.split('\n').map(s => s.trim()).filter(Boolean),
        offers: form.offers.split('\n').map(s => s.trim()).filter(Boolean),
        specifications: parseSpecifications(form.specifications),
        qa_section: qaRows.filter(r => r.q.trim() && r.a.trim()).map(r => ({ q: r.q.trim(), a: r.a.trim() })),
      };
      if (editingProduct) {
        await api.patch(`/ecommerce/products/${editingProduct.id}/`, payload);
        toast.success('Product updated');
      } else {
        const res = await api.post('/ecommerce/products/', payload);
        const newProductId = res.data.id;
        if (variantRows.length > 0) {
          let variantErrors = 0;
          for (const row of variantRows) {
            try {
              const vRes = await api.post('/ecommerce/product-variants/', {
                product: newProductId,
                attributes: row.attributes,
                hex_code: row.hex || '',
                regular_price: row.regularPrice ? Number(row.regularPrice) : null,
                price: Number(row.price) || Number(form.price),
                stock: Number(row.stock) || 0,
              });
              const newVariantId = vRes.data.id;
              for (const img of row.images || []) {
                try {
                  await api.post(`/ecommerce/product-variants/${newVariantId}/images/`, { image: img.image, order: img.order });
                } catch { /* one bad image shouldn't fail the whole variant */ }
              }
            } catch (err) {
              variantErrors += 1;
            }
          }
          if (variantErrors > 0) toast.error(`${variantErrors} of ${variantRows.length} variants failed to save`);
        }
        toast.success('Product submitted for admin review');
      }
      resetForm();
      setShowAddForm(false);
      navigate('/dashboard/products');
      fetchProducts();
    } catch (err) {
      const data = err.response?.data;
      const msg = data?.error || data?.name?.[0] || data?.price?.[0] || data?.detail || 'Failed to save product';
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // Derived live metrics for the Overview widgets (100% real seller data)
  const overviewMetrics = useMemo(() => {
    const inStock = products.filter(p => Number(p.stock) >= 10).length;
    const lowStock = products.filter(p => Number(p.stock) > 0 && Number(p.stock) < 10).length;
    const outOfStock = products.filter(p => Number(p.stock) <= 0).length;

    const orderCounts = orders?.counts || {};
    const totalOrders = Object.values(orderCounts).reduce((a, b) => a + Number(b || 0), 0);
    const deliveredOrders = Number(orderCounts.delivered || 0);
    const shippedOrders = Number(orderCounts.shipped || 0);
    const pendingOrders = Number(orderCounts.pending || 0) + Number(orderCounts.processing || 0);
    const cancelledOrders = Number(orderCounts.cancelled || 0) + Number(orderCounts.return_requested || 0);

    const shipmentData = [
      { name: 'Delivered', value: deliveredOrders, color: '#16A34A' },
      { name: 'On Delivery', value: shippedOrders, color: '#0EA5E9' },
      { name: 'Processing', value: pendingOrders, color: '#F59E0B' },
      { name: 'Cancelled', value: cancelledOrders, color: '#EF4444' },
    ];

    // Top selling products from analytics or orders fallback
    const salesByProduct = {};
    (orders?.results || []).forEach(it => {
      const key = it.product_name || 'Product';
      if (!salesByProduct[key]) {
        salesByProduct[key] = { name: key, image: it.product_image, revenue: 0, units: 0 };
      }
      salesByProduct[key].revenue += Number(it.price || 0) * Number(it.quantity || 1);
      salesByProduct[key].units += Number(it.quantity || 1);
    });
    const rankedFromOrders = Object.values(salesByProduct).sort((a, b) => b.revenue - a.revenue);
    const topProducts = rankedFromOrders.length > 0
      ? rankedFromOrders.slice(0, 4).map(tp => {
          const match = products.find(p => p.name === tp.name);
          return { ...tp, stock: match ? Number(match.stock) : null };
        })
      : products.slice(0, 4).map(p => ({
          name: p.name,
          image: p.image,
          revenue: Number(p.discount_price || p.price || 0),
          units: null,
          stock: Number(p.stock),
        }));

    // Category distribution for bar chart
    const catMap = {};
    products.forEach(p => {
      const cat = p.category || 'Other';
      if (!catMap[cat]) catMap[cat] = { name: cat.length > 12 ? `${cat.slice(0, 11)}…` : cat, fullName: cat, listings: 0, inStock: 0 };
      catMap[cat].listings += 1;
      if (Number(p.stock) > 0) catMap[cat].inStock += 1;
    });
    const categoryData = Object.values(catMap).sort((a, b) => b.listings - a.listings).slice(0, 6);

    const reviewList = Array.isArray(reviews) ? reviews : [];
    const avgRating = reviewList.length > 0
      ? (reviewList.reduce((acc, r) => acc + Number(r.rating || 0), 0) / reviewList.length).toFixed(1)
      : '—';

    return {
      inStock,
      lowStock,
      outOfStock,
      totalOrders,
      shipmentData,
      hasShipmentData: shipmentData.some(d => d.value > 0),
      topProducts,
      recentOrders: (orders?.results || []).slice(0, 4),
      categoryData,
      reviewCount: reviewList.length,
      avgRating,
    };
  }, [products, orders, reviews]);

  return (
    <div className={`min-h-[calc(100vh-49px)] bg-[#F5F8F7] dark:bg-gray-900 ${showAddForm ? 'p-3 sm:p-5' : ''}`}>
      {!showAddForm && (
      <>
      <div className="flex flex-col lg:flex-row items-stretch min-h-[calc(100vh-49px)]">
        {/* Dark Collabo Teal Sidebar — flush to left edge & touching h-12 (48px) navbar bottom */}
        {/* Desktop: a 60px icon rail; hovering (or tabbing into) it slides the full
            menu out OVER the page so the content never reflows. Mobile: unchanged
            horizontal menu with labels. */}
        <aside className="group/sb w-full lg:w-[60px] shrink-0 lg:sticky lg:top-[49px] lg:self-start lg:h-[calc(100vh-49px)] lg:-mt-[1px] z-30">
          <div className="bg-[#0B353B] text-white px-2.5 py-4 flex flex-col justify-between lg:absolute lg:inset-y-0 lg:left-0 lg:w-[60px] lg:hover:w-[200px] lg:focus-within:w-[200px] lg:overflow-y-auto lg:overflow-x-hidden lg:transition-[width] lg:duration-200 lg:ease-out lg:hover:shadow-2xl lg:focus-within:shadow-2xl">
          <div>
            {/* Store Identity Header inside Sidebar */}
            <div className="flex items-center gap-2.5 pb-3.5 mb-3.5 px-1 lg:px-0.5 border-b border-white/10">
              <label
                title="Upload store logo"
                className="relative w-9 h-9 rounded-lg bg-gradient-to-tr from-[#F26B3A] to-amber-500 text-white flex items-center justify-center shadow-sm cursor-pointer overflow-hidden group shrink-0"
              >
                {user?.seller_profile?.store_logo ? (
                  <img src={user.seller_profile.store_logo} alt="Store logo" className="w-full h-full object-cover" />
                ) : (
                  <ShoppingBag className="w-4 h-4 stroke-[2.25]" />
                )}
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  {uploadingLogo ? (
                    <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Upload className="w-3 h-3 text-white" />
                  )}
                </div>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingLogo}
                  onChange={(e) => { handleLogoFile(e.target.files[0]); e.target.value = ''; }}
                />
              </label>
              <div className="min-w-0 lg:opacity-0 lg:group-hover/sb:opacity-100 lg:group-focus-within/sb:opacity-100 lg:transition-opacity lg:duration-200">
                <p className="text-[13px] font-extrabold text-white truncate leading-tight">
                  {user?.seller_profile?.store_name || 'Seller Hub'}
                </p>
                <p className="text-[10px] text-teal-200/75 font-medium mt-0.5">Collabo Seller</p>
              </div>
            </div>

            <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
              {[
                { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
                { id: 'orders', label: 'Order Management', icon: ClipboardList },
                { id: 'products', label: 'Products', icon: LayoutGrid },
                { id: 'inventory', label: 'Inventory', icon: Boxes },
                { id: 'pricing', label: 'Pricing & Discounts', icon: Tag },
                { id: 'payouts', label: 'Payouts', icon: Wallet },
                { id: 'ads', label: 'Ads', icon: Megaphone },
                { id: 'reviews', label: 'Reviews', icon: Star },
                { id: 'analytics', label: 'Sales Analytics', icon: TrendingUp },
                { id: 'store', label: 'My Store', icon: Store },
              ].map(item => (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  className={`flex items-center gap-2 lg:gap-3 px-2.5 lg:px-3 py-2 rounded-lg text-[11.5px] font-semibold whitespace-nowrap transition-all shrink-0 ${
                    activeTab === item.id
                      ? 'bg-[#F26B3A] text-white shadow-md shadow-orange-950/30'
                      : 'text-teal-100/75 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <item.icon className="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0" />
                  <span className="lg:opacity-0 lg:group-hover/sb:opacity-100 lg:group-focus-within/sb:opacity-100 lg:transition-opacity lg:duration-200">{item.label}</span>
                </button>
              ))}
            </nav>
          </div>

          <div className="hidden lg:block pt-3 mt-4 border-t border-white/10">
            <button
              type="button"
              onClick={logout}
              title="Log Out"
              aria-label="Log Out"
              className="w-full flex items-center gap-2 lg:gap-3 px-2.5 lg:px-3 py-2 rounded-lg text-[11.5px] font-semibold whitespace-nowrap text-teal-100/75 hover:bg-white/10 hover:text-white transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0" />
              <span className="lg:opacity-0 lg:group-hover/sb:opacity-100 lg:group-focus-within/sb:opacity-100 lg:transition-opacity lg:duration-200">Log Out</span>
            </button>
          </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="flex-1 min-w-0 p-4 sm:p-5 space-y-5">
          {/* Top Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-extrabold text-[#0C2538] dark:text-white tracking-tight">
                {activeTab === 'overview'
                  ? 'Dashboard'
                  : activeTab === 'orders'
                    ? 'Order Management'
                    : activeTab === 'products'
                      ? 'Products'
                      : activeTab === 'inventory'
                        ? 'Inventory Management'
                        : activeTab === 'pricing'
                          ? 'Pricing & Discounts'
                          : activeTab === 'payouts'
                            ? 'Payouts & Earnings'
                            : activeTab === 'ads'
                              ? 'Advertising'
                              : activeTab === 'reviews'
                              ? 'Customer Reviews'
                              : activeTab === 'analytics'
                                ? 'Sales Analytics'
                                : 'My Store'}
              </h1>
              {activeTab === 'products' && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Manage inventory, pricing and availability across your store
                </p>
              )}
              {activeTab === 'inventory' && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Monitor stock levels, restock quickly, and prevent out-of-stock listings
                </p>
              )}
              {activeTab === 'pricing' && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Manage product prices, active discounts, and quickly adjust sale offers
                </p>
              )}
              {activeTab === 'payouts' && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Track your earnings, withdraw available balance, and review settlement history
                </p>
              )}
              {activeTab === 'reviews' && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Monitor buyer ratings, read verified feedback, and track store satisfaction
                </p>
              )}
              {activeTab === 'analytics' && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Track revenue trends, average order value, best-selling products, and fulfillment performance
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {activeTab === 'products' && (
                <>
                  <button
                    onClick={() => exportProductsCsv(products)}
                    className="flex items-center justify-center gap-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 text-xs font-semibold px-3 py-2 rounded-xl transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" /> Export
                  </button>
                  <button
                    onClick={() => setShowBulk(true)}
                    className="flex items-center justify-center gap-1 bg-white dark:bg-gray-800 border border-[#F26B3A]/40 text-[#F26B3A] hover:bg-[#FFF3EE] text-xs font-semibold px-3 py-2 rounded-xl transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" /> Bulk Upload
                  </button>
                </>
              )}
              {(activeTab === 'overview' || activeTab === 'products') && (
                <button
                  onClick={openAddForm}
                  className="flex items-center justify-center gap-1.5 bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-xs font-bold px-4 py-2 rounded-xl transition-colors shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Product
                </button>
              )}
            </div>
          </div>

      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* Review Notice Banner — auto-hides after 5s on each load/open */}
          {showReviewNotice && (
            <div className="bg-[#EAF5F5] dark:bg-teal-950/40 border border-[#CBEBE8] dark:border-teal-800 rounded-xl px-4 py-2.5 text-xs text-[#135562] dark:text-teal-200 flex items-center gap-2 transition-opacity duration-300">
              <AlertCircle className="w-4 h-4 shrink-0 text-[#1B6B6B]" />
              <span>New products are reviewed by our team before they go live. Once approved, buyers can purchase them right away.</span>
            </div>
          )}

          {/* Row 1: 4 Primary Reference-Style Pastel KPI Cards with Custom Duotone Icons */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                label: 'Total Sales',
                value: earnings ? `₹${Number(earnings.total_revenue).toLocaleString('en-IN')}` : '—',
                sub: earnings ? `Net ₹${Number(earnings.net_earnings).toLocaleString('en-IN')}` : 'Gross revenue',
                card: 'bg-[#EFE8FF] dark:bg-violet-900/30',
                badge: 'bg-white/80 dark:bg-violet-950/60 ring-1 ring-violet-200/90 dark:ring-violet-700/60',
                customIcon: (
                  <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7">
                    <rect x="4" y="16" width="4" height="8" rx="1.5" fill="#C4B5FD" />
                    <rect x="10.5" y="12" width="4" height="12" rx="1.5" fill="#A78BFA" />
                    <rect x="17" y="8" width="4" height="16" rx="1.5" fill="#7C3AED" />
                    <path d="M5 12.5L11.5 7.5L15.5 9.5L22.5 4" stroke="#5B21B6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M18.5 4H22.5V8" stroke="#5B21B6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="23.5" cy="13.5" r="2" fill="#F26B3A" />
                  </svg>
                ),
              },
              {
                label: 'Total Orders',
                value: overviewMetrics.totalOrders,
                sub: `${orders?.counts?.delivered || 0} delivered`,
                card: 'bg-[#E5F4FF] dark:bg-sky-900/30',
                badge: 'bg-white/80 dark:bg-sky-950/60 ring-1 ring-sky-200/90 dark:ring-sky-700/60',
                customIcon: (
                  <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7">
                    <path d="M6 10.5C6 9.4 6.9 8.5 8 8.5H19C20.1 8.5 21 9.4 21 10.5L22 21.5C22 22.6 21.1 23.5 20 23.5H7C5.9 23.5 5 22.6 5 21.5L6 10.5Z" fill="#BAE6FD" stroke="#0369A1" strokeWidth="1.75" strokeLinejoin="round" />
                    <path d="M10 10.5V7.5C10 5.6 11.6 4 13.5 4C15.4 4 17 5.6 17 7.5V10.5" stroke="#0369A1" strokeWidth="1.75" strokeLinecap="round" />
                    <circle cx="20.5" cy="19.5" r="5" fill="#0284C7" stroke="#FFFFFF" strokeWidth="1.5" />
                    <path d="M18.5 19.5L19.9 20.9L22.6 18.2" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ),
              },
              {
                label: 'Low Stock Items',
                value: overviewMetrics.lowStock + overviewMetrics.outOfStock,
                sub: `${overviewMetrics.outOfStock} out of stock`,
                card: 'bg-[#FFF1E8] dark:bg-orange-900/30',
                badge: 'bg-white/80 dark:bg-orange-950/60 ring-1 ring-orange-200/90 dark:ring-orange-700/60',
                customIcon: (
                  <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7">
                    <path d="M13 4.5L21.5 9V18.5L13 23L4.5 18.5V9L13 4.5Z" fill="#FED7AA" stroke="#C2410C" strokeWidth="1.7" strokeLinejoin="round" />
                    <path d="M4.5 9L13 13.5L21.5 9" stroke="#C2410C" strokeWidth="1.7" strokeLinejoin="round" />
                    <path d="M13 13.5V23" stroke="#C2410C" strokeWidth="1.7" strokeLinecap="round" />
                    <circle cx="21" cy="19.5" r="5" fill="#F26B3A" stroke="#FFFFFF" strokeWidth="1.5" />
                    <path d="M21 17.2V20" stroke="#FFFFFF" strokeWidth="1.75" strokeLinecap="round" />
                    <circle cx="21" cy="21.9" r="0.9" fill="#FFFFFF" />
                  </svg>
                ),
              },
              {
                label: 'Available Balance',
                value: earnings ? `₹${Number(earnings.available_balance).toLocaleString('en-IN')}` : '—',
                sub: earnings ? `${earnings.commission_rate}% commission` : 'Ready to withdraw',
                card: 'bg-[#E8F7F2] dark:bg-emerald-900/30',
                badge: 'bg-white/80 dark:bg-emerald-950/60 ring-1 ring-teal-200/90 dark:ring-teal-700/60',
                customIcon: (
                  <svg viewBox="0 0 28 28" fill="none" className="w-7 h-7">
                    <rect x="4" y="8" width="18" height="14" rx="3.5" fill="#99F6E4" stroke="#135562" strokeWidth="1.75" />
                    <path d="M6.5 8V6.8C6.5 5.6 7.5 4.7 8.7 4.9L19.5 6.4" stroke="#1B6B6B" strokeWidth="1.65" strokeLinecap="round" />
                    <rect x="15.5" y="13" width="8.5" height="5" rx="2" fill="#1B6B6B" stroke="#FFFFFF" strokeWidth="1.3" />
                    <circle cx="18.3" cy="15.5" r="1.1" fill="#FFFFFF" />
                    <circle cx="22.5" cy="7.5" r="2.2" fill="#F26B3A" />
                  </svg>
                ),
              },
            ].map(s => (
              <div key={s.label} className={`rounded-2xl px-4 py-3 shadow-xs transition-all hover:shadow-md ${s.card}`}>
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 leading-tight">{s.label}</p>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <div>
                    <p className="text-xl font-extrabold text-[#0C2538] dark:text-white leading-tight">{s.value}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium leading-tight">{s.sub}</p>
                  </div>
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${s.badge}`}>
                    {s.customIcon}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Row 2: Sales Overview Chart (8 cols) + Inventory Status Card (4 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-8">
              {analytics?.monthly ? (
                renderRevenueChart('sellerRevenueFill')
              ) : (
                <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 p-8 shadow-xs h-full flex items-center justify-center">
                  <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
                </div>
              )}
            </div>

            <div className="lg:col-span-4 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 p-5 shadow-xs flex flex-col justify-between">
              <div>
                <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white mb-4">Inventory Status</h3>
                <div>
                  {[
                    { label: 'In Stock', value: overviewMetrics.inStock, dot: 'bg-emerald-500', text: 'text-emerald-600' },
                    { label: 'Low Stock', value: overviewMetrics.lowStock, dot: 'bg-amber-500', text: 'text-amber-600' },
                    { label: 'Out of Stock', value: overviewMetrics.outOfStock, dot: 'bg-rose-500', text: 'text-rose-600' },
                    { label: 'Total Listings', value: counts.all, dot: 'bg-[#1B6B6B]', text: 'text-[#1B6B6B]' },
                  ].map((row) => (
                    <div key={row.label} className="py-3.5 flex items-center justify-between border-b border-slate-400/80 dark:border-gray-500 last:border-b-0">
                      <div className="flex items-center gap-2.5">
                        <span className={`w-2.5 h-2.5 rounded-full ${row.dot}`} />
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{row.label}</span>
                      </div>
                      <span className="text-sm font-extrabold text-[#0C2538] dark:text-white">{row.value}</span>
                    </div>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('inventory')}
                className="mt-4 w-full bg-[#1B6B6B] hover:bg-[#135562] text-white text-xs font-bold py-2.5 rounded-xl transition-colors shadow-xs"
              >
                Manage Inventory
              </button>
            </div>
          </div>

          {/* Row 3: Top Selling Products (5 cols) + Recent Orders (4 cols) + Shipment Status Donut (3 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Top Selling Products */}
            <div className="lg:col-span-5 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white">Top Selling Products</h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('products')}
                  className="text-xs font-bold text-[#1B6B6B] hover:text-[#F26B3A] inline-flex items-center gap-0.5 transition-colors"
                >
                  View All <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {overviewMetrics.topProducts.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">No products listed yet</p>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-12 text-[10px] font-bold uppercase tracking-wider text-slate-400 pb-1 border-b border-slate-100 dark:border-gray-700">
                    <span className="col-span-7">Product</span>
                    <span className="col-span-3 text-right">Sales</span>
                    <span className="col-span-2 text-right">Stock</span>
                  </div>
                  {overviewMetrics.topProducts.map((tp, idx) => (
                    <div key={idx} className="grid grid-cols-12 items-center gap-2 py-1">
                      <div className="col-span-7 flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-slate-50 dark:bg-gray-700 border border-slate-100 dark:border-gray-600 overflow-hidden shrink-0 flex items-center justify-center">
                          {tp.image ? (
                            <img src={tp.image} alt={tp.name} className="w-full h-full object-cover" />
                          ) : (
                            <Package className="w-4 h-4 text-slate-300" />
                          )}
                        </div>
                        <p className="text-xs font-semibold text-[#0C2538] dark:text-white truncate">{tp.name}</p>
                      </div>
                      <p className="col-span-3 text-xs font-extrabold text-[#0C2538] dark:text-white text-right">
                        ₹{Number(tp.revenue).toLocaleString('en-IN')}
                      </p>
                      <span className={`col-span-2 text-[11px] font-bold text-right ${
                        tp.stock === null ? 'text-slate-400' : tp.stock <= 0 ? 'text-rose-600' : tp.stock < 10 ? 'text-amber-600' : 'text-emerald-600'
                      }`}>
                        {tp.stock === null ? '—' : tp.stock}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Orders */}
            <div className="lg:col-span-4 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white">Recent Orders</h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('orders')}
                  className="text-xs font-bold text-[#1B6B6B] hover:text-[#F26B3A] inline-flex items-center gap-0.5 transition-colors"
                >
                  View All <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {overviewMetrics.recentOrders.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">No orders received yet</p>
              ) : (
                <div className="space-y-2.5">
                  {overviewMetrics.recentOrders.map((ord) => {
                    const st = (ord.order_status || '').toLowerCase();
                    const pillCls =
                      st === 'delivered'
                        ? 'bg-emerald-50 text-emerald-700'
                        : st === 'shipped'
                          ? 'bg-[#EAF5F5] text-[#1B6B6B]'
                          : st === 'cancelled'
                            ? 'bg-rose-50 text-rose-600'
                            : 'bg-amber-50 text-amber-700';
                    return (
                      <div key={ord.order_item_id} className="flex items-center justify-between gap-2 py-2 border-b border-slate-100 dark:border-gray-700 last:border-0">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#0C2538] dark:text-white truncate">{ord.order_id}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{ord.product_name}</p>
                        </div>
                        <span className={`text-[10px] font-bold capitalize px-2.5 py-1 rounded-full shrink-0 ${pillCls}`}>
                          {(ord.order_status || 'pending').replace('_', ' ')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Shipment Status Donut */}
            <div className="lg:col-span-3 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white">Shipment Status</h3>
              </div>
              <div className="h-[145px] w-full flex items-center justify-center">
                {overviewMetrics.hasShipmentData ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={overviewMetrics.shipmentData.filter(d => d.value > 0)}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={38}
                        outerRadius={58}
                        paddingAngle={3}
                      >
                        {overviewMetrics.shipmentData.filter(d => d.value > 0).map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          fontSize: '11px',
                          padding: '5px 9px',
                          borderRadius: '8px',
                          border: '1px solid #e2e8f0',
                          boxShadow: '0 4px 12px rgba(12, 37, 56, 0.08)',
                        }}
                        itemStyle={{ fontSize: '11px', padding: '1px 0' }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-slate-400 text-center">No shipment data yet</p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 pt-2 text-[10.5px] font-medium text-slate-600 dark:text-slate-300">
                {overviewMetrics.shipmentData.map((d) => (
                  <div key={d.name} className="flex items-center gap-1.5 truncate">
                    <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: d.color }} />
                    <span className="truncate">{d.name} ({d.value})</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Row 4: Listing & Store Health (5 cols) + Category Breakdown Bar Chart (7 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Store & Listing Activity */}
            <div className="lg:col-span-5 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 p-5 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="space-y-3 w-full sm:w-auto">
                <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white">Store Activity</h3>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-6">
                    <span className="text-slate-500">Live Listings</span>
                    <span className="font-extrabold text-[#0C2538] dark:text-white">{counts.approved}</span>
                  </div>
                  <div className="flex items-center justify-between gap-6">
                    <span className="text-slate-500">Pending Review</span>
                    <span className="font-extrabold text-amber-600">{counts.pending}</span>
                  </div>
                  <div className="flex items-center justify-between gap-6">
                    <span className="text-slate-500">Customer Reviews</span>
                    <span className="font-extrabold text-[#1B6B6B]">{overviewMetrics.reviewCount}</span>
                  </div>
                  <div className="flex items-center justify-between gap-6">
                    <span className="text-slate-500">Avg. Rating</span>
                    <span className="font-extrabold text-[#F26B3A]">{overviewMetrics.avgRating} ★</span>
                  </div>
                </div>
              </div>
              <div className="w-[150px] h-[150px] shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={[
                        { name: 'Live', value: Math.max(counts.approved, 0), color: '#1B6B6B' },
                        { name: 'Pending', value: Math.max(counts.pending, 0), color: '#F59E0B' },
                        { name: 'Rejected', value: Math.max(counts.rejected, 0), color: '#EF4444' },
                      ].filter(d => d.value > 0)}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={36}
                      outerRadius={62}
                      paddingAngle={2}
                    >
                      {[
                        { name: 'Live', value: Math.max(counts.approved, 0), color: '#1B6B6B' },
                        { name: 'Pending', value: Math.max(counts.pending, 0), color: '#F59E0B' },
                        { name: 'Rejected', value: Math.max(counts.rejected, 0), color: '#EF4444' },
                      ].filter(d => d.value > 0).map(entry => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        fontSize: '11px',
                        padding: '5px 9px',
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 4px 12px rgba(12, 37, 56, 0.08)',
                      }}
                      itemStyle={{ fontSize: '11px', padding: '1px 0' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Category Performance Bar Chart */}
            <div className="lg:col-span-7 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white">Catalog Performance by Category</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Active categories: <strong className="text-[#0C2538] dark:text-white">{overviewMetrics.categoryData.length}</strong>
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[10.5px] font-semibold text-slate-500">
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#1B6B6B]" /> Total</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#F26B3A]" /> In Stock</span>
                </div>
              </div>
              <div className="h-[160px] w-full">
                {overviewMetrics.categoryData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overviewMetrics.categoryData} barGap={4}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} stroke="#94a3b8" axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10 }} stroke="#94a3b8" axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip
                        cursor={{ fill: 'rgba(27, 107, 107, 0.06)' }}
                        contentStyle={{
                          fontSize: '11px',
                          padding: '6px 10px',
                          borderRadius: '10px',
                          border: '1px solid #e2e8f0',
                          boxShadow: '0 4px 12px rgba(12, 37, 56, 0.08)',
                          lineHeight: '1.35',
                        }}
                        labelStyle={{ fontSize: '11px', fontWeight: 700, color: '#0C2538', marginBottom: '2px' }}
                        itemStyle={{ fontSize: '11px', padding: '1px 0' }}
                      />
                      <Bar dataKey="listings" name="Listings" fill="#1B6B6B" radius={[4, 4, 0, 0]} barSize={14} />
                      <Bar dataKey="inStock" name="In Stock" fill="#F26B3A" radius={[4, 4, 0, 0]} barSize={14} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-slate-400 text-center pt-12">Add products to see category breakdown</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'orders' && (
        <div className="space-y-4">
          {/* Row 1: Compact 4-Card Order Summary Strip (click any card to filter) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                label: 'Total Orders',
                value: Object.values(orders?.counts || {}).reduce((a, b) => a + Number(b || 0), 0),
                sub: 'All statuses',
                targetFilter: 'all',
                card: 'bg-[#EFE8FF] dark:bg-violet-900/30',
                iconBg: 'bg-white/80 text-violet-700 ring-1 ring-violet-200/90',
                Icon: ClipboardList,
              },
              {
                label: 'In Progress',
                value: Number(orders?.counts?.pending || 0) + Number(orders?.counts?.processing || 0),
                sub: `${orders?.counts?.processing || 0} processing · ${orders?.counts?.pending || 0} pending`,
                targetFilter: 'processing',
                card: 'bg-[#FFF1E8] dark:bg-orange-900/30',
                iconBg: 'bg-white/80 text-[#F26B3A] ring-1 ring-orange-200/90',
                Icon: Clock,
              },
              {
                label: 'Shipped',
                value: Number(orders?.counts?.shipped || 0),
                sub: 'On the way to buyers',
                targetFilter: 'shipped',
                card: 'bg-[#E5F4FF] dark:bg-sky-900/30',
                iconBg: 'bg-white/80 text-sky-700 ring-1 ring-sky-200/90',
                Icon: Truck,
              },
              {
                label: 'Completed',
                value: Number(orders?.counts?.delivered || 0),
                sub: `${orders?.counts?.cancelled || 0} cancelled`,
                targetFilter: 'delivered',
                card: 'bg-[#E8F7F2] dark:bg-emerald-900/30',
                iconBg: 'bg-white/80 text-[#1B6B6B] ring-1 ring-teal-200/90',
                Icon: CheckCircle2,
              },
            ].map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={() => setOrderStatusFilter(card.targetFilter)}
                className={`text-left rounded-xl px-3.5 py-2 shadow-xs transition-all hover:shadow-md flex items-center justify-between gap-2 ${card.card} ${
                  orderStatusFilter === card.targetFilter ? 'ring-2 ring-[#0B353B]/30' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 leading-tight truncate">{card.label}</p>
                  </div>
                  <div className="flex items-baseline gap-2 mt-0.5">
                    <p className="text-lg font-extrabold text-[#0C2538] dark:text-white leading-tight">{card.value}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium leading-tight truncate">{card.sub}</p>
                  </div>
                </div>
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-xs ${card.iconBg}`}>
                  <card.Icon className="w-4 h-4" strokeWidth={2.2} />
                </div>
              </button>
            ))}
          </div>

          {/* Main Orders Card */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs overflow-hidden">
            {/* Search + Export Header */}
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-gray-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search by Order ID, product, SKU, or customer..."
                  className="w-full pl-9 pr-8 py-2 text-xs rounded-xl bg-slate-50 dark:bg-gray-900 border border-slate-200 dark:border-gray-700 text-[#0C2538] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/25 focus:border-[#1B6B6B]"
                />
                {orderSearch && (
                  <button
                    type="button"
                    onClick={() => setOrderSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Showing <strong className="text-[#0C2538] dark:text-white">{filteredOrders.length}</strong> order{filteredOrders.length === 1 ? '' : 's'}
                </span>
                <button
                  type="button"
                  onClick={() => exportOrdersCsv(filteredOrders)}
                  disabled={!filteredOrders.length}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 text-[#0C2538] dark:text-gray-200 hover:bg-slate-200/80 dark:hover:bg-gray-600 text-xs font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
              </div>
            </div>

            {/* Status Filter Pills */}
            <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-slate-100 dark:border-gray-700 bg-slate-50/60 dark:bg-gray-900/30 overflow-x-auto">
              {[
                { id: 'all', label: 'All', icon: ClipboardList },
                { id: 'pending', label: 'Pending', icon: Clock },
                { id: 'processing', label: 'Processing', icon: Clock },
                { id: 'shipped', label: 'Shipped', icon: Truck },
                { id: 'delivered', label: 'Completed', icon: CheckCircle2 },
                { id: 'cancelled', label: 'Cancelled', icon: Ban },
                { id: 'return_requested', label: 'Returns', icon: RotateCcw },
              ].map(f => {
                const n = f.id === 'all'
                  ? Object.values(orders?.counts || {}).reduce((a, b) => a + Number(b || 0), 0)
                  : (orders?.counts?.[f.id] || 0);
                const active = orderStatusFilter === f.id;
                return (
                  <button
                    key={f.id}
                    onClick={() => setOrderStatusFilter(f.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-semibold whitespace-nowrap transition-all shrink-0 ${
                      active
                        ? 'bg-[#0B353B] text-white shadow-xs'
                        : 'bg-white dark:bg-gray-800 text-slate-600 dark:text-gray-300 border border-slate-200/80 dark:border-gray-700 hover:border-[#1B6B6B]/40 hover:text-[#0C2538]'
                    }`}
                  >
                    <f.icon className="w-3.5 h-3.5" />
                    <span>{f.label}</span>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                      active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-gray-700 text-slate-500 dark:text-gray-300'
                    }`}>
                      {n}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Table / List Content */}
            {ordersLoading ? (
              <div className="flex flex-col items-center justify-center py-14 gap-2">
                <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
                <p className="text-xs text-slate-400">Loading orders...</p>
              </div>
            ) : !filteredOrders.length ? (
              <div className="text-center py-14 px-4">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-gray-700 flex items-center justify-center mx-auto mb-3">
                  <ClipboardList className="w-6 h-6 text-slate-400" />
                </div>
                <p className="text-sm font-bold text-[#0C2538] dark:text-white">
                  {orderSearch ? 'No matching orders found' : 'No orders in this status yet'}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {orderSearch ? 'Try clearing your search or switching to another status tab.' : 'New customer orders will appear here automatically.'}
                </p>
              </div>
            ) : (
              <div>
                <div className="hidden md:grid md:grid-cols-12 items-center gap-3 px-5 py-2.5 text-[10.5px] font-bold text-slate-400 dark:text-gray-500 uppercase tracking-wider bg-slate-50/70 dark:bg-gray-900/40 border-b border-slate-100 dark:border-gray-700">
                  <span className="col-span-4">Product</span>
                  <span className="col-span-2">Order ID & Date</span>
                  <span className="col-span-2">Customer</span>
                  <span className="col-span-1 text-center">Qty</span>
                  <span className="col-span-1 text-right">Amount</span>
                  <span className="col-span-2 text-right">Status</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-gray-700">
                  {filteredOrders.map(it => {
                    const st = getOrderStatusStyle(it.order_status);
                    const totalAmt = Number(it.price || 0) * Number(it.quantity || 1);
                    const placedDate = it.created_at
                      ? new Date(it.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                      : '—';
                    return (
                      <div
                        key={it.order_item_id}
                        onClick={() => setSelectedOrderItem(it)}
                        className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 px-5 py-3.5 hover:bg-[#F4FAFC]/70 dark:hover:bg-gray-900/40 transition-colors cursor-pointer group"
                      >
                        {/* Product */}
                        <div className="md:col-span-4 flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-gray-700 border border-slate-200/70 dark:border-gray-600 overflow-hidden shrink-0 flex items-center justify-center">
                            {it.product_image ? (
                              <img src={it.product_image} alt={it.product_name} className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-4 h-4 text-slate-300" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[#0C2538] dark:text-white truncate group-hover:text-[#1B6B6B] transition-colors">
                              {it.product_name}
                            </p>
                            {it.variant_sku ? (
                              <p className="text-[10.5px] text-slate-400 truncate mt-0.5">
                                {Object.entries(it.variant_attributes || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                                {Object.keys(it.variant_attributes || {}).length ? ' · ' : ''}SKU {it.variant_sku}
                              </p>
                            ) : (
                              <p className="text-[10.5px] text-slate-400 mt-0.5">₹{Number(it.price || 0).toLocaleString('en-IN')} / unit</p>
                            )}
                          </div>
                        </div>

                        {/* Order ID & Date */}
                        <div className="md:col-span-2 min-w-0 flex md:block items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-bold text-[#0C2538] dark:text-gray-200 truncate">{it.order_id}</span>
                            <button
                              type="button"
                              title="Copy Order ID"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigator.clipboard?.writeText(it.order_id);
                                toast.success('Order ID copied');
                              }}
                              className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-[#1B6B6B] transition-opacity shrink-0"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </div>
                          <p className="text-[10.5px] text-slate-400 mt-0.5">{placedDate}</p>
                        </div>

                        {/* Customer */}
                        <div className="md:col-span-2 min-w-0 flex items-center gap-1.5">
                          <div className="w-6 h-6 rounded-full bg-[#EAF5F5] dark:bg-teal-950/60 text-[#1B6B6B] dark:text-teal-300 flex items-center justify-center shrink-0">
                            <User className="w-3 h-3" />
                          </div>
                          <span className="text-xs font-medium text-slate-600 dark:text-gray-300 truncate">
                            {it.buyer_username || 'Guest Buyer'}
                          </span>
                        </div>

                        {/* Qty */}
                        <div className="md:col-span-1 flex md:justify-center items-center gap-1">
                          <span className="md:hidden text-[11px] text-slate-400">Qty:</span>
                          <span className="inline-flex items-center justify-center min-w-[26px] px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-gray-700 text-xs font-bold text-[#0C2538] dark:text-white">
                            {it.quantity}
                          </span>
                        </div>

                        {/* Amount & Payment */}
                        <div className="md:col-span-1 md:text-right flex md:block items-center justify-between">
                          <p className="text-[13px] font-extrabold text-[#0C2538] dark:text-white">
                            ₹{totalAmt.toLocaleString('en-IN')}
                          </p>
                          {it.payment_status && (
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 mt-0.5">
                              {String(it.payment_status).replace('_', ' ')}
                            </p>
                          )}
                        </div>

                        {/* Status */}
                        <div className="md:col-span-2 flex items-center md:justify-end gap-2">
                          <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold capitalize px-2.5 py-1 rounded-full ${st.badge}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                            {String(it.order_status || 'pending').replace('_', ' ')}
                          </span>
                          <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#1B6B6B] transition-colors hidden md:block shrink-0" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Order Quick-View Modal */}
          {selectedOrderItem && (
            <div
              className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
              onClick={() => setSelectedOrderItem(null)}
            >
              <div
                className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-gray-700 w-full max-w-lg overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bg-[#0B353B] text-white px-5 py-4 flex items-center justify-between">
                  <div>
                    <p className="text-[10.5px] uppercase tracking-wider text-teal-200/80 font-semibold">Order Details</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <h4 className="text-base font-extrabold">{selectedOrderItem.order_id}</h4>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(selectedOrderItem.order_id);
                          toast.success('Order ID copied');
                        }}
                        className="text-teal-200 hover:text-white"
                        title="Copy Order ID"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedOrderItem(null)}
                    className="p-1.5 rounded-lg text-teal-200 hover:bg-white/10 hover:text-white transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 space-y-4">
                  {/* Product Summary */}
                  <div className="flex items-center gap-3.5 p-3 rounded-xl bg-slate-50 dark:bg-gray-900/50 border border-slate-100 dark:border-gray-700">
                    <img
                      src={selectedOrderItem.product_image}
                      alt={selectedOrderItem.product_name}
                      className="w-14 h-14 rounded-xl object-cover bg-white border border-slate-200/70 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[#0C2538] dark:text-white leading-snug">
                        {selectedOrderItem.product_name}
                      </p>
                      {selectedOrderItem.variant_sku && (
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {Object.entries(selectedOrderItem.variant_attributes || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                          {Object.keys(selectedOrderItem.variant_attributes || {}).length ? ' · ' : ''}SKU {selectedOrderItem.variant_sku}
                        </p>
                      )}
                      <p className="text-xs font-bold text-[#1B6B6B] mt-1">
                        ₹{Number(selectedOrderItem.price || 0).toLocaleString('en-IN')} × {selectedOrderItem.quantity} = ₹{(Number(selectedOrderItem.price || 0) * Number(selectedOrderItem.quantity || 1)).toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>

                  {/* Metadata Grid */}
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl border border-slate-100 dark:border-gray-700">
                      <p className="text-[10.5px] text-slate-400 font-semibold">Customer</p>
                      <p className="font-bold text-[#0C2538] dark:text-white mt-0.5 truncate">
                        {selectedOrderItem.buyer_username || 'Guest Buyer'}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-100 dark:border-gray-700">
                      <p className="text-[10.5px] text-slate-400 font-semibold">Order Date</p>
                      <p className="font-bold text-[#0C2538] dark:text-white mt-0.5">
                        {selectedOrderItem.created_at
                          ? new Date(selectedOrderItem.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                          : '—'}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-100 dark:border-gray-700">
                      <p className="text-[10.5px] text-slate-400 font-semibold">Payment Status</p>
                      <p className="font-bold text-[#0C2538] dark:text-white capitalize mt-0.5">
                        {String(selectedOrderItem.payment_status || 'N/A').replace('_', ' ')}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl border border-slate-100 dark:border-gray-700">
                      <p className="text-[10.5px] text-slate-400 font-semibold">Order Status</p>
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold capitalize px-2.5 py-0.5 rounded-full mt-1 ${getOrderStatusStyle(selectedOrderItem.order_status).badge}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${getOrderStatusStyle(selectedOrderItem.order_status).dot}`} />
                        {String(selectedOrderItem.order_status || 'pending').replace('_', ' ')}
                      </span>
                    </div>
                  </div>

                  {/* Fulfillment Progress Bar (for non-cancelled/refunded orders) */}
                  {!['cancelled', 'refunded', 'return_requested'].includes(String(selectedOrderItem.order_status || '').toLowerCase()) && (() => {
                    const steps = ['pending', 'processing', 'shipped', 'delivered'];
                    const labels = ['Placed', 'Processing', 'Shipped', 'Delivered'];
                    const currentIdx = Math.max(0, steps.indexOf(String(selectedOrderItem.order_status || 'pending').toLowerCase()));
                    return (
                      <div className="pt-1">
                        <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-2.5">Fulfillment Progress</p>
                        <div className="grid grid-cols-4 gap-1.5">
                          {labels.map((lbl, idx) => (
                            <div key={lbl} className="space-y-1">
                              <div className={`h-1.5 rounded-full ${idx <= currentIdx ? 'bg-[#1B6B6B]' : 'bg-slate-200 dark:bg-gray-700'}`} />
                              <p className={`text-[10px] font-semibold ${idx <= currentIdx ? 'text-[#135562] dark:text-teal-300' : 'text-slate-400'}`}>
                                {lbl}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => setSelectedOrderItem(null)}
                      className="px-4 py-2 rounded-xl bg-[#0B353B] hover:bg-[#135562] text-white text-xs font-bold transition-colors"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'inventory' && (
        <div className="space-y-4">
          {/* Compact 4-Card Clickable Inventory KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                label: 'TOTAL UNITS',
                value: inventoryStats.totalUnits.toLocaleString('en-IN'),
                subLeft: `Value ₹${Math.round(inventoryStats.totalValue).toLocaleString('en-IN')}`,
                subLeftColor: 'text-[#1B6B6B] dark:text-teal-400',
                subRight: `${products.length} SKUs`,
                targetFilter: 'all',
                icon: Boxes,
              },
              {
                label: 'IN STOCK (10+)',
                value: inventoryStats.healthy,
                subLeft: 'Healthy stock',
                subLeftColor: 'text-emerald-600 dark:text-emerald-400',
                subRight: 'Ready to ship',
                targetFilter: 'in_stock',
                icon: CheckCircle2,
              },
              {
                label: 'LOW STOCK (1–9)',
                value: inventoryStats.low,
                subLeft: 'Needs restock soon',
                subLeftColor: 'text-amber-600 dark:text-amber-400',
                subRight: 'Alert',
                targetFilter: 'low_stock',
                icon: AlertCircle,
              },
              {
                label: 'OUT OF STOCK',
                value: inventoryStats.out,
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
            {!loading && products.length > 0 && (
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
                      <option value="stock_asc">Sort: Lowest Stock</option>
                      <option value="stock_desc">Sort: Highest Stock</option>
                      <option value="value_desc">Sort: Highest Stock Value</option>
                      <option value="name_asc">Sort: Name (A–Z)</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => exportInventoryCsv(filteredInventory)}
                      disabled={!filteredInventory.length}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 text-[#0C2538] dark:text-gray-200 hover:bg-slate-200/80 dark:hover:bg-gray-600 text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" /> Export CSV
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

            {loading ? (
              <div className="flex justify-center py-12">
                <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
              </div>
            ) : products.length === 0 ? (
              <div className="text-center py-14">
                <Boxes className="w-12 h-12 text-slate-300 dark:text-gray-600 mx-auto mb-3" />
                <p className="text-sm font-semibold text-[#0C2538] dark:text-white">You haven't listed any products yet</p>
                <button onClick={openAddForm} className="mt-3 text-xs font-bold text-[#F26B3A] hover:underline">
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
              <div>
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
                    const pct = Math.min(100, Math.round((stk / 50) * 100));
                    const health = stk <= 0
                      ? { label: 'Out of Stock', badge: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200', dot: 'bg-rose-500', bar: 'bg-rose-500' }
                      : stk < 10
                        ? { label: 'Low Stock', badge: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200', dot: 'bg-amber-500', bar: 'bg-amber-500' }
                        : { label: 'In Stock', badge: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200', dot: 'bg-emerald-500', bar: 'bg-[#1B6B6B]' };

                    return (
                      <div key={p.id} className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 px-5 py-3 hover:bg-[#F4FAFC]/60 dark:hover:bg-gray-900/30 transition-colors">
                        {/* Product */}
                        <div className="md:col-span-4 flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-gray-700 border border-slate-200/70 dark:border-gray-600 overflow-hidden shrink-0 flex items-center justify-center">
                            {p.image ? (
                              <img src={p.image} alt={p.name} className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-4 h-4 text-slate-300" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[#0C2538] dark:text-white truncate">{p.name}</p>
                            <p className="text-[11px] text-slate-400 truncate">{p.category} · #{p.id}</p>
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
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'pricing' && (
        <div className="space-y-4">
          {/* Compact 4-Card Pricing KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                label: 'ON SALE',
                value: pricingStats.discounted,
                subLeft: `${products.length ? Math.round((pricingStats.discounted / products.length) * 100) : 0}% of catalog`,
                subLeftColor: 'text-emerald-600 dark:text-emerald-400',
                subRight: 'Active deals',
                targetFilter: 'discounted',
                icon: Tag,
              },
              {
                label: 'FULL PRICE',
                value: pricingStats.noDiscount,
                subLeft: 'No discount applied',
                subLeftColor: 'text-slate-500 dark:text-slate-400',
                subRight: 'Regular MRP',
                targetFilter: 'no_discount',
                icon: IndianRupee,
              },
              {
                label: 'AVG. DISCOUNT',
                value: `${pricingStats.avgOff}%`,
                subLeft: `Up to ${pricingStats.maxOff}% off`,
                subLeftColor: 'text-[#F26B3A] dark:text-orange-400',
                subRight: 'On sale items',
                targetFilter: 'discounted',
                icon: TrendingUp,
              },
              {
                label: 'AVG. SALE PRICE',
                value: `₹${pricingStats.avgSale.toLocaleString('en-IN')}`,
                subLeft: `₹${pricingStats.minSale.toLocaleString('en-IN')} – ₹${pricingStats.maxSale.toLocaleString('en-IN')}`,
                subLeftColor: 'text-[#1B6B6B] dark:text-teal-400',
                subRight: 'Price range',
                targetFilter: 'all',
                icon: ShoppingBag,
              },
            ].map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={() => setPricingFilter(card.targetFilter)}
                className={`text-left bg-white dark:bg-gray-800 rounded-xl border px-3.5 py-2.5 shadow-xs hover:shadow-sm transition-all ${
                  pricingFilter === card.targetFilter && card.targetFilter !== 'all'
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

          {/* Main Pricing Table Card */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs overflow-hidden">
            {/* Toolbar */}
            {!loading && products.length > 0 && (
              <div className="px-4 py-3 border-b border-slate-100 dark:border-gray-700">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <div className="relative flex-1 min-w-[200px] max-w-xs">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        value={pricingSearch}
                        onChange={(e) => setPricingSearch(e.target.value)}
                        placeholder="Search by product, ID, or category..."
                        className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900 text-[#0C2538] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20 focus:border-[#1B6B6B]"
                      />
                      {pricingSearch && (
                        <button
                          type="button"
                          onClick={() => setPricingSearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <select
                      value={pricingCategory}
                      onChange={(e) => setPricingCategory(e.target.value)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                    >
                      <option value="all">All Categories</option>
                      {productCategories.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>

                    <select
                      value={pricingSort}
                      onChange={(e) => setPricingSort(e.target.value)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                    >
                      <option value="discount_desc">Sort: Highest Discount</option>
                      <option value="discount_asc">Sort: Lowest Discount</option>
                      <option value="price_asc">Sort: Price Low to High</option>
                      <option value="price_desc">Sort: Price High to Low</option>
                      <option value="name_asc">Sort: Name (A–Z)</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => exportPricingCsv(filteredPricing)}
                      disabled={!filteredPricing.length}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 text-[#0C2538] dark:text-gray-200 hover:bg-slate-200/80 dark:hover:bg-gray-600 text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" /> Export CSV
                    </button>
                  </div>

                  {/* Segmented Deal Filter */}
                  <div className="inline-flex items-center bg-slate-100/90 dark:bg-gray-900 p-1 rounded-xl self-start xl:self-auto">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'discounted', label: 'On Sale' },
                      { id: 'no_discount', label: 'No Discount' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPricingFilter(tab.id)}
                        className={`px-3 py-1 rounded-lg text-[11.5px] font-semibold whitespace-nowrap transition-all ${
                          pricingFilter === tab.id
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

            {loading ? (
              <div className="flex justify-center py-12">
                <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
              </div>
            ) : products.length === 0 ? (
              <div className="text-center py-14">
                <Tag className="w-12 h-12 text-slate-300 dark:text-gray-600 mx-auto mb-3" />
                <p className="text-sm font-semibold text-[#0C2538] dark:text-white">You haven't listed any products yet</p>
                <button onClick={openAddForm} className="mt-3 text-xs font-bold text-[#F26B3A] hover:underline">
                  Add your first product
                </button>
              </div>
            ) : filteredPricing.length === 0 ? (
              <div className="text-center py-14">
                <Tag className="w-12 h-12 text-slate-300 dark:text-gray-600 mx-auto mb-3" />
                <p className="text-sm font-semibold text-[#0C2538] dark:text-white">No products match your pricing filter</p>
                <button
                  type="button"
                  onClick={() => { setPricingSearch(''); setPricingFilter('all'); setPricingCategory('all'); }}
                  className="mt-2 text-xs font-bold text-[#1B6B6B] hover:underline"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div>
                <div className="hidden md:grid md:grid-cols-12 items-center gap-3 px-5 py-2.5 text-[10.5px] font-bold text-slate-400 dark:text-gray-500 uppercase tracking-wider bg-slate-50/70 dark:bg-gray-900/40 border-b border-slate-100 dark:border-gray-700">
                  <span className="col-span-5">Product</span>
                  <span className="col-span-1 text-right">MRP</span>
                  <span className="col-span-2 text-right">Sale Price</span>
                  <span className="col-span-2 text-center">Discount</span>
                  <span className="col-span-2 text-right">Action</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-gray-700">
                  {filteredPricing.map(p => {
                    const price = Number(p.price) || 0;
                    const salePrice = Number(p.discount_price ?? p.price) || 0;
                    const off = price > 0 && salePrice < price ? Math.round(((price - salePrice) / price) * 100) : 0;
                    const savings = Math.max(0, price - salePrice);
                    return (
                      <div key={p.id} className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 px-5 py-3 hover:bg-[#F4FAFC]/60 dark:hover:bg-gray-900/30 transition-colors">
                        {/* Product */}
                        <div className="md:col-span-5 flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-gray-700 border border-slate-200/70 dark:border-gray-600 overflow-hidden shrink-0 flex items-center justify-center">
                            {p.image ? (
                              <img src={p.image} alt={p.name} className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-4 h-4 text-slate-300" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[#0C2538] dark:text-white truncate">{p.name}</p>
                            <p className="text-[11px] text-slate-400 truncate">{p.category} · #{p.id}</p>
                          </div>
                        </div>

                        {/* MRP */}
                        <div className="md:col-span-1 md:text-right flex md:block items-center justify-between">
                          <span className="md:hidden text-[11px] text-slate-400">MRP</span>
                          <p className={`text-xs font-medium ${off > 0 ? 'text-slate-400 line-through' : 'text-slate-500'}`}>
                            ₹{price.toLocaleString('en-IN')}
                          </p>
                        </div>

                        {/* Sale Price */}
                        <div className="md:col-span-2 md:text-right flex md:block items-center justify-between">
                          <span className="md:hidden text-[11px] text-slate-400">Sale Price</span>
                          <p className="text-sm font-extrabold text-[#0C2538] dark:text-white">
                            ₹{salePrice.toLocaleString('en-IN')}
                          </p>
                        </div>

                        {/* Discount Badge & Savings */}
                        <div className="md:col-span-2 flex md:flex-col items-center justify-between md:justify-center gap-0.5">
                          {off > 0 ? (
                            <>
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800">
                                {off}% OFF
                              </span>
                              <span className="text-[10px] font-medium text-slate-400">Save ₹{savings.toLocaleString('en-IN')}</span>
                            </>
                          ) : (
                            <span className="inline-flex items-center text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-gray-700 text-slate-500 dark:text-gray-400">
                              No Discount
                            </span>
                          )}
                        </div>

                        {/* Actions: Quick Price Modal + Full Product Edit */}
                        <div className="md:col-span-2 flex items-center md:justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openQuickPriceModal(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EAF5F5] dark:bg-teal-950/50 hover:bg-[#1B6B6B] text-[#135562] dark:text-teal-300 hover:text-white text-[11px] font-bold transition-colors"
                          >
                            <Tag className="w-3 h-3" /> Quick Price
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(p)}
                            title="Open full product editor"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[#F26B3A] hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'ads' && (
        <SellerAds sellerId={user?.id} storeName={user?.seller_profile?.store_name || ''} />
      )}

      {activeTab === 'payouts' && (
        <div className="space-y-4">
          {/* Compact 4-Card Payout KPI Strip */}
          {earningsLoading ? (
            <div className="flex justify-center py-6">
              <div className="w-5 h-5 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
            </div>
          ) : earnings && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              {[
                {
                  label: 'AVAILABLE BALANCE',
                  value: `₹${Number(earnings.available_balance).toLocaleString('en-IN')}`,
                  subLeft: 'Ready to withdraw',
                  subLeftColor: 'text-emerald-600 dark:text-emerald-400',
                  subRight: 'Min ₹100',
                  icon: Wallet,
                },
                {
                  label: 'PENDING PAYOUTS',
                  value: `₹${Number(earnings.pending_payouts).toLocaleString('en-IN')}`,
                  subLeft: 'In processing',
                  subLeftColor: 'text-amber-600 dark:text-amber-400',
                  subRight: 'Under review',
                  icon: Clock,
                },
                {
                  label: 'COMPLETED PAYOUTS',
                  value: `₹${Number(earnings.completed_payouts).toLocaleString('en-IN')}`,
                  subLeft: 'Settled to bank',
                  subLeftColor: 'text-[#1B6B6B] dark:text-teal-400',
                  subRight: 'All time',
                  icon: CheckCircle2,
                },
                {
                  label: 'PLATFORM COMMISSION',
                  value: `${earnings.commission_rate}%`,
                  subLeft: `Net ₹${Number(earnings.net_earnings).toLocaleString('en-IN')}`,
                  subLeftColor: 'text-slate-600 dark:text-slate-300',
                  subRight: 'Standard rate',
                  icon: Tag,
                },
              ].map(s => (
                <div key={s.label} className="bg-white dark:bg-gray-800 rounded-xl border border-slate-200/80 dark:border-gray-700 px-3.5 py-2.5 shadow-xs hover:shadow-sm transition-shadow">
                  <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <s.icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[10px] font-bold tracking-wider uppercase">{s.label}</span>
                  </div>
                  <p className="text-xl font-extrabold text-[#0C2538] dark:text-white leading-tight mt-1">{s.value}</p>
                  <div className="flex items-center justify-between gap-2 mt-1.5 pt-1.5 border-t border-slate-100 dark:border-gray-700/70 text-[10px]">
                    <span className={`font-semibold truncate ${s.subLeftColor}`}>{s.subLeft}</span>
                    <span className="text-slate-400 font-medium shrink-0">{s.subRight}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Row 2: Request Payout (7 cols) + Earnings Breakdown (5 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-7 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs p-5 flex flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white">Request a Payout</h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">Transfer your available earnings directly to your verified bank account</p>
                  </div>
                  {earnings && Number(earnings.available_balance) >= 100 && (
                    <div className="flex items-center gap-1">
                      {[
                        { label: '25%', mult: 0.25 },
                        { label: '50%', mult: 0.5 },
                        { label: 'Max', mult: 1 },
                      ].map(q => {
                        const val = Math.floor(Number(earnings.available_balance) * q.mult);
                        if (val < 100) return null;
                        return (
                          <button
                            key={q.label}
                            type="button"
                            onClick={() => setWithdrawAmount(String(val))}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-gray-700 hover:bg-[#0B353B] hover:text-white text-[11px] font-bold text-[#0C2538] dark:text-gray-200 transition-colors"
                          >
                            {q.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">₹</span>
                    <input
                      type="number"
                      min="100"
                      value={withdrawAmount}
                      onChange={(e) => setWithdrawAmount(e.target.value)}
                      placeholder="Enter amount (min ₹100)"
                      className="w-full pl-8 pr-3.5 py-2.5 text-sm font-semibold rounded-xl border border-slate-200 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#F26B3A]/25 focus:border-[#F26B3A]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={withdrawing}
                    onClick={handleWithdraw}
                    className="px-5 py-2.5 text-xs font-bold text-white bg-[#F26B3A] hover:bg-[#E05A2B] rounded-xl disabled:opacity-50 transition-colors shrink-0 shadow-xs"
                  >
                    {withdrawing ? 'Requesting...' : 'Request Payout'}
                  </button>
                </div>
              </div>

              {earnings && (
                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-500">
                    Available: <strong className="text-[#0C2538] dark:text-white">₹{Number(earnings.available_balance).toLocaleString('en-IN')}</strong>
                  </span>
                  {Number(withdrawAmount) > 0 && (
                    <span className={`font-semibold ${Number(withdrawAmount) > Number(earnings.available_balance) ? 'text-rose-600' : 'text-[#1B6B6B]'}`}>
                      {Number(withdrawAmount) > Number(earnings.available_balance)
                        ? 'Exceeds available balance'
                        : `Remaining after payout: ₹${Math.max(0, Number(earnings.available_balance) - Number(withdrawAmount)).toLocaleString('en-IN')}`}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Earnings Breakdown */}
            <div className="lg:col-span-5 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs p-5">
              <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white mb-3">Earnings Summary</h3>
              {earnings ? (
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-gray-700">
                    <span className="text-slate-500">Gross Revenue</span>
                    <span className="font-bold text-[#0C2538] dark:text-white">₹{Number(earnings.total_revenue).toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-gray-700">
                    <span className="text-slate-500">Platform Commission ({earnings.commission_rate}%)</span>
                    <span className="font-bold text-rose-600">
                      -₹{Math.max(0, Number(earnings.total_revenue) - Number(earnings.net_earnings)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-gray-700">
                    <span className="text-slate-500">Net Earnings</span>
                    <span className="font-extrabold text-[#1B6B6B]">₹{Number(earnings.net_earnings).toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="font-semibold text-[#0C2538] dark:text-white">Available to Withdraw</span>
                    <span className="text-sm font-extrabold text-emerald-600">₹{Number(earnings.available_balance).toLocaleString('en-IN')}</span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400 py-6 text-center">Earnings data unavailable</p>
              )}
            </div>
          </div>

          {/* Payout History Card */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-gray-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white">Payout History</h3>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-gray-700 text-slate-600 dark:text-gray-300">
                  {filteredPayouts.length}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center bg-slate-100/90 dark:bg-gray-900 p-1 rounded-xl">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'pending', label: 'Pending' },
                    { id: 'completed', label: 'Completed' },
                    { id: 'rejected', label: 'Rejected' },
                  ].map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setPayoutStatusFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                        payoutStatusFilter === tab.id
                          ? 'bg-white dark:bg-gray-700 text-[#0C2538] dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-[#0C2538]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => exportPayoutsCsv(filteredPayouts)}
                  disabled={!filteredPayouts.length}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 text-[#0C2538] dark:text-gray-200 hover:bg-slate-200/80 dark:hover:bg-gray-600 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
              </div>
            </div>

            {payoutsLoading ? (
              <div className="flex justify-center py-12">
                <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
              </div>
            ) : !filteredPayouts.length ? (
              <div className="text-center py-12 px-4">
                <div className="w-12 h-12 rounded-2xl bg-[#EAF5F5] dark:bg-teal-950/50 flex items-center justify-center mx-auto mb-3">
                  <Wallet className="w-5 h-5 text-[#1B6B6B]" />
                </div>
                <p className="text-sm font-bold text-[#0C2538] dark:text-white">
                  {payoutStatusFilter === 'all' ? 'No payout requests yet' : `No ${payoutStatusFilter} payouts`}
                </p>
                <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                  {payoutStatusFilter === 'all'
                    ? 'Enter an amount above (min ₹100) to request your first bank settlement.'
                    : 'Try switching to All to see your complete payout history.'}
                </p>
              </div>
            ) : (
              <div>
                <div className="hidden sm:grid sm:grid-cols-12 items-center gap-3 px-5 py-2.5 text-[10.5px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50/70 dark:bg-gray-900/40 border-b border-slate-100 dark:border-gray-700">
                  <span className="col-span-3">Request ID</span>
                  <span className="col-span-4">Requested Date</span>
                  <span className="col-span-3 text-right">Amount</span>
                  <span className="col-span-2 text-right">Status</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-gray-700">
                  {filteredPayouts.map(p => {
                    const st = String(p.status || '').toLowerCase();
                    const pill = st === 'completed'
                      ? { cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200', dot: 'bg-emerald-500' }
                      : st === 'rejected'
                        ? { cls: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200', dot: 'bg-rose-500' }
                        : { cls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200', dot: 'bg-amber-500' };
                    return (
                      <div key={p.id} className="grid grid-cols-1 sm:grid-cols-12 items-center gap-2 sm:gap-3 px-5 py-3.5 hover:bg-[#F4FAFC]/60 dark:hover:bg-gray-900/30 transition-colors">
                        <div className="sm:col-span-3 font-bold text-xs text-[#0C2538] dark:text-white">
                          PAY-{String(p.id).padStart(4, '0')}
                        </div>
                        <div className="sm:col-span-4 text-xs text-slate-500 dark:text-slate-400">
                          {new Date(p.requested_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div className="sm:col-span-3 sm:text-right text-sm font-extrabold text-[#0C2538] dark:text-white">
                          ₹{Number(p.amount).toLocaleString('en-IN')}
                        </div>
                        <div className="sm:col-span-2 flex sm:justify-end">
                          <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold capitalize px-2.5 py-0.5 rounded-full ${pill.cls}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${pill.dot}`} /> {p.status}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'reviews' && (
        <div className="space-y-4">
          {/* Compact 4-Card Rating Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                label: 'AVERAGE RATING',
                value: reviewStats.avg === '—' ? '—' : `${reviewStats.avg} ★`,
                subLeft: 'Out of 5.0',
                subLeftColor: 'text-[#F26B3A] dark:text-orange-400',
                subRight: 'Store score',
                target: 'all',
                icon: Star,
              },
              {
                label: 'TOTAL REVIEWS',
                value: reviewStats.total.toLocaleString('en-IN'),
                subLeft: 'Verified buyers',
                subLeftColor: 'text-[#1B6B6B] dark:text-teal-400',
                subRight: 'All time',
                target: 'all',
                icon: ClipboardList,
              },
              {
                label: 'POSITIVE (4–5 ★)',
                value: reviewStats.positive,
                subLeft: `${reviewStats.positivePct}% positive rate`,
                subLeftColor: 'text-emerald-600 dark:text-emerald-400',
                subRight: 'Happy buyers',
                target: 'positive',
                icon: CheckCircle2,
              },
              {
                label: 'NEEDS ATTENTION',
                value: reviewStats.attention,
                subLeft: '1–3 star feedback',
                subLeftColor: 'text-amber-600 dark:text-amber-400',
                subRight: 'Follow up',
                target: 'attention',
                icon: AlertCircle,
              },
            ].map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={() => setReviewStarFilter(card.target)}
                className={`text-left bg-white dark:bg-gray-800 rounded-xl border px-3.5 py-2.5 shadow-xs hover:shadow-sm transition-all ${
                  reviewStarFilter === card.target && card.target !== 'all'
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

          {/* Row 2: Rating Distribution (4 cols) + Customer Reviews Feed (8 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Rating Breakdown Card */}
            <div className="lg:col-span-4 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white">Rating Breakdown</h3>
                {reviewStarFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setReviewStarFilter('all')}
                    className="text-[11px] font-bold text-[#F26B3A] hover:underline"
                  >
                    Clear filter
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3 p-3 rounded-xl bg-[#F4FAFC] dark:bg-teal-950/30 border border-[#CBEBE8]/70 dark:border-teal-800/60">
                <div className="text-3xl font-extrabold text-[#0C2538] dark:text-white leading-none">
                  {reviewStats.avg}
                </div>
                <div>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star
                        key={i}
                        className={`w-3.5 h-3.5 ${
                          reviewStats.total > 0 && i <= Math.round(Number(reviewStats.avg))
                            ? 'fill-[#F26B3A] text-[#F26B3A]'
                            : 'text-slate-300 dark:text-gray-600'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Based on {reviewStats.total} review{reviewStats.total === 1 ? '' : 's'}
                  </p>
                </div>
              </div>

              {/* Interactive Star Bars */}
              <div className="space-y-2">
                {[5, 4, 3, 2, 1].map((star) => {
                  const count = reviewStats.dist[star] || 0;
                  const pct = reviewStats.total > 0 ? Math.round((count / reviewStats.total) * 100) : 0;
                  const active = reviewStarFilter === String(star);
                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setReviewStarFilter(active ? 'all' : String(star))}
                      className={`w-full flex items-center gap-2.5 px-2 py-1 rounded-lg text-xs transition-colors ${
                        active ? 'bg-[#EAF5F5] dark:bg-teal-950/50' : 'hover:bg-slate-50 dark:hover:bg-gray-700/40'
                      }`}
                    >
                      <span className="inline-flex items-center gap-0.5 w-8 font-bold text-[#0C2538] dark:text-white shrink-0">
                        {star} <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      </span>
                      <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-gray-700 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#1B6B6B] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-12 text-right text-[11px] font-semibold text-slate-500 shrink-0">
                        {count} ({pct}%)
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Seller Tips Box */}
              <div className="pt-3 border-t border-slate-100 dark:border-gray-700 space-y-2">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">How to earn 5★ reviews</p>
                <ul className="space-y-1.5 text-[11.5px] text-slate-600 dark:text-slate-300">
                  <li className="flex items-start gap-2"><span className="w-1.5 h-1.5 rounded-full bg-[#1B6B6B] mt-1.5 shrink-0" /> Dispatch orders promptly &amp; pack securely</li>
                  <li className="flex items-start gap-2"><span className="w-1.5 h-1.5 rounded-full bg-[#F26B3A] mt-1.5 shrink-0" /> Keep product photos and specs accurate</li>
                  <li className="flex items-start gap-2"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-1.5 shrink-0" /> Keep stock updated to avoid cancellations</li>
                </ul>
              </div>
            </div>

            {/* Reviews List Card */}
            <div className="lg:col-span-8 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs overflow-hidden">
              {/* Toolbar */}
              <div className="px-4 py-3 border-b border-slate-100 dark:border-gray-700 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[180px] max-w-xs">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={reviewSearch}
                    onChange={(e) => setReviewSearch(e.target.value)}
                    placeholder="Search buyer, product, or comment..."
                    className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900 text-[#0C2538] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20 focus:border-[#1B6B6B]"
                  />
                  {reviewSearch && (
                    <button
                      type="button"
                      onClick={() => setReviewSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    value={reviewProductFilter}
                    onChange={(e) => setReviewProductFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-[#0C2538] dark:text-white max-w-[190px] truncate focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                  >
                    <option value="all">All Products</option>
                    <option value="store">Store Reviews Only</option>
                    {reviewProductOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>{opt.name}</option>
                    ))}
                  </select>
                  <select
                    value={reviewSort}
                    onChange={(e) => setReviewSort(e.target.value)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                  >
                    <option value="newest">Sort: Newest First</option>
                    <option value="highest">Sort: Highest Rated</option>
                    <option value="lowest">Sort: Lowest Rated</option>
                    <option value="product_asc">Sort: Product (A–Z)</option>
                    <option value="product_desc">Sort: Product (Z–A)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => exportReviewsCsv(filteredReviews)}
                    disabled={!filteredReviews.length}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 text-[#0C2538] dark:text-gray-200 hover:bg-slate-200/80 dark:hover:bg-gray-600 text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" /> Export CSV
                  </button>
                </div>
              </div>

              {reviewsLoading ? (
                <div className="flex justify-center py-14">
                  <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
                </div>
              ) : !filteredReviews.length ? (
                <div className="text-center py-14 px-6">
                  <div className="w-14 h-14 rounded-2xl bg-[#FFF3EE] dark:bg-orange-950/40 flex items-center justify-center mx-auto mb-3.5">
                    <Star className="w-6 h-6 text-[#F26B3A]" />
                  </div>
                  <p className="text-sm font-extrabold text-[#0C2538] dark:text-white">
                    {reviewStats.total === 0 ? 'No customer reviews yet' : 'No reviews match this filter'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto leading-relaxed">
                    {reviewStats.total === 0
                      ? 'Once buyers receive their delivered orders and rate your products or store, their verified reviews will appear here.'
                      : 'Try clearing your search or selecting a different product or star rating filter.'}
                  </p>
                  <div className="mt-4">
                    {reviewStats.total === 0 ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab('orders')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B353B] hover:bg-[#135562] text-white text-xs font-bold transition-colors"
                      >
                        <ClipboardList className="w-3.5 h-3.5" /> View Delivered Orders
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { setReviewSearch(''); setReviewStarFilter('all'); setReviewProductFilter('all'); }}
                        className="text-xs font-bold text-[#1B6B6B] hover:underline"
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-gray-700">
                  {filteredReviews.map(r => {
                    const initial = (r.buyer_username || 'B').charAt(0).toUpperCase();
                    const ratingNum = Number(r.rating || 0);
                    return (
                      <div key={r.id} className="px-5 py-4 hover:bg-[#F4FAFC]/50 dark:hover:bg-gray-900/30 transition-colors">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-[#0B353B] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                              {initial}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-sm font-bold text-[#0C2538] dark:text-white truncate">{r.buyer_username || 'Verified Buyer'}</p>
                                {r.review_type === 'store' ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EAF5F5] text-[#135562] ring-1 ring-[#CBEBE8]">
                                    <Store className="w-2.5 h-2.5" /> Store Review
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                                    <CheckCircle2 className="w-2.5 h-2.5" /> Product Review
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                {r.created_at ? new Date(r.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="flex items-center gap-0.5">
                              {Array.from({ length: 5 }).map((_, i) => (
                                <Star key={i} className={`w-3.5 h-3.5 ${i < ratingNum ? 'fill-amber-400 text-amber-400' : 'text-slate-200 dark:text-gray-600'}`} />
                              ))}
                            </div>
                            <span className="text-xs font-extrabold text-[#0C2538] dark:text-white ml-1">{ratingNum.toFixed(1)}</span>
                          </div>
                        </div>

                        {/* Product badge for product-level reviews */}
                        {r.product_name && (
                          <div className="mt-2.5 ml-12 inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-gray-900/60 border border-slate-200/70 dark:border-gray-700 max-w-full">
                            {r.product_image && (
                              <img src={r.product_image} alt={r.product_name} className="w-6 h-6 rounded-md object-cover shrink-0" />
                            )}
                            <span className="text-[11px] font-semibold text-[#0C2538] dark:text-gray-200 truncate">
                              {r.product_name}
                            </span>
                          </div>
                        )}

                        {r.comment ? (
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-2.5 leading-relaxed pl-12">
                            {r.comment}
                          </p>
                        ) : (
                          <p className="text-[11px] italic text-slate-400 mt-2 pl-12">No written comment provided.</p>
                        )}

                        {r.image && (
                          <div className="mt-2.5 pl-12">
                            <img src={r.image} alt="Buyer attachment" className="w-16 h-16 rounded-lg object-cover border border-slate-200 dark:border-gray-700" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'store' && <StoreBuilder />}

      {activeTab === 'analytics' && (
        <div className="space-y-4">
          {analyticsLoading ? (
            <div className="flex justify-center py-12">
              <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
            </div>
          ) : !analytics ? (
            <div className="text-center py-14 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700">
              <p className="text-sm font-semibold text-[#0C2538] dark:text-white">Couldn't load analytics right now</p>
              <button onClick={fetchAnalytics} className="mt-3 text-xs font-bold text-[#F26B3A] hover:underline">Retry</button>
            </div>
          ) : (() => {
            const totalRev = Number(analytics.summary?.total_revenue || 0);
            const totalUnits = Number(analytics.summary?.total_units_sold || 0);
            const totalOrd = Number(analytics.summary?.total_orders || 0);
            const totalStk = Number(analytics.summary?.total_stock || 0);
            const avgOrderVal = totalOrd > 0 ? Math.round(totalRev / totalOrd) : 0;
            const unitsPerOrder = totalOrd > 0 ? (totalUnits / totalOrd).toFixed(1) : '0';
            const sellingProductsCount = (analytics.products || []).filter(p => Number(p.units_sold || 0) > 0).length;

            const series = chartMonthly || analytics.monthly || [];
            const periodFulfilled = series.reduce((s, r) => s + Number(r.revenue || 0), 0);
            const periodCancelled = series.reduce((s, r) => s + Number(r.cancelled_revenue || 0), 0);
            const periodUnits = series.reduce((s, r) => s + Number(r.units || 0), 0);
            const periodTotal = periodFulfilled + periodCancelled;
            const fulfillRate = periodTotal > 0 ? Math.round((periodFulfilled / periodTotal) * 100) : 100;
            const peakPoint = series.reduce((best, r) => (Number(r.revenue || 0) > Number(best?.revenue || 0) ? r : best), null);
            const topProduct = [...(analytics.products || [])].sort((a, b) => Number(b.revenue || 0) - Number(a.revenue || 0))[0];

            return (
            <>
              {/* Row 1: Compact 4-Card Sales KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {[
                  {
                    label: 'TOTAL REVENUE',
                    value: `₹${totalRev.toLocaleString('en-IN')}`,
                    subLeft: `Avg. ₹${avgOrderVal.toLocaleString('en-IN')} / order`,
                    subLeftColor: 'text-emerald-600 dark:text-emerald-400',
                    subRight: 'All time',
                    icon: IndianRupee,
                  },
                  {
                    label: 'UNITS SOLD',
                    value: totalUnits.toLocaleString('en-IN'),
                    subLeft: `${unitsPerOrder} units / order`,
                    subLeftColor: 'text-[#1B6B6B] dark:text-teal-400',
                    subRight: 'Fulfilled',
                    icon: ShoppingCart,
                  },
                  {
                    label: 'TOTAL ORDERS',
                    value: totalOrd.toLocaleString('en-IN'),
                    subLeft: `${sellingProductsCount} products sold`,
                    subLeftColor: 'text-[#F26B3A] dark:text-orange-400',
                    subRight: 'Store orders',
                    icon: Package,
                  },
                  {
                    label: 'TOTAL STOCK',
                    value: totalStk.toLocaleString('en-IN'),
                    subLeft: `${(analytics.products || []).length} tracked SKUs`,
                    subLeftColor: 'text-slate-600 dark:text-slate-300',
                    subRight: 'Inventory',
                    icon: Boxes,
                  },
                ].map(s => (
                  <div key={s.label} className="bg-white dark:bg-gray-800 rounded-xl border border-slate-200/80 dark:border-gray-700 px-3.5 py-2.5 shadow-xs hover:shadow-sm transition-shadow">
                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                      <s.icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="text-[10px] font-bold tracking-wider uppercase">{s.label}</span>
                    </div>
                    <p className="text-xl font-extrabold text-[#0C2538] dark:text-white leading-tight mt-1">{s.value}</p>
                    <div className="flex items-center justify-between gap-2 mt-1.5 pt-1.5 border-t border-slate-100 dark:border-gray-700/70 text-[10px]">
                      <span className={`font-semibold truncate ${s.subLeftColor}`}>{s.subLeft}</span>
                      <span className="text-slate-400 font-medium shrink-0">{s.subRight}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Row 2: Sales Overview Chart (8 cols) + Period Highlights (4 cols) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                <div className="lg:col-span-8">
                  {renderRevenueChart('sellerRevenueFillAnalytics')}
                </div>

                <div className="lg:col-span-4 bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white">Period Insights</h3>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#EAF5F5] text-[#135562]">
                        {chartRange === 'custom' ? 'Custom' : chartRange.toUpperCase()}
                      </span>
                    </div>

                    {/* Fulfillment Rate Bar */}
                    <div className="p-3 rounded-xl bg-[#F4FAFC] dark:bg-teal-950/30 border border-[#CBEBE8]/70 dark:border-teal-800/60 mb-3.5">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-semibold text-slate-600 dark:text-slate-300">Fulfillment Rate</span>
                        <span className="font-extrabold text-[#135562] dark:text-teal-300">{fulfillRate}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200/80 dark:bg-gray-700 overflow-hidden">
                        <div className="h-full rounded-full bg-[#1B6B6B] transition-all" style={{ width: `${fulfillRate}%` }} />
                      </div>
                    </div>

                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-gray-700">
                        <span className="text-slate-500">Fulfilled Sales</span>
                        <span className="font-extrabold text-emerald-600">₹{periodFulfilled.toLocaleString('en-IN')}</span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-gray-700">
                        <span className="text-slate-500">Cancelled Sales</span>
                        <span className="font-bold text-rose-600">₹{periodCancelled.toLocaleString('en-IN')}</span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-gray-700">
                        <span className="text-slate-500">Units in Range</span>
                        <span className="font-bold text-[#0C2538] dark:text-white">{periodUnits} units</span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-gray-700">
                        <span className="text-slate-500">Best Period</span>
                        <span className="font-bold text-[#0C2538] dark:text-white">
                          {peakPoint && Number(peakPoint.revenue) > 0
                            ? `${peakPoint.month} (₹${Number(peakPoint.revenue).toLocaleString('en-IN')})`
                            : '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {topProduct && Number(topProduct.revenue) > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-100 dark:border-gray-700">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Top Performing Product</p>
                      <div className="flex items-center gap-2.5">
                        <img src={topProduct.image} alt={topProduct.name} className="w-8 h-8 rounded-lg object-cover bg-slate-100 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[#0C2538] dark:text-white truncate">{topProduct.name}</p>
                          <p className="text-[10.5px] font-semibold text-[#1B6B6B]">
                            ₹{Number(topProduct.revenue).toLocaleString('en-IN')} · {topProduct.units_sold} sold
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Row 3: Sales by Product Breakdown */}
              <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200/80 dark:border-gray-700 shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 dark:border-gray-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[15px] font-extrabold text-[#0C2538] dark:text-white">Sales by Product</h3>
                    <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-gray-700 text-slate-600 dark:text-gray-300">
                      {filteredSalesProducts.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[180px] flex-1 sm:flex-none">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        value={salesSearch}
                        onChange={(e) => setSalesSearch(e.target.value)}
                        placeholder="Search products..."
                        className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900 text-[#0C2538] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20 focus:border-[#1B6B6B]"
                      />
                      {salesSearch && (
                        <button
                          type="button"
                          onClick={() => setSalesSearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <select
                      value={salesSortBy}
                      onChange={(e) => setSalesSortBy(e.target.value)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-[#0C2538] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/20"
                    >
                      <option value="revenue">Sort: Revenue (high to low)</option>
                      <option value="units_sold">Sort: Units sold (high to low)</option>
                      <option value="stock">Sort: Stock (low to high)</option>
                      <option value="name">Sort: Name (A–Z)</option>
                    </select>
                  </div>
                </div>

                {analytics.products.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-12">No sales data yet</p>
                ) : filteredSalesProducts.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-12">No products match your search</p>
                ) : (
                  <div>
                    <div className="hidden md:grid md:grid-cols-12 items-center gap-3 px-5 py-2.5 text-[10.5px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50/70 dark:bg-gray-900/40 border-b border-slate-100 dark:border-gray-700">
                      <span className="col-span-5">Product</span>
                      <span className="col-span-3">Revenue Share</span>
                      <span className="col-span-1 text-right">Units</span>
                      <span className="col-span-1 text-right">Stock</span>
                      <span className="col-span-2 text-right">Revenue</span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-gray-700">
                      {(showAllSalesProducts ? filteredSalesProducts : filteredSalesProducts.slice(0, 10)).map((p, idx) => {
                        const sharePct = totalRev > 0 ? Math.round((Number(p.revenue || 0) / totalRev) * 100) : 0;
                        const stk = Number(p.stock || 0);
                        return (
                          <div key={p.id} className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 px-5 py-3 hover:bg-[#F4FAFC]/60 dark:hover:bg-gray-900/30 transition-colors">
                            <div className="md:col-span-5 flex items-center gap-3 min-w-0">
                              <span className={`w-6 h-6 rounded-lg text-[10.5px] font-extrabold flex items-center justify-center shrink-0 ${
                                idx === 0 ? 'bg-[#FFF3EE] text-[#F26B3A]' :
                                idx === 1 ? 'bg-[#EAF5F5] text-[#135562]' :
                                'bg-slate-100 dark:bg-gray-700 text-slate-500'
                              }`}>
                                #{idx + 1}
                              </span>
                              <img src={p.image} alt={p.name} className="w-10 h-10 rounded-xl object-cover bg-slate-100 dark:bg-gray-700 border border-slate-200/70 shrink-0" />
                              <p className="text-[13px] font-semibold text-[#0C2538] dark:text-white truncate">{p.name}</p>
                            </div>

                            <div className="md:col-span-3 flex items-center gap-2">
                              <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-gray-700 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#1B6B6B]"
                                  style={{ width: `${sharePct > 0 ? Math.max(4, sharePct) : 0}%` }}
                                />
                              </div>
                              <span className="text-[11px] font-bold text-slate-500 w-9 text-right shrink-0">{sharePct}%</span>
                            </div>

                            <div className="md:col-span-1 md:text-right flex md:block items-center justify-between">
                              <span className="md:hidden text-[11px] text-slate-400">Units Sold</span>
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 dark:bg-gray-700 text-[11px] font-bold text-[#0C2538] dark:text-white">
                                {p.units_sold}
                              </span>
                            </div>

                            <div className="md:col-span-1 md:text-right flex md:block items-center justify-between">
                              <span className="md:hidden text-[11px] text-slate-400">Stock</span>
                              <span className={`text-xs font-bold ${stk <= 0 ? 'text-rose-600' : stk < 10 ? 'text-amber-600' : 'text-slate-600 dark:text-gray-300'}`}>
                                {stk}
                              </span>
                            </div>

                            <div className="md:col-span-2 md:text-right flex md:block items-center justify-between">
                              <span className="md:hidden text-[11px] text-slate-400">Revenue</span>
                              <span className="text-sm font-extrabold text-[#0C2538] dark:text-white">
                                ₹{Number(p.revenue || 0).toLocaleString('en-IN')}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {filteredSalesProducts.length > 10 && (
                      <div className="px-5 py-3 border-t border-slate-100 dark:border-gray-700 bg-slate-50/50 dark:bg-gray-900/30 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-500">
                          Showing <strong className="text-[#0C2538] dark:text-white">{showAllSalesProducts ? filteredSalesProducts.length : 10}</strong> of <strong className="text-[#0C2538] dark:text-white">{filteredSalesProducts.length}</strong> products
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAllSalesProducts(v => !v)}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#1B6B6B] hover:text-[#F26B3A] transition-colors"
                        >
                          {showAllSalesProducts ? 'Show Top 10' : `View All (${filteredSalesProducts.length})`}
                          <ChevronRight className={`w-3.5 h-3.5 transition-transform ${showAllSalesProducts ? 'rotate-90' : ''}`} />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
            );
          })()}
        </div>
      )}

      {/* Products list — redesigned to match reference */}
      {activeTab === 'products' && (
      <div className="space-y-4">
        {/* Row 1: 4 Crisp Reference-Style White KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[
            {
              label: 'TOTAL PRODUCTS',
              value: counts.all.toLocaleString('en-IN'),
              subLeft: `${counts.approved} live`,
              subLeftColor: 'text-emerald-600 dark:text-emerald-400',
              subRight: 'Active catalog',
              icon: Package,
            },
            {
              label: 'TOTAL REVENUE',
              value: earnings ? `₹${Number(earnings.total_revenue).toLocaleString('en-IN')}` : '—',
              subLeft: earnings ? `Net ₹${Number(earnings.net_earnings).toLocaleString('en-IN')}` : 'Gross sales',
              subLeftColor: 'text-emerald-600 dark:text-emerald-400',
              subRight: 'All time',
              icon: IndianRupee,
            },
            {
              label: 'TOTAL ORDERS',
              value: productTabStats.totalOrders.toLocaleString('en-IN'),
              subLeft: `${orders?.counts?.delivered || 0} completed`,
              subLeftColor: 'text-[#1B6B6B] dark:text-teal-400',
              subRight: 'Store orders',
              icon: ShoppingCart,
            },
            {
              label: 'CUSTOMERS',
              value: productTabStats.customers.toLocaleString('en-IN'),
              subLeft: `${overviewMetrics.inStock} in stock`,
              subLeftColor: 'text-slate-500 dark:text-slate-400',
              subRight: 'Unique buyers',
              icon: User,
            },
          ].map(s => (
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
          {!loading && products.length > 0 && (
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
                      placeholder="Search by product name or ID..."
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
                    {(productCategoryFilter !== 'all' || productStatusFilter !== 'all') && (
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
                  {(productCategoryFilter !== 'all' || productStatusFilter !== 'all' || productSearch) && (
                    <button
                      type="button"
                      onClick={() => {
                        setProductCategoryFilter('all');
                        setProductStatusFilter('all');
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

          {loading ? (
            <div className="flex justify-center py-12">
              <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
            </div>
          ) : products.length === 0 ? (
            <div className="text-center py-14">
              <Package className="w-12 h-12 text-slate-300 dark:text-gray-600 mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#0C2538] dark:text-white">You haven't listed any products yet</p>
              <button onClick={openAddForm} className="mt-3 text-xs font-bold text-[#F26B3A] hover:underline">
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
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {filteredProducts.map(p => {
                const outOfStock = p.status === 'approved' && Number(p.stock) <= 0;
                const meta = productStatusMeta(p);
                const checked = selectedProductIds.includes(p.id);
                return (
                  <div
                    key={p.id}
                    onClick={() => openEditForm(p)}
                    className={`rounded-2xl border transition-all cursor-pointer overflow-hidden flex flex-col justify-between group ${
                      checked
                        ? 'border-[#1B6B6B] bg-[#F4FAFC]/60 dark:bg-teal-950/20'
                        : 'border-slate-200/80 dark:border-gray-700 bg-white dark:bg-gray-800 hover:shadow-md'
                    }`}
                  >
                    <div>
                      <div className="relative h-36 bg-slate-100 dark:bg-gray-700 overflow-hidden">
                        <img src={p.image} alt={p.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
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
                      </div>
                    </div>
                    <div className="px-3 py-2 border-t border-slate-100 dark:border-gray-700 flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                      {p.status === 'approved' && (
                        <button
                          onClick={() => handleToggleActive(p)}
                          disabled={togglingActiveId === p.id}
                          title={p.is_active === false ? 'Activate' : 'Deactivate'}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#1B6B6B] hover:bg-slate-100 dark:hover:bg-gray-700 transition-colors"
                        >
                          {p.is_active === false ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      <button onClick={() => openEditForm(p)} title="Edit" className="p-1.5 rounded-lg text-slate-400 hover:text-[#F26B3A] hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => handleDelete(p)} disabled={deletingId === p.id} title="Delete" className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* List / Table View (matching reference) */
            <div>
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
                <span className="shrink-0 w-[96px] text-right">Actions</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-gray-700">
              {filteredProducts.map(p => {
                const outOfStock = p.status === 'approved' && Number(p.stock) <= 0;
                const meta = productStatusMeta(p);
                const checked = selectedProductIds.includes(p.id);
                return (
                  <div
                    key={p.id}
                    onClick={() => openEditForm(p)}
                    className={`flex items-center gap-3 px-5 py-3 transition-colors cursor-pointer ${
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
                        <img src={p.image} alt={p.name} className="w-full h-full object-cover" />
                      ) : (
                        <Package className="w-4 h-4 text-slate-300" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-[#0C2538] dark:text-white truncate">{p.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">{p.category}</p>
                      {p.status === 'rejected' && p.rejection_reason && (
                        <p className="text-[11px] text-rose-500 mt-0.5">Reason: {p.rejection_reason}</p>
                      )}
                    </div>
                    <div className="hidden sm:block shrink-0 w-28 text-xs text-slate-500 dark:text-gray-400">
                      <div className="font-semibold text-[#0C2538] dark:text-gray-200">#{p.id}</div>
                      <div className="text-[10.5px] text-slate-400">{p.created_at ? new Date(p.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</div>
                    </div>
                    <div className="shrink-0 w-24 text-right">
                      <p className="text-[13px] font-bold text-[#0C2538] dark:text-white">₹{Number(p.discount_price || p.price).toLocaleString('en-IN')}</p>
                      {p.discount_price && Number(p.discount_price) !== Number(p.price) && (
                        <p className="text-[10px] text-slate-400">MRP ₹{Number(p.price).toLocaleString('en-IN')}</p>
                      )}
                    </div>
                    <p className={`hidden sm:block shrink-0 w-16 text-right text-[13px] font-semibold ${outOfStock ? 'text-rose-500' : 'text-slate-700 dark:text-gray-300'}`}>{p.stock}</p>
                    <div className="shrink-0 w-28 flex justify-center">
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold capitalize px-2.5 py-0.5 rounded-full ${meta.bg} ${meta.text}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} /> {meta.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-end gap-0.5 shrink-0 w-[96px]" onClick={(e) => e.stopPropagation()}>
                      {p.status === 'approved' && (
                        <button
                          onClick={() => handleToggleActive(p)}
                          disabled={togglingActiveId === p.id}
                          title={p.is_active === false ? 'Activate (show to buyers)' : 'Deactivate (hide from buyers, keep history)'}
                          className={`p-1.5 rounded-lg transition-colors disabled:opacity-50 ${p.is_active === false ? 'text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20' : 'text-slate-400 hover:text-[#1B6B6B] hover:bg-slate-100 dark:hover:bg-gray-700/40'}`}
                        >
                          {p.is_active === false ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      <button
                        onClick={() => openEditForm(p)}
                        title="Edit"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#F26B3A] hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(p)}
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
        </div>

        {/* Floating Bottom Bulk-Action Pill Bar (matching reference) */}
        {selectedProductIds.length > 0 && (
          <div className="sticky bottom-4 z-30 flex items-center gap-1.5 bg-white dark:bg-gray-800 text-[#0C2538] dark:text-white px-4 py-2 rounded-2xl shadow-xl border border-slate-200 dark:border-gray-700 w-fit mx-auto">
            <span className="text-xs font-bold pr-2 border-r border-slate-200 dark:border-gray-700">
              {selectedProductIds.length} Selected
            </span>
            <button
              type="button"
              onClick={() => exportProductsCsv(products.filter(p => selectedProductIds.includes(p.id)))}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 hover:bg-slate-200/80 dark:hover:bg-gray-600 transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> Export
            </button>
            {selectedProductIds.length === 1 && (
              <button
                type="button"
                onClick={() => {
                  const target = products.find(p => p.id === selectedProductIds[0]);
                  if (target) openEditForm(target);
                }}
                className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 hover:bg-slate-200/80 dark:hover:bg-gray-600 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit Info
              </button>
            )}
            <button
              type="button"
              onClick={handleBulkDelete}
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
      )}

        </div>
      </div>
      </>
      )}

      {/* Bulk upload modal */}
      {showBulk && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={closeBulk}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-700">
              <h2 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2"><Upload className="w-4 h-4 text-orange-500" /> Bulk upload products</h2>
              <button onClick={closeBulk} className="text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="rounded-xl bg-orange-50 dark:bg-orange-900/20 border border-orange-100 dark:border-orange-800 p-4 space-y-3">
                <p className="font-semibold text-gray-700 dark:text-gray-200 leading-relaxed">
                  1. Download the template, 2. fill in one row per product with the same details as the Add Product form (name, category, price, sale price, stock, photo links, description, delivery, highlights, specifications and more), 3. upload it here. You will see a preview before anything is saved.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => downloadTemplate('xlsx')} className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-2 rounded-lg transition-colors">
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Excel template (.xlsx)
                  </button>
                  <button onClick={() => downloadTemplate('csv')} className="flex items-center gap-1.5 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 font-semibold px-3 py-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors">
                    <Download className="w-3.5 h-3.5" /> CSV template
                  </button>
                </div>
              </div>

              <label className="block cursor-pointer text-center bg-gray-50 dark:bg-gray-900 border border-dashed border-gray-300 dark:border-gray-600 hover:border-orange-400 rounded-xl py-5 px-3 font-semibold text-gray-500 dark:text-gray-300 transition-colors">
                {bulkFile ? `${bulkFile.name} (${(bulkFile.size / 1024).toFixed(0)} KB)` : 'Choose your Excel (.xlsx) or CSV file'}
                <input type="file" accept=".xlsx,.csv,text/csv" className="hidden" onChange={(e) => { setBulkFile(e.target.files[0] || null); setBulkPreview(null); e.target.value = ''; }} />
              </label>

              <div className="flex items-center gap-3">
                <label className="font-semibold text-gray-500 dark:text-gray-400 flex-1">
                  Stock to use when the file says 0 or blank
                </label>
                <input
                  type="number" min="0" value={bulkStock}
                  onChange={(e) => { setBulkStock(e.target.value); setBulkPreview(null); }}
                  className="w-24 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl py-2 px-3 font-semibold focus:outline-none dark:text-white"
                />
              </div>

              {bulkPreview && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    {[
                      { key: 'new', n: bulkPreview.new_count ?? bulkPreview.created_count ?? 0, label: bulkPreview.dry_run === false ? 'imported' : 'will be added', box: 'bg-emerald-50 dark:bg-emerald-900/20', num: 'text-emerald-600', lab: 'text-emerald-700 dark:text-emerald-300', ring: 'ring-emerald-400' },
                      { key: 'duplicate', n: bulkPreview.duplicate_count || 0, label: 'already exist', box: 'bg-amber-50 dark:bg-amber-900/20', num: 'text-amber-600', lab: 'text-amber-700 dark:text-amber-300', ring: 'ring-amber-400' },
                      { key: 'skipped', n: bulkPreview.skipped_count || 0, label: 'skipped (see why)', box: 'bg-gray-100 dark:bg-gray-900', num: 'text-gray-600 dark:text-gray-200', lab: 'text-gray-500', ring: 'ring-gray-400' },
                    ].map(t => (
                      <button
                        key={t.key} type="button" disabled={t.n === 0}
                        onClick={() => setBulkFilter(bulkFilter === t.key ? 'all' : t.key)}
                        className={`rounded-xl py-2 transition-all ${t.box} ${t.n === 0 ? 'opacity-60 cursor-default' : 'hover:shadow-md cursor-pointer'} ${bulkFilter === t.key ? `ring-2 ${t.ring}` : ''}`}
                      >
                        <div className={`text-lg font-bold ${t.num}`}>{t.n}</div>
                        <div className={`text-[10px] font-semibold ${t.lab}`}>{t.label}</div>
                      </button>
                    ))}
                  </div>
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-gray-100 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
                    {(bulkPreview.items || []).filter(it => bulkFilter === 'all' || (bulkFilter === 'new' ? (it.status === 'new' || it.status === 'created') : it.status === bulkFilter)).map((it, i) => (
                      <div key={i} className="flex items-center gap-2 px-3 py-2">
                        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${it.status === 'new' || it.status === 'created' ? 'bg-emerald-500' : it.status === 'duplicate' ? 'bg-amber-500' : 'bg-gray-400'}`} />
                        <div className="w-11 h-11 rounded-lg bg-gray-100 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 overflow-hidden flex items-center justify-center flex-shrink-0">
                          {it.image ? (
                            <img src={it.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-contain" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-gray-700 dark:text-gray-200 truncate">{it.name || it.handle}</div>
                          <div className="text-[10px] text-gray-400 font-medium whitespace-normal">
                            {it.status === 'new' || it.status === 'created'
                              ? `${it.category} · ₹${it.price} · stock ${it.stock} · ${it.images} photo${it.images === 1 ? '' : 's'}${it.variants > 1 ? ` · ${it.variants} options in file (first one imported)` : ''}`
                              : it.status === 'duplicate' && it.existing_id
                                ? `Already in your products as "${it.existing_name}" (ID ${it.existing_id}) · left unchanged`
                                : it.reason}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  {bulkPreview.new_count > 0 && bulkPreview.dry_run && (
                    <p className="text-[11px] font-medium text-amber-600">New products are reviewed by our team before they go live.</p>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button onClick={closeBulk} className="px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 font-semibold text-gray-600 dark:text-gray-300">Cancel</button>
                {bulkPreview && bulkPreview.dry_run && bulkPreview.new_count > 0 ? (
                  <button disabled={bulkBusy} onClick={() => sendBulk(false)} className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold disabled:opacity-50">
                    {bulkBusy ? 'Importing...' : `Import ${bulkPreview.new_count} product${bulkPreview.new_count === 1 ? '' : 's'}`}
                  </button>
                ) : (
                  <button disabled={bulkBusy || !bulkFile} onClick={() => sendBulk(true)} className="px-4 py-2.5 rounded-xl bg-gray-900 hover:bg-black text-white font-semibold disabled:opacity-50">
                    {bulkBusy ? 'Checking...' : 'Preview'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Product — rendered as a full page, not a popup modal */}
      {showAddForm && (
        <div className="-m-4 sm:-m-6 min-h-screen bg-gray-50 dark:bg-gray-900">
          <div className="max-w-6xl w-full mx-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-800">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">{editingProduct ? 'Edit Product' : 'Add New Product'}</h2>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => navigate('/dashboard/products')}
                  className="px-4 py-2 text-sm font-medium text-gray-600 bg-gray-100 dark:bg-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 transition-colors">
                  Cancel
                </button>
                <button type="submit" form="seller-product-form" disabled={submitting}
                  className="px-4 py-2 text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg disabled:opacity-50 transition-colors">
                  {submitting ? 'Saving...' : editingProduct ? 'Save Changes' : 'Publish Product'}
                </button>
              </div>
            </div>

            <form id="seller-product-form" onSubmit={handleSubmit} className="p-6 space-y-5">
              {formError && (
                <div className="bg-red-50 dark:bg-red-900/20 text-red-600 text-xs font-medium px-3 py-2 rounded-lg">{formError}</div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
                {/* Column 1: Product Details */}
                <div className="border border-gray-200 dark:border-gray-700 rounded-xl p-4 space-y-3">
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">Product Details</h3>
                  <div>
                    <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Product Name</label>
                    <input type="text" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
                      className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Description</label>
                    <textarea rows={5} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })}
                      className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Product Type (Category)</label>
                    <select
                      value={isOtherCategory ? '__other__' : form.category}
                      onChange={e => {
                        if (e.target.value === '__other__') { setIsOtherCategory(true); setForm({ ...form, category: '' }); }
                        else { setIsOtherCategory(false); setForm({ ...form, category: e.target.value }); }
                      }}
                      className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400">
                      <option value="">Select...</option>
                      {categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                      <option value="__other__">Others (type your own)</option>
                    </select>
                    {isOtherCategory && (
                      <input type="text" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}
                        placeholder="Type a new category name"
                        autoFocus
                        className="w-full mt-2 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                    )}
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Vendor / Brand (optional)</label>
                    <input type="text" value={form.brand} onChange={e => setForm({ ...form, brand: e.target.value })}
                      className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                  </div>
                </div>

                {/* Column 2: Media */}
                <div className="border border-gray-200 dark:border-gray-700 rounded-xl p-4 space-y-3">
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-1.5"><ImagePlus className="w-3.5 h-3.5" /> Media</h3>
                  <div className="aspect-square w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 flex items-center justify-center overflow-hidden">
                    {form.image ? (
                      <img src={form.image} alt="Main preview" className="w-full h-full object-contain" />
                    ) : (
                      <span className="text-xs text-gray-400">No image yet</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <div className="w-14 h-14 rounded-lg overflow-hidden border-2 border-orange-400 shrink-0">
                      {form.image && <img src={form.image} alt="Main" className="w-full h-full object-cover" />}
                    </div>
                    {uploadedImages.map((img, i) => (
                      <div key={i} className="relative group shrink-0">
                        <img src={img} alt={`Upload ${i + 1}`} className="w-14 h-14 rounded-lg object-cover border border-gray-200 dark:border-gray-700" />
                        <button type="button" onClick={() => setUploadedImages(prev => prev.filter((_, idx) => idx !== i))}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    ))}
                    <label className="w-14 h-14 rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600 flex items-center justify-center cursor-pointer hover:border-orange-400 transition-colors shrink-0">
                      <Upload className="w-4 h-4 text-gray-400" />
                      <input type="file" accept="image/*" multiple className="hidden"
                        onChange={e => { handleExtraImageFiles(e.target.files); e.target.value = ''; }} />
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <input type="text" value={form.image} onChange={e => setForm({ ...form, image: e.target.value })}
                      placeholder="Main image URL..."
                      className="flex-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                    <label className="cursor-pointer bg-gray-900 hover:bg-gray-800 text-white font-semibold text-xs px-4 rounded-lg flex items-center justify-center transition-colors shrink-0">
                      <Upload className="w-3.5 h-3.5 mr-1.5" /> Browse
                      <input type="file" accept="image/*" className="hidden"
                        onChange={e => { handleMainImageFile(e.target.files[0]); e.target.value = ''; }} />
                    </label>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Additional Image URLs (optional)</label>
                    <input type="text" value={form.images} onChange={e => setForm({ ...form, images: e.target.value })}
                      placeholder="Paste URLs, comma-separated"
                      className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                  </div>
                </div>

                {/* Column 3: Pricing & Inventory + Variants */}
                <div className="space-y-5">
                  <div className="border border-gray-200 dark:border-gray-700 rounded-xl p-4 space-y-3">
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">Pricing &amp; Inventory</h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide flex items-center gap-0.5"><IndianRupee className="w-3 h-3" /> Price</label>
                        <input type="number" min="0" step="0.01" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })}
                          className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Sale Price</label>
                        <input type="number" min="0" step="0.01" value={form.discount_price} onChange={e => setForm({ ...form, discount_price: e.target.value })}
                          placeholder="Optional"
                          className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Stock</label>
                        <input type="number" min="0" value={form.stock} onChange={e => setForm({ ...form, stock: e.target.value })}
                          className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Shipping Charge (₹)</label>
                        <input type="number" min="0" value={form.shipping_charge} onChange={e => setForm({ ...form, shipping_charge: e.target.value })}
                          placeholder="0 = free"
                          className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                      </div>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide flex items-center gap-0.5"><Truck className="w-3 h-3" /> Delivery Estimate</label>
                      <input type="text" value={form.delivery} onChange={e => setForm({ ...form, delivery: e.target.value })}
                        placeholder="Free delivery by Tomorrow"
                        className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                    </div>
                  </div>

                  <div className="border border-gray-200 dark:border-gray-700 rounded-xl p-4 space-y-3">
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-1.5"><Layers className="w-3.5 h-3.5" /> Variants</h3>
                    {editingProduct ? (
                      <VariantManagerModal
                        embedded
                        product={editingProduct}
                        onChanged={fetchProducts}
                      />
                    ) : (
                      <>
                        <p className="text-[11px] text-gray-400">Optional. Pick colors and/or a second option (e.g. Size) — each combination becomes a real, independently priced/stocked variant once you publish.</p>
                        <div>
                          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">Colors</label>
                          <div className="mt-1">
                            <ColorSwatchPicker colors={variantColors} onChange={setVariantColors} multiple />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="text" value={variantOption1.name} onChange={e => setVariantOption1({ ...variantOption1, name: e.target.value })}
                            placeholder="Other option name (e.g. Size)"
                            className="border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                          <input type="text" value={variantOption1.values} onChange={e => setVariantOption1({ ...variantOption1, values: e.target.value })}
                            placeholder="Values (e.g. S, M, L)"
                            className="border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                        </div>
                        {variantRows.length > 0 && (
                          <div className="border border-gray-100 dark:border-gray-700 rounded-lg overflow-hidden">
                            <div className="grid grid-cols-[1fr_64px_64px_64px_auto] gap-2 px-2 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wide bg-gray-50 dark:bg-gray-900/40">
                              <span>Variant</span><span>MRP</span><span>Price</span><span>Stock</span><span>Images</span>
                            </div>
                            <div className="divide-y divide-gray-100 dark:divide-gray-700 max-h-64 overflow-y-auto">
                              {variantRows.map(row => (
                                <div key={row.key} className="grid grid-cols-[1fr_64px_64px_64px_auto] gap-2 px-2 py-1.5 items-center">
                                  <span className="text-xs text-gray-600 dark:text-gray-300 truncate flex items-center gap-1.5">
                                    {row.hex && <span className="w-2.5 h-2.5 rounded-full border border-gray-300 dark:border-gray-600 shrink-0" style={{ backgroundColor: row.hex }} />}
                                    {Object.values(row.attributes).join(' / ')}
                                  </span>
                                  <input type="number" min="0" step="0.01" value={row.regularPrice} placeholder="Optional"
                                    onChange={e => updateVariantRow(row.key, 'regularPrice', e.target.value)}
                                    className="w-full border border-gray-200 dark:border-gray-700 rounded px-1.5 py-1 text-xs bg-white dark:bg-gray-900" />
                                  <input type="number" min="0" step="0.01" value={row.price}
                                    onChange={e => updateVariantRow(row.key, 'price', e.target.value)}
                                    className="w-full border border-gray-200 dark:border-gray-700 rounded px-1.5 py-1 text-xs bg-white dark:bg-gray-900" />
                                  <input type="number" min="0" value={row.stock}
                                    onChange={e => updateVariantRow(row.key, 'stock', e.target.value)}
                                    className="w-full border border-gray-200 dark:border-gray-700 rounded px-1.5 py-1 text-xs bg-white dark:bg-gray-900" />
                                  <div className="flex items-center gap-1">
                                    {(row.images || []).map((img, i) => (
                                      <div key={i} className="relative group w-7 h-7 shrink-0">
                                        <img src={img.image} alt="" className="w-full h-full object-cover rounded border border-gray-200 dark:border-gray-700" />
                                        <button type="button"
                                          onClick={() => updateVariantRow(row.key, 'images', row.images.filter((_, idx) => idx !== i))}
                                          className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 text-[8px]">
                                          ×
                                        </button>
                                      </div>
                                    ))}
                                    <label className="w-7 h-7 rounded border border-dashed border-gray-300 dark:border-gray-600 flex items-center justify-center cursor-pointer hover:border-orange-400 shrink-0 text-gray-400">
                                      <Upload className="w-3 h-3" />
                                      <input type="file" accept="image/*" multiple className="hidden"
                                        onChange={async e => {
                                          const files = Array.from(e.target.files || []);
                                          e.target.value = '';
                                          for (const file of files) {
                                            if (file.size > MAX_IMAGE_SIZE) { toast.error(`${file.name} is over 5MB, skipped`); continue; }
                                            const dataUrl = await fileToDataUrl(file);
                                            appendVariantRowImage(row.key, { image: dataUrl, order: (row.images || []).length });
                                          }
                                        }} />
                                    </label>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Seller Info & Policy (optional)</label>
                <input type="text" value={form.seller_info} onChange={e => setForm({ ...form, seller_info: e.target.value })}
                  placeholder="e.g. 7-day replacement on manufacturing defects"
                  className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Highlights (one per line)</label>
                  <textarea rows={3} value={form.highlights} onChange={e => setForm({ ...form, highlights: e.target.value })}
                    placeholder={'Lightweight design\n1 year warranty'}
                    className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Offers (optional, one per line)</label>
                  <textarea rows={3} value={form.offers} onChange={e => setForm({ ...form, offers: e.target.value })}
                    placeholder="Only list offers you can actually honor"
                    className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Specifications (optional, one per line)</label>
                <textarea rows={3} value={form.specifications} onChange={e => setForm({ ...form, specifications: e.target.value })}
                  placeholder={'Material: Stainless Steel\nColor: Black'}
                  className="w-full mt-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400 font-mono text-xs" />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Questions & Answers (optional)</label>
                <div className="space-y-2 mt-1">
                  {qaRows.map((row, i) => (
                    <div key={i} className="flex gap-2">
                      <div className="flex-1 space-y-1">
                        <input type="text" value={row.q} onChange={e => updateQaRow(i, 'q', e.target.value)}
                          placeholder="Question"
                          className="w-full border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                        <input type="text" value={row.a} onChange={e => updateQaRow(i, 'a', e.target.value)}
                          placeholder="Answer"
                          className="w-full border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400" />
                      </div>
                      <button type="button" onClick={() => removeQaRow(i)}
                        className="self-start p-2 text-gray-400 hover:text-red-600 transition-colors">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  <button type="button" onClick={addQaRow}
                    className="flex items-center gap-1 text-xs font-semibold text-orange-600 hover:underline">
                    <Plus className="w-3.5 h-3.5" /> Add question
                  </button>
                </div>
              </div>
            </form>

            <div className="flex items-center justify-between px-6 py-3 border-t border-gray-100 dark:border-gray-700 text-[11px] text-gray-400 font-medium">
              <span>
                {editingProduct
                  ? `Product ID: P${String(editingProduct.id).padStart(5, '0')} · Last Edited: ${new Date(editingProduct.updated_at || editingProduct.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                  : 'Not yet published'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Quick Price & Discount Modal */}
      {quickPriceProduct && (() => {
        const mrpNum = Number(quickMrp) || 0;
        const saleNum = Number(quickSale) || 0;
        const liveOff = mrpNum > 0 && saleNum > 0 && saleNum < mrpNum ? Math.round(((mrpNum - saleNum) / mrpNum) * 100) : 0;
        const liveSave = mrpNum > saleNum && saleNum > 0 ? mrpNum - saleNum : 0;
        return (
          <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4" onClick={() => setQuickPriceProduct(null)}>
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-slate-200 dark:border-gray-700 shadow-2xl max-w-md w-full overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="bg-[#0B353B] text-white px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Tag className="w-4 h-4 text-[#F26B3A]" />
                  <h2 className="text-sm font-extrabold tracking-tight">Quick Price &amp; Discount</h2>
                </div>
                <button onClick={() => setQuickPriceProduct(null)} className="p-1 rounded-lg text-teal-200 hover:bg-white/10 hover:text-white transition-colors">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSaveQuickPrice} className="p-5 space-y-4">
                <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-gray-900/50 border border-slate-100 dark:border-gray-700">
                  <img src={quickPriceProduct.image} alt={quickPriceProduct.name} className="w-11 h-11 rounded-xl object-cover bg-white border border-slate-200/70 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0C2538] dark:text-white truncate">{quickPriceProduct.name}</p>
                    <p className="text-[10.5px] text-slate-400 truncate mt-0.5">{quickPriceProduct.category} · #{quickPriceProduct.id}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-[#0C2538] dark:text-gray-200 uppercase tracking-wide">MRP (₹)</label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={quickMrp}
                      onChange={e => setQuickMrp(e.target.value)}
                      className="w-full mt-1 border border-slate-200 dark:border-gray-700 rounded-xl px-3 py-2 text-sm font-semibold text-[#0C2538] dark:text-white bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/25 focus:border-[#1B6B6B]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#0C2538] dark:text-gray-200 uppercase tracking-wide">Sale Price (₹)</label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={quickSale}
                      onChange={e => setQuickSale(e.target.value)}
                      className="w-full mt-1 border border-slate-200 dark:border-gray-700 rounded-xl px-3 py-2 text-sm font-semibold text-[#0C2538] dark:text-white bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-[#F26B3A]/25 focus:border-[#F26B3A]"
                    />
                  </div>
                </div>

                {/* Quick Discount Presets */}
                <div>
                  <p className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wide mb-1.5">Quick Discount Presets</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[10, 20, 30, 50].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        disabled={mrpNum <= 0}
                        onClick={() => setQuickSale(String(Math.max(1, Math.round(mrpNum * (1 - pct / 100)))))}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-gray-700 hover:bg-[#0B353B] hover:text-white text-xs font-bold text-[#0C2538] dark:text-gray-200 transition-colors disabled:opacity-40"
                      >
                        {pct}% OFF
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={mrpNum <= 0}
                      onClick={() => setQuickSale(String(mrpNum))}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-gray-700 hover:bg-slate-200 text-xs font-semibold text-slate-600 dark:text-gray-300 transition-colors disabled:opacity-40"
                    >
                      No Discount
                    </button>
                  </div>
                </div>

                {/* Live Preview */}
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#EAF5F5]/70 dark:bg-teal-950/40 border border-[#CBEBE8] dark:border-teal-800 text-xs">
                  <span className="font-semibold text-[#135562] dark:text-teal-200">
                    {liveOff > 0 ? `Buyers save ₹${liveSave.toLocaleString('en-IN')}` : 'Selling at full MRP'}
                  </span>
                  <span className={`font-extrabold ${liveOff > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500'}`}>
                    {liveOff > 0 ? `${liveOff}% OFF` : '0% OFF'}
                  </span>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setQuickPriceProduct(null)}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-gray-700 text-slate-600 dark:text-gray-300 text-xs font-bold hover:bg-slate-200 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingQuickPrice}
                    className="px-4 py-2 rounded-xl bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-xs font-bold transition-colors shadow-xs disabled:opacity-50"
                  >
                    {savingQuickPrice ? 'Saving...' : 'Save Pricing'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Update Stock Modal — Redesigned for clarity & fast seller operations */}
      {stockProductId && (() => {
        const product = products.find(p => p.id === stockProductId);
        if (!product) return null;
        const currentStk = Number(product.stock || 0);
        const deltaNum = Math.max(0, Number(stockQty) || 0);
        const afterAdd = currentStk + deltaNum;
        const afterRemove = currentStk - deltaNum;
        const exactNum = Number(stockExact);
        const exactDiff = Number.isFinite(exactNum) ? exactNum - currentStk : 0;
        return (
          <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4" onClick={closeStockPopover}>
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
                    <p className={`text-lg font-extrabold leading-tight ${currentStk <= 0 ? 'text-rose-600' : currentStk < 10 ? 'text-amber-600' : 'text-[#1B6B6B]'}`}>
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

      {variantManagerProduct && (
        <VariantManagerModal
          product={variantManagerProduct}
          onClose={() => setVariantManagerProduct(null)}
          onChanged={() => fetchProducts()}
        />
      )}

      {confirmDialog && (
        <div className="fixed inset-0 z-[10000] bg-black/50 flex items-center justify-center p-4" onClick={() => setConfirmDialog(null)}>
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-xl max-w-sm w-full p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-red-50 dark:bg-red-950/30 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4 text-red-600" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-800 dark:text-gray-100">{confirmDialog.title}</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{confirmDialog.message}</p>
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => setConfirmDialog(null)}
                className="flex-1 py-2 text-xs font-bold text-gray-600 bg-gray-100 dark:bg-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors">
                Cancel
              </button>
              <button type="button" onClick={confirmDialog.onConfirm}
                className="flex-1 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors">
                {confirmDialog.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SellerDashboard;
