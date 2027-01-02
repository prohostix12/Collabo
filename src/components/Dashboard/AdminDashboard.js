import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Users, UserCheck, UserX, Clock, TrendingUp, 
  // eslint-disable-next-line no-unused-vars
  CheckCircle, XCircle, Search, Filter, Mail,
  // eslint-disable-next-line no-unused-vars
  Calendar, Eye, AlertCircle, Shield, Settings, 
  BarChart3, Activity, DollarSign, ShoppingBag, Store, Package
} from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import AdminSupportTickets from '../Support/AdminSupportTickets';
import UserManagement from './UserManagement';
// eslint-disable-next-line no-unused-vars
import CampaignManagement from './CampaignManagement';
import PaymentManagement from './PaymentManagement';
import PlatformSettings from './PlatformSettings';
import EcommerceMarketplace from '../Ecommerce/EcommerceMarketplace';
import StoreContentEditor from './StoreContentEditor';
import BrandOutreach from './BrandOutreach';
import AdminAds from '../Ads/AdminAds';
import RestockRequests from './RestockRequests';
import StoreBuilder from './StoreBuilder';
import AdminVariantManagement from './AdminVariantManagement';
import AdminVariantHistory from './AdminVariantHistory';
import RBACManagement from './RBACManagement';
import { COMPANY_NAME } from '../../utils/company';

const AdminDashboard = () => {
  const { user } = useAuth();
  // Restore the last portal the admin had open so a page reload stays put
  // instead of dropping back to the portal-chooser screen.
  const [portalMode, setPortalMode] = useState(() => {
    try { return localStorage.getItem('admin_portal_mode') || 'select'; } catch { return 'select'; }
  }); // select | collabo | collabocart
  useEffect(() => {
    try { localStorage.setItem('admin_portal_mode', portalMode); } catch { /* ignore */ }
  }, [portalMode]);
  const [activeTab, setActiveTab] = useState(() => {
    try { return localStorage.getItem('admin_dashboard_tab') || 'overview'; } catch { return 'overview'; }
  });
  useEffect(() => {
    try { localStorage.setItem('admin_dashboard_tab', activeTab); } catch { /* ignore */ }
  }, [activeTab]);
  const [influencers, setInfluencers] = useState([]);
  // New state for influencer creation modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newInfluencer, setNewInfluencer] = useState({ username: '', email: '', password: '' });
  const [createdCredentials, setCreatedCredentials] = useState(null);
  const [createLoading, setCreateLoading] = useState(false);
  const [sellers, setSellers] = useState([]);
  const [loadingSellers, setLoadingSellers] = useState(false);
  const [selectedSellerDetails, setSelectedSellerDetails] = useState(null);
  const [editingStoreSeller, setEditingStoreSeller] = useState(null); // seller object, to edit their storefront
  const [analytics, setAnalytics] = useState({
    total_influencers: 0,
    pending: 0,
    approved: 0,
    rejected: 0
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedInfluencer, setSelectedInfluencer] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  const [approvalTab, setApprovalTab] = useState('pending');
  const [sellerTab, setSellerTab] = useState('all');
  const [products, setProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [productTab, setProductTab] = useState('pending');
  const [productSearch, setProductSearch] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState('all');
  const [productSellerFilter, setProductSellerFilter] = useState('all');

  const productCategories = useMemo(
    () => Array.from(new Set(products.map(p => p.category).filter(Boolean))).sort(),
    [products]
  );
  const productSellers = useMemo(
    () => Array.from(new Set(products.map(p => p.seller_username).filter(Boolean))).sort(),
    [products]
  );
  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter(p => {
      if (q && !(p.name?.toLowerCase().includes(q) || p.seller_username?.toLowerCase().includes(q))) return false;
      if (productCategoryFilter !== 'all' && p.category !== productCategoryFilter) return false;
      if (productSellerFilter !== 'all' && p.seller_username !== productSellerFilter) return false;
      return true;
    });
  }, [products, productSearch, productCategoryFilter, productSellerFilter]);
  const [selectedProductDetails, setSelectedProductDetails] = useState(null);
  const [rejectingProduct, setRejectingProduct] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const [rbacInfo, setRbacInfo] = useState({ loaded: false, isSuperAdmin: false, permissions: [], roles: [] });

  useEffect(() => {
    let mounted = true;
    api.get('/auth/me/permissions/')
      .then((res) => {
        if (!mounted) return;
        setRbacInfo({
          loaded: true,
          isSuperAdmin: Boolean(res.data?.is_super_admin),
          permissions: Array.isArray(res.data?.permissions) ? res.data.permissions : [],
          roles: Array.isArray(res.data?.roles) ? res.data.roles : [],
        });
      })
      .catch(() => {
        if (!mounted) return;
        setRbacInfo({
          loaded: true,
          isSuperAdmin: Boolean(user?.is_super_admin),
          permissions: Array.isArray(user?.permissions) ? user.permissions : [],
          roles: Array.isArray(user?.roles) ? user.roles : [],
        });
      });
    return () => { mounted = false; };
  }, [user]);

  const hasAnyPerm = (required) => {
    if (!required || required.length === 0) return true;
    if (rbacInfo.isSuperAdmin) return true;
    const set = new Set(rbacInfo.permissions);
    return required.some((code) => set.has(code));
  };

  const allTabs = [
    { id: 'overview', label: 'Overview', icon: BarChart3, perms: ['analytics.view', 'analytics.manage'] },
    { id: 'users', label: 'User Management', icon: Users, perms: ['users.view', 'customers.view', 'users.manage'] },
    { id: 'seller-approvals', label: 'Seller Approvals', icon: Store, perms: ['sellers.view', 'sellers.approve', 'sellers.manage'] },
    { id: 'product-approvals', label: 'Product Approvals', icon: Package, perms: ['products.view', 'products.approve', 'products.manage'] },
    { id: 'restock-requests', label: 'Restock Requests', icon: Package, perms: ['products.view', 'products.manage', 'inventory.view', 'analytics.view'] },
    { id: 'variant-management', label: 'Variant Management', icon: Package, perms: ['products.view', 'inventory.view', 'products.manage', 'inventory.manage'] },
    { id: 'variant-history', label: 'Variant Change History', icon: Clock, perms: ['audit_logs.view', 'products.view', 'inventory.view'] },
    { id: 'seller-payouts', label: 'Seller Payouts', icon: DollarSign, perms: ['payouts.view', 'finance.view', 'payouts.manage'] },
    { id: 'store', label: 'Store Content', icon: ShoppingBag, perms: ['store_content.view', 'store_content.edit', 'store_content.manage'] },
    { id: 'support', label: 'Support Tickets', icon: AlertCircle, perms: ['support.view', 'support.edit', 'support.manage'] },
    { id: 'outreach', label: 'Brand Outreach', icon: Mail, perms: ['marketing.view', 'marketing.manage'] },
    { id: 'ads', label: 'Seller Ads', icon: Activity, perms: ['marketing.view', 'marketing.manage', 'marketing.approve'] },
    { id: 'payments', label: 'Payment Management', icon: DollarSign, perms: ['finance.view', 'payouts.view', 'finance.manage'] },
    { id: 'rbac', label: 'RBAC & Access', icon: Shield, perms: ['roles.view', 'roles.manage', 'users.manage', 'audit_logs.view', 'payouts.approve'] },
    { id: 'settings', label: 'Platform Settings', icon: Settings, perms: ['settings.view', 'settings.edit', 'settings.manage', 'finance.manage'] },
  ];

  const tabs = rbacInfo.loaded ? allTabs.filter((t) => hasAnyPerm(t.perms)) : [];

  useEffect(() => {
    if (rbacInfo.loaded && tabs.length > 0 && !tabs.some((t) => t.id === activeTab)) {
      setActiveTab(tabs[0].id);
    }
  }, [rbacInfo.loaded, tabs, activeTab]);

  const [overview, setOverview] = useState(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  // Where the Seller Ads tab should open (set when jumping from an Overview card).
  const [adsStart, setAdsStart] = useState({ tab: 'live', status: '', n: 0 });
  const canSeeAds = hasAnyPerm(['marketing.view', 'marketing.manage', 'marketing.approve']);
  const openPendingAds = () => {
    setAdsStart(s => ({ tab: 'campaigns', status: 'pending', n: s.n + 1 }));
    setActiveTab('ads');
  };

  const stats = overview ? [
    { name: 'Total Users', value: overview.total_users.toLocaleString(), icon: Users, description: `${overview.total_influencers} Influencers, ${overview.total_companies} Companies` },
    { name: 'Seller Applications', value: overview.seller_applications_total.toLocaleString(), icon: Store, description: `${overview.seller_applications_pending} Pending` },
    ...(canSeeAds && overview.pending_ad_requests !== undefined ? [{
      name: 'Pending Ad Requests', value: overview.pending_ad_requests.toLocaleString(), icon: Activity,
      description: overview.pending_ad_requests ? 'Click to review' : `${overview.active_ads} ads running`,
      highlight: overview.pending_ad_requests > 0, onClick: openPendingAds,
    }] : []),
    { name: 'Platform Revenue', value: `₹${Number(overview.platform_revenue_month).toLocaleString()}`, icon: DollarSign, description: 'This month' },
    { name: 'Success Rate', value: `${overview.success_rate}%`, icon: Activity, description: 'Campaign completion' },
  ] : [];

  const timeAgo = (iso) => {
    const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (seconds < 60) return 'just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
    const days = Math.floor(hours / 24);
    return `${days} day${days === 1 ? '' : 's'} ago`;
  };

  const recentActivities = (overview?.recent_activities || []).map(a => ({ ...a, time: timeAgo(a.time) }));

  const fetchOverview = async () => {
    setLoadingOverview(true);
    try {
      const response = await api.get('/auth/admin/platform-overview/');
      setOverview(response.data);
    } catch (error) {
      console.error('Failed to fetch platform overview:', error);
    } finally {
      setLoadingOverview(false);
    }
  };

  useEffect(() => {
    if (!rbacInfo.loaded) return;
    if (activeTab === 'overview' && hasAnyPerm(['analytics.view', 'analytics.manage'])) {
      fetchOverview();
    } else if (activeTab === 'seller-approvals') {
      fetchSellers(sellerTab);
    } else if (activeTab === 'product-approvals') {
      fetchProducts(productTab);
    }
  }, [rbacInfo.loaded, activeTab, sellerTab, productTab]);

  const fetchAnalytics = async () => {
    try {
      const response = await api.get('/auth/admin/approval-stats/');
      setAnalytics(response.data);
    } catch (error) {
      console.error('Failed to fetch analytics:', error);
    }
  };

  const fetchInfluencers = async (status) => {
    setLoading(true);
    try {
      const response = await api.get(`/auth/admin/all-influencers/?status=${status}`);
      // Handle both paginated (results array) and non-paginated responses
      const data = response.data.results || response.data;
      setInfluencers(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Failed to fetch influencers:', error);
      toast.error('Failed to load influencers');
      setInfluencers([]); // Set empty array on error
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (userId) => {
    try {
      await api.post(`/auth/admin/approve-influencer/${userId}/`);
      toast.success('Influencer approved successfully!');
      fetchAnalytics();
      fetchInfluencers(approvalTab);
      setShowConfirmModal(false);
    } catch (error) {
      console.error('Failed to approve influencer:', error);
      toast.error('Failed to approve influencer');
    }
  };

  const handleReject = async (userId) => {
    try {
      await api.post(`/auth/admin/reject-influencer/${userId}/`);
      toast.success('Influencer rejected');
      fetchAnalytics();
      fetchInfluencers(approvalTab);
      setShowConfirmModal(false);
    } catch (error) {
      console.error('Failed to reject influencer:', error);
      toast.error('Failed to reject influencer');
    }
  };

  const fetchSellers = async (status = 'all') => {
    setLoadingSellers(true);
    try {
      const query = status && status !== 'all' ? `?status=${status}` : '';
      const response = await api.get(`/auth/admin/all-sellers/${query}`);
      const data = response.data.results || response.data;
      setSellers(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Failed to fetch sellers:', error);
      toast.error('Failed to load sellers');
      setSellers([]);
    } finally {
      setLoadingSellers(false);
    }
  };

  const handleApproveSeller = async (userId) => {
    try {
      await api.post(`/auth/admin/approve-seller/${userId}/`);
      toast.success('Seller approved successfully!');
      fetchSellers(sellerTab);
      setShowConfirmModal(false);
    } catch (error) {
      console.error('Failed to approve seller:', error);
      toast.error('Failed to approve seller');
    }
  };

  const handleSaveSellerCommission = async (userId, rawRate) => {
    try {
      const payload = rawRate === '' || rawRate === null || rawRate === undefined
        ? { commission_rate: null }
        : { commission_rate: Number(rawRate) };
      const res = await api.post(`/auth/admin/seller-commission/${userId}/`, payload);
      toast.success(res.data?.message || 'Commission updated');
      fetchSellers(sellerTab);
      return true;
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to update commission');
      return false;
    }
  };

  const handleRejectSeller = async (userId) => {
    try {
      await api.post(`/auth/admin/reject-seller/${userId}/`, { rejection_reason: 'Rejected by admin' });
      toast.success('Seller rejected');
      fetchSellers(sellerTab);
      setShowConfirmModal(false);
    } catch (error) {
      console.error('Failed to reject seller:', error);
      toast.error('Failed to reject seller');
    }
  };

  const handleSuspendSeller = async (userId) => {
    try {
      await api.post(`/auth/admin/suspend-seller/${userId}/`, { reason: 'Suspended by admin' });
      toast.success('Seller suspended');
      fetchSellers(sellerTab);
      setShowConfirmModal(false);
    } catch (error) {
      console.error('Failed to suspend seller:', error);
      toast.error('Failed to suspend seller');
    }
  };

  const handleReactivateSeller = async (userId) => {
    try {
      await api.post(`/auth/admin/reactivate-seller/${userId}/`);
      toast.success('Seller reactivated');
      fetchSellers(sellerTab);
      setShowConfirmModal(false);
    } catch (error) {
      console.error('Failed to reactivate seller:', error);
      toast.error('Failed to reactivate seller');
    }
  };

  const fetchProducts = async (statusFilter = 'pending') => {
    setLoadingProducts(true);
    try {
      const query = statusFilter && statusFilter !== 'all' ? `&status=${statusFilter}` : '';
      const response = await api.get(`/ecommerce/products/?page_size=200${query}`);
      const data = response.data.results || response.data;
      setProducts(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Failed to fetch products:', error);
      toast.error('Failed to load products');
      setProducts([]);
    } finally {
      setLoadingProducts(false);
    }
  };

  const handleApproveProduct = async (productId) => {
    try {
      await api.post(`/ecommerce/products/${productId}/approve/`);
      toast.success('Product approved — now live in the store');
      setSelectedProductDetails(null);
      fetchProducts(productTab);
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to approve product');
    }
  };

  const submitRejectProduct = async () => {
    if (!rejectingProduct) return;
    try {
      await api.post(`/ecommerce/products/${rejectingProduct.id}/reject/`, { reason: rejectReason });
      toast.success('Product rejected');
      setRejectingProduct(null);
      setRejectReason('');
      setSelectedProductDetails(null);
      fetchProducts(productTab);
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to reject product');
    }
  };

  const openConfirmModal = (influencer, action) => {
    setSelectedInfluencer(influencer);
    setConfirmAction(action);
    setShowConfirmModal(true);
  };

  const approvalRate = analytics.total_influencers > 0 
    ? ((analytics.approved / analytics.total_influencers) * 100).toFixed(1)
    : 0;

  const filteredInfluencers = influencers.filter(inf =>
    inf.user_type === 'influencer' &&
    (inf.username?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    inf.email?.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  if (portalMode === 'select') {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-6">
        <div className="max-w-xl w-full">
          {/* Header */}
          <div className="text-center mb-8">
            <div className="w-10 h-10 bg-gray-900 rounded-xl flex items-center justify-center mx-auto mb-4">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-xl font-semibold text-gray-900 tracking-tight">Admin Console</h1>
            <p className="text-xs text-gray-400 mt-1">Select a workspace to continue</p>
          </div>

          {/* Portal Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
            <button onClick={() => setPortalMode('collabo')}
              className="group text-left p-5 rounded-xl border border-gray-200 hover:border-gray-900 bg-white hover:bg-gray-50 transition-all duration-200">
              <div className="flex items-center justify-between mb-4">
                <div className="w-10 h-10 rounded-lg bg-gray-900 flex items-center justify-center">
                  <Users className="w-4.5 h-4.5 text-white" />
                </div>
                <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-100">Live</span>
              </div>
              <h3 className="text-sm font-semibold text-gray-900 mb-1">Collabo CFO</h3>
              <p className="text-[11px] text-gray-400 leading-relaxed mb-4">
                Creator networks, approvals, payouts, support tickets & platform config.
              </p>
              <div className="flex items-center text-[11px] font-medium text-gray-900 group-hover:gap-2 gap-1 transition-all">
                Open dashboard <span className="transition-transform group-hover:translate-x-0.5">&rarr;</span>
              </div>
            </button>

            <button onClick={() => setPortalMode('collabocart')}
              className="group text-left p-5 rounded-xl border border-gray-200 hover:border-gray-900 bg-white hover:bg-gray-50 transition-all duration-200">
              <div className="flex items-center justify-between mb-4">
                <div className="w-10 h-10 rounded-lg bg-gray-900 flex items-center justify-center">
                  <ShoppingBag className="w-4.5 h-4.5 text-white" />
                </div>
                <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 border border-gray-200">Store</span>
              </div>
              <h3 className="text-sm font-semibold text-gray-900 mb-1">Collabo CEO</h3>
              <p className="text-[11px] text-gray-400 leading-relaxed mb-4">
                Inventory, orders, sales metrics, categories & store configuration.
              </p>
              <div className="flex items-center text-[11px] font-medium text-gray-900 group-hover:gap-2 gap-1 transition-all">
                Open store <span className="transition-transform group-hover:translate-x-0.5">&rarr;</span>
              </div>
            </button>
          </div>

          {/* Footer info */}
          <div className="flex items-center justify-center gap-3 text-[10px] text-gray-400">
            <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span> System online</span>
            <span>·</span>
            <span>{user?.username || 'admin'}</span>
            <span>·</span>
            <span>{COMPANY_NAME}</span>
          </div>
        </div>
      </div>
    );
  }

  if (portalMode === 'collabocart') {
    return (
      <div className="min-h-screen bg-slate-900 text-slate-100">
        <EcommerceMarketplace inlineMode={true} onBackToSelect={() => setPortalMode('select')} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="px-5 py-3 flex items-center justify-between">
          <div>
            <h1 className="text-sm font-bold text-gray-900 dark:text-white">Admin Dashboard</h1>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">Platform management</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setPortalMode('select')}
              className="text-[11px] font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
              Switch Portal
            </button>
            <div className="bg-gray-900 dark:bg-gray-700 text-white px-3 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5">
              <Shield className="w-3 h-3" /> Admin
            </div>
          </div>
        </div>
      </div>

      {/* Tab Navigation */}
      <nav className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 sticky top-0 z-10">
        <div className="flex items-center gap-0.5 px-3 py-1.5 overflow-x-auto no-scrollbar">
          {!rbacInfo.loaded ? (
            <div className="flex items-center gap-2 py-1" data-testid="rbac-tabs-loading" aria-label="Loading permissions">
              <span className="h-6 w-20 rounded-md bg-gray-200 dark:bg-gray-700 animate-pulse" />
              <span className="h-6 w-24 rounded-md bg-gray-200 dark:bg-gray-700 animate-pulse" />
              <span className="h-6 w-20 rounded-md bg-gray-200 dark:bg-gray-700 animate-pulse" />
            </div>
          ) : tabs.map((tab) => {
            const IconComponent = tab.icon;
            return (
              <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-gray-900 dark:bg-gray-600 text-white'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}>
                <IconComponent className="w-3 h-3" />
                {tab.label}
                {tab.id === 'ads' && overview?.pending_ad_requests > 0 && (
                  <span className="ml-0.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center">{overview.pending_ad_requests}</span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="p-4">
        {activeTab === 'overview' && (
          <div className="space-y-4">
            {loadingOverview && !overview ? (
              <div className="flex justify-center py-12">
                <div className="w-6 h-6 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin" />
              </div>
            ) : (
              <>
                {/* Stats */}
                <div className={`grid grid-cols-2 gap-3 ${stats.length > 4 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
                  {stats.map((stat) => {
                    const StatIcon = stat.icon;
                    const Card = stat.onClick ? 'button' : 'div';
                    return (
                      <Card
                        key={stat.name}
                        {...(stat.onClick ? { type: 'button', onClick: stat.onClick } : {})}
                        className={`text-left rounded-xl p-3.5 border transition-colors ${
                          stat.highlight
                            ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-300 dark:border-amber-700 hover:bg-amber-100'
                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                        } ${stat.onClick ? 'cursor-pointer hover:shadow-sm' : ''}`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <StatIcon className={`w-4 h-4 ${stat.highlight ? 'text-amber-600' : 'text-gray-400'}`} />
                          {stat.highlight && <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />}
                        </div>
                        <p className={`text-lg font-bold ${stat.highlight ? 'text-amber-700 dark:text-amber-400' : 'text-gray-900 dark:text-white'}`}>{stat.value}</p>
                        <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">{stat.name}</p>
                        <p className={`text-[10px] mt-0.5 ${stat.highlight ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-gray-400 dark:text-gray-500'}`}>{stat.description}</p>
                      </Card>
                    );
                  })}
                </div>

                {/* Recent Activity */}
                <div className="bg-white dark:bg-gray-800 rounded-xl p-4 border border-gray-200 dark:border-gray-700">
                  <h3 className="text-xs font-semibold text-gray-900 dark:text-white mb-3">Recent Activity</h3>
                  {recentActivities.length === 0 ? (
                    <p className="text-[11px] text-gray-400 py-3">No recent activity yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {recentActivities.map((a, i) => (
                        <div key={i} className="flex items-center gap-3 py-2 border-b border-gray-100 dark:border-gray-700 last:border-0">
                          <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${a.status === 'warning' ? 'bg-amber-400' : a.status === 'info' ? 'bg-blue-400' : 'bg-emerald-400'}`} />
                          <div className="flex-1 min-w-0">
                            <p className="text-[11px] font-medium text-gray-900 dark:text-white truncate">{a.action}</p>
                            <p className="text-[10px] text-gray-400">{a.user} · {a.time}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'users' && (
          <UserManagement />
        )}

        {activeTab === 'seller-approvals' && editingStoreSeller && (
          <StoreBuilder
            sellerId={editingStoreSeller.user}
            sellerLabel={editingStoreSeller.store_name || editingStoreSeller.username}
            onClose={() => setEditingStoreSeller(null)}
          />
        )}

        {activeTab === 'seller-approvals' && !editingStoreSeller && (
          <div className="space-y-3">
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 border-b border-gray-100 dark:border-gray-700">
                <div className="flex items-center gap-1">
                  {['all', 'pending', 'approved', 'rejected', 'suspended'].map((tab) => (
                    <button key={tab} onClick={() => setSellerTab(tab)}
                      className={`px-3 py-1.5 rounded-md text-[11px] font-medium transition-colors ${
                        sellerTab === tab ? 'bg-gray-900 dark:bg-gray-600 text-white' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700'
                      }`}>{tab.charAt(0).toUpperCase() + tab.slice(1)}</button>
                  ))}
                </div>
                <p className="text-[10px] text-gray-500">{sellers.length} seller{sellers.length === 1 ? '' : 's'}</p>
              </div>

              {loadingSellers ? (
                <div className="flex justify-center py-10">
                  <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-violet-600"></div>
                </div>
              ) : sellers.length === 0 ? (
                <div className="text-center py-12">
                  <Store className="w-16 h-16 text-gray-400 mx-auto mb-4" />
                  <p className="text-gray-600 dark:text-gray-400 text-lg">
                    No {sellerTab === 'all' ? '' : sellerTab + ' '}sellers found
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-gray-100 dark:border-gray-700">
                        {['Store', 'User', 'Tax ID', 'Commission', 'Joined', 'Status', 'Actions'].map(h => (
                          <th key={h} className="px-4 py-2.5 text-[10px] font-medium text-gray-500 uppercase tracking-wider">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <AnimatePresence>
                        {sellers.map((seller, index) => (
                          <SellerRow
                            key={seller.id}
                            seller={seller}
                            index={index}
                            onViewDetails={() => setSelectedSellerDetails(seller)}
                            onApprove={() => openConfirmModal(seller, 'approve-seller')}
                            onReject={() => openConfirmModal(seller, 'reject-seller')}
                            onSuspend={() => openConfirmModal(seller, 'suspend-seller')}
                            onReactivate={() => openConfirmModal(seller, 'reactivate-seller')}
                            onEditStore={() => setEditingStoreSeller(seller)}
                            onSaveCommission={(rate) => handleSaveSellerCommission(seller.user, rate)}
                          />
                        ))}
                      </AnimatePresence>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'product-approvals' && (
          <div className="space-y-3">
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 border-b border-gray-100 dark:border-gray-700">
                <div className="flex items-center gap-1">
                  {['all', 'pending', 'approved', 'rejected'].map((tab) => (
                    <button key={tab} onClick={() => setProductTab(tab)}
                      className={`px-3 py-1.5 rounded-md text-[11px] font-medium transition-colors ${
                        productTab === tab ? 'bg-gray-900 dark:bg-gray-600 text-white' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700'
                      }`}>{tab.charAt(0).toUpperCase() + tab.slice(1)}</button>
                  ))}
                </div>
                <p className="text-[10px] text-gray-500">{filteredProducts.length} product{filteredProducts.length === 1 ? '' : 's'}</p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 p-3 border-b border-gray-100 dark:border-gray-700">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Search product or seller..."
                    className="w-full pl-8 pr-3 py-1.5 text-[11px] rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                  />
                </div>
                <select
                  value={productCategoryFilter}
                  onChange={(e) => setProductCategoryFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-[11px] rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                >
                  <option value="all">All Categories</option>
                  {productCategories.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <select
                  value={productSellerFilter}
                  onChange={(e) => setProductSellerFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-[11px] rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                >
                  <option value="all">All Sellers</option>
                  {productSellers.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              {loadingProducts ? (
                <div className="flex justify-center py-10">
                  <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-violet-600"></div>
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="text-center py-12">
                  <Package className="w-16 h-16 text-gray-400 mx-auto mb-4" />
                  <p className="text-gray-600 dark:text-gray-400 text-lg">
                    No {productTab === 'all' ? '' : productTab + ' '}products found
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-gray-100 dark:border-gray-700">
                        {['Product', 'Seller', 'Category', 'Price', 'Status', 'Actions'].map(h => (
                          <th key={h} className="px-4 py-2.5 text-[10px] font-medium text-gray-500 uppercase tracking-wider">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <AnimatePresence>
                        {filteredProducts.map((product, index) => (
                          <ProductApprovalRow
                            key={product.id}
                            product={product}
                            index={index}
                            onViewDetails={() => setSelectedProductDetails(product)}
                            onApprove={() => handleApproveProduct(product.id)}
                            onReject={() => { setRejectingProduct(product); setRejectReason(''); }}
                          />
                        ))}
                      </AnimatePresence>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'variant-management' && (
          <>
            {rbacInfo.loaded && hasAnyPerm(['products.view', 'inventory.view', 'products.manage', 'inventory.manage'])
              ? <AdminVariantManagement />
              : <div className="p-4 text-center text-gray-500">Access denied. Required permission missing.</div>}
          </>
        )}

        {activeTab === 'variant-history' && (
          <>
            {rbacInfo.loaded && hasAnyPerm(['audit_logs.view', 'products.view', 'inventory.view'])
              ? <AdminVariantHistory />
              : <div className="p-4 text-center text-gray-500">Access denied. Required permission missing.</div>}
          </>
        )}

        {activeTab === 'seller-payouts' && (
          <AdminSellerPayouts />
        )}


        {activeTab === 'payments' && (
          <PaymentManagement />
        )}

        {activeTab === 'support' && (
          <AdminSupportTickets />
        )}

        {activeTab === 'restock-requests' && (
          <>
            {rbacInfo.loaded && hasAnyPerm(['products.view', 'products.manage', 'inventory.view', 'analytics.view'])
              ? <RestockRequests />
              : <div className="p-4 text-center text-gray-500">Access denied. Required permission missing.</div>}
          </>
        )}

        {activeTab === 'ads' && (
          <>
            {rbacInfo.loaded && hasAnyPerm(['marketing.view', 'marketing.manage', 'marketing.approve'])
              ? <AdminAds key={adsStart.n} initialTab={adsStart.tab} initialStatus={adsStart.status} />
              : <div className="p-4 text-center text-gray-500">Access denied. Required permission missing.</div>}
          </>
        )}

        {activeTab === 'outreach' && (
          <>
            {rbacInfo.loaded && hasAnyPerm(['marketing.view', 'marketing.manage'])
              ? <BrandOutreach />
              : <div className="p-4 text-center text-gray-500">Access denied. Required permission missing.</div>}
          </>
        )}

        {activeTab === 'store' && (
          <>
            {rbacInfo.loaded && hasAnyPerm(['store_content.view', 'store_content.edit', 'store_content.manage'])
              ? <StoreContentEditor />
              : <div className="p-4 text-center text-gray-500">Access denied. Required permission missing.</div>}
          </>
        )}

        {activeTab === 'rbac' && (
          <RBACManagement />
        )}

        {activeTab === 'settings' && (
          <PlatformSettings />
        )}
      </div>

      {/* Confirmation Modal */}
      <AnimatePresence>
        {showConfirmModal && (
          <ConfirmationModal
            influencer={selectedInfluencer}
            action={confirmAction}
            onConfirm={() => {
              if (confirmAction === 'approve') {
                handleApprove(selectedInfluencer.id);
              } else if (confirmAction === 'reject') {
                handleReject(selectedInfluencer.id);
              } else if (confirmAction === 'approve-seller') {
                handleApproveSeller(selectedInfluencer.user);
              } else if (confirmAction === 'reject-seller') {
                handleRejectSeller(selectedInfluencer.user);
              } else if (confirmAction === 'suspend-seller') {
                handleSuspendSeller(selectedInfluencer.user);
              } else if (confirmAction === 'reactivate-seller') {
                handleReactivateSeller(selectedInfluencer.user);
              }
            }}
            onCancel={() => {
              setShowConfirmModal(false);
            }}
          />
        )}
      </AnimatePresence>
      {/* Seller Details Modal */}
      <AnimatePresence>
        {selectedSellerDetails && (
          <SellerDetailsModal
            seller={selectedSellerDetails}
            onClose={() => setSelectedSellerDetails(null)}
            onApprove={(seller) => {
              setSelectedSellerDetails(null);
              openConfirmModal(seller, 'approve-seller');
            }}
            onReject={(seller) => {
              setSelectedSellerDetails(null);
              openConfirmModal(seller, 'reject-seller');
            }}
          />
        )}
      </AnimatePresence>
      {/* Product Details Modal */}
      <AnimatePresence>
        {selectedProductDetails && (
          <ProductDetailsModal
            product={selectedProductDetails}
            onClose={() => setSelectedProductDetails(null)}
            onApprove={() => handleApproveProduct(selectedProductDetails.id)}
            onReject={() => { setRejectingProduct(selectedProductDetails); setRejectReason(''); }}
          />
        )}
      </AnimatePresence>
      {/* Reject Product Reason Modal */}
      <AnimatePresence>
        {rejectingProduct && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-[60] p-4"
            onClick={() => setRejectingProduct(null)}>
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 max-w-sm w-full p-5">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Reject Product</h3>
              <p className="text-[11px] text-gray-500 mb-3">
                {rejectingProduct.name} — let the seller know why so they can fix and resubmit.
              </p>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Reason for rejection (optional)"
                rows={3}
                className="w-full border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-[11px] bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-400 mb-3"
              />
              <div className="flex gap-2">
                <button onClick={() => setRejectingProduct(null)}
                  className="flex-1 py-2 text-[11px] font-medium text-gray-600 bg-gray-100 dark:bg-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 transition-colors">
                  Cancel
                </button>
                <button onClick={submitRejectProduct}
                  className="flex-1 py-2 text-[11px] font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors">
                  Reject Product
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Create Influencer Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/40 backdrop-blur-sm z-50 p-4" onClick={() => setShowCreateModal(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 max-w-sm w-full p-5" onClick={e => e.stopPropagation()}>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">Create Influencer</h2>
            {createdCredentials ? (
              <div className="space-y-2">
                <p className="text-[11px] text-gray-500">Created. Share these credentials (shown once):</p>
                <div className="bg-gray-50 dark:bg-gray-700 p-2.5 rounded-lg text-[11px]"><span className="text-gray-500">Email:</span> <span className="font-mono font-medium text-gray-900 dark:text-white">{createdCredentials.email}</span></div>
                <div className="bg-gray-50 dark:bg-gray-700 p-2.5 rounded-lg text-[11px]"><span className="text-gray-500">Password:</span> <span className="font-mono font-medium text-gray-900 dark:text-white">{createdCredentials.password}</span></div>
                <button onClick={() => { setCreatedCredentials(null); setShowCreateModal(false); setNewInfluencer({ username: '', email: '', password: '' }); }}
                  className="w-full bg-gray-900 text-white py-2 rounded-lg text-[11px] font-medium mt-2">Done</button>
              </div>
            ) : (
              <form onSubmit={async (e) => { e.preventDefault(); setCreateLoading(true); try { const r = await api.post('/auth/admin/create-influencer/', newInfluencer); setCreatedCredentials({ email: r.data.email, password: r.data.password }); toast.success('Created'); } catch (err) { toast.error(err.response?.data?.error || 'Failed'); } finally { setCreateLoading(false); } }} className="space-y-2.5">
                <input type="text" placeholder="Username" value={newInfluencer.username} onChange={(e) => setNewInfluencer({ ...newInfluencer, username: e.target.value })}
                  className="w-full border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-[11px] focus:outline-none focus:ring-1 focus:ring-gray-400 bg-white dark:bg-gray-800" required />
                <input type="email" placeholder="Email" value={newInfluencer.email} onChange={(e) => setNewInfluencer({ ...newInfluencer, email: e.target.value })}
                  className="w-full border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-[11px] focus:outline-none focus:ring-1 focus:ring-gray-400 bg-white dark:bg-gray-800" required />
                <div className="flex gap-2">
                  <input type="text" placeholder="Password" value={newInfluencer.password} onChange={(e) => setNewInfluencer({ ...newInfluencer, password: e.target.value })}
                    className="flex-1 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-[11px] focus:outline-none focus:ring-1 focus:ring-gray-400 bg-white dark:bg-gray-800" required />
                  <button type="button" onClick={() => setNewInfluencer({ ...newInfluencer, password: Math.random().toString(36).slice(-10) })}
                    className="px-3 py-2 bg-gray-100 dark:bg-gray-700 text-[10px] font-medium text-gray-600 dark:text-gray-300 rounded-lg hover:bg-gray-200 transition-colors">Auto</button>
                </div>
                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={() => { setShowCreateModal(false); setNewInfluencer({ username: '', email: '', password: '' }); }}
                    className="flex-1 py-2 text-[11px] font-medium text-gray-600 bg-gray-100 dark:bg-gray-700 rounded-lg hover:bg-gray-200 transition-colors">Cancel</button>
                  <button type="submit" disabled={createLoading}
                    className="flex-1 py-2 text-[11px] font-medium text-white bg-gray-900 rounded-lg hover:bg-gray-800 disabled:opacity-50 transition-colors">{createLoading ? 'Creating...' : 'Create'}</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

    </div>
  );
};

const InfluencerRow = ({ influencer, index, onApprove, onReject, activeTab }) => (
  <motion.tr initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: index * 0.03 }}
    className="border-b border-gray-50 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
    <td className="py-2.5 px-4">
      <div className="flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-full bg-gray-200 dark:bg-gray-700 flex items-center justify-center text-[10px] font-semibold text-gray-600 dark:text-gray-300">
          {influencer.username?.charAt(0).toUpperCase()}
        </div>
        <div>
          <p className="text-[11px] font-medium text-gray-900 dark:text-white">{influencer.username}</p>
          <p className="text-[10px] text-gray-400">{influencer.influencer_profile?.category || 'No category'}</p>
        </div>
      </div>
    </td>
    <td className="py-2.5 px-4 text-[10px] text-gray-500">{influencer.email}</td>
    <td className="py-2.5 px-4 text-[11px] font-medium text-gray-700 dark:text-gray-300">{influencer.influencer_profile?.followers_count?.toLocaleString() || 0}</td>
    <td className="py-2.5 px-4 text-[10px] text-gray-500">{influencer.influencer_profile?.category || 'N/A'}</td>
    <td className="py-2.5 px-4 text-[10px] text-gray-500">{new Date(influencer.created_at).toLocaleDateString()}</td>
    <td className="py-2.5 px-4">
      <span className={`inline-flex items-center gap-1 text-[10px] font-medium capitalize ${
        influencer.approval_status === 'approved' ? 'text-emerald-600' : influencer.approval_status === 'rejected' ? 'text-red-500' : 'text-amber-600'
      }`}>
        <span className={`w-1.5 h-1.5 rounded-full ${
          influencer.approval_status === 'approved' ? 'bg-emerald-400' : influencer.approval_status === 'rejected' ? 'bg-red-400' : 'bg-amber-400'
        }`} />
        {influencer.approval_status}
      </span>
    </td>
    <td className="py-2.5 px-4">
      <div className="flex gap-1">
        {activeTab === 'pending' && (
          <>
            <button onClick={onApprove} className="px-2 py-1 text-[10px] font-medium text-emerald-700 bg-emerald-50 rounded-md hover:bg-emerald-100 transition-colors">Approve</button>
            <button onClick={onReject} className="px-2 py-1 text-[10px] font-medium text-red-600 bg-red-50 rounded-md hover:bg-red-100 transition-colors">Reject</button>
          </>
        )}
      </div>
    </td>
  </motion.tr>
);

// Confirmation Modal Component
const ConfirmationModal = ({ influencer, action, onConfirm, onCancel }) => {
  const isApprove = action?.startsWith('approve');
  const isReactivate = action === 'reactivate-seller';
  const isSuspend = action === 'suspend-seller';
  const isPositive = isApprove || isReactivate;
  const isSeller = action?.includes('seller');
  const label = isApprove ? 'Approve' : isReactivate ? 'Reactivate' : isSuspend ? 'Suspend' : 'Reject';
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={onCancel}>
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 max-w-sm w-full p-5">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
          {label} {isSeller ? 'Seller' : 'Influencer'}
        </h3>
        <p className="text-[11px] text-gray-500 mb-4">
          {isApprove && `${influencer?.username || influencer?.store_name} will gain platform access.`}
          {isReactivate && `${influencer?.username || influencer?.store_name} will regain dashboard access and their storefront will go live again.`}
          {isSuspend && `${influencer?.username || influencer?.store_name} will lose dashboard access and their storefront will be hidden until reactivated.`}
          {action === 'reject-seller' && `${influencer?.username || influencer?.store_name} will receive a rejection notice.`}
          {action === 'reject' && `${influencer?.username || influencer?.store_name} will receive a rejection notice.`}
        </p>
        <div className="flex gap-2">
          <button onClick={onCancel}
            className="flex-1 py-2 text-[11px] font-medium text-gray-600 bg-gray-100 dark:bg-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 transition-colors">
            Cancel
          </button>
          <button onClick={onConfirm}
            className={`flex-1 py-2 text-[11px] font-medium text-white rounded-lg transition-colors ${
              isPositive ? 'bg-gray-900 hover:bg-gray-800' : 'bg-red-600 hover:bg-red-700'
            }`}>
            {label}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};
const SellerRow = ({ seller, index, onApprove, onReject, onSuspend, onReactivate, onViewDetails, onEditStore, onSaveCommission }) => {
  const status = seller.verification_status || 'pending';
  const hasCustomRate = seller.commission_rate !== null && seller.commission_rate !== undefined && seller.commission_rate !== '';
  const [editingRate, setEditingRate] = React.useState(false);
  const [rateVal, setRateVal] = React.useState(hasCustomRate ? String(Number(seller.commission_rate)) : '');
  const [savingRate, setSavingRate] = React.useState(false);

  React.useEffect(() => {
    setRateVal(hasCustomRate ? String(Number(seller.commission_rate)) : '');
  }, [seller.commission_rate, hasCustomRate]);

  const submitRate = async (valToSave) => {
    setSavingRate(true);
    const ok = await onSaveCommission(valToSave);
    setSavingRate(false);
    if (ok) setEditingRate(false);
  };

  return (
    <motion.tr initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: index * 0.03 }}
      className="border-b border-gray-50 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
      <td className="py-2.5 px-4">
        <button onClick={onViewDetails} className="flex items-center gap-2.5 hover:underline text-left">
          <div className="w-7 h-7 rounded-lg bg-gray-200 dark:bg-gray-700 flex items-center justify-center text-[10px] font-semibold text-gray-600 dark:text-gray-300 shrink-0">
            {seller.store_name?.charAt(0).toUpperCase() || 'S'}
          </div>
          <p className="text-[11px] font-medium text-gray-900 dark:text-white">{seller.store_name || 'Unnamed'}</p>
        </button>
      </td>
      <td className="py-2.5 px-4">
        <p className="text-[11px] font-medium text-gray-700 dark:text-gray-300">{seller.username}</p>
        <p className="text-[10px] text-gray-400">{seller.user_email}</p>
      </td>
      <td className="py-2.5 px-4 text-[10px] text-gray-500 font-mono">{seller.tax_id || 'N/A'}</td>
      <td className="py-2.5 px-4">
        {editingRate ? (
          <div className="flex items-center gap-1">
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={rateVal}
              onChange={(e) => setRateVal(e.target.value)}
              placeholder="%"
              className="w-16 px-2 py-1 text-[11px] font-bold rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#1B6B6B]"
            />
            <button
              type="button"
              disabled={savingRate}
              onClick={() => submitRate(rateVal)}
              className="px-2 py-1 rounded-md bg-[#0B353B] text-white text-[10px] font-bold hover:bg-[#135562] disabled:opacity-50"
            >
              Save
            </button>
            {hasCustomRate && (
              <button
                type="button"
                disabled={savingRate}
                onClick={() => submitRate(null)}
                title="Reset to global default"
                className="px-1.5 py-1 rounded-md bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-[10px] font-semibold hover:bg-gray-200"
              >
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditingRate(false)}
              className="px-1 py-1 text-[10px] text-gray-400 hover:text-gray-600 font-bold"
            >
              ✕
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setEditingRate(true)}
            title="Click to set custom platform commission for this seller"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold transition-colors ${
              hasCustomRate
                ? 'bg-[#EAF5F5] text-[#135562] ring-1 ring-[#CBEBE8] hover:bg-[#d8eeee]'
                : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200'
            }`}
          >
            {hasCustomRate ? `Custom: ${Number(seller.commission_rate)}%` : 'Global'}
            <span className="opacity-60">✎</span>
          </button>
        )}
      </td>
      <td className="py-2.5 px-4 text-[10px] text-gray-500">{new Date(seller.created_at).toLocaleDateString()}</td>
      <td className="py-2.5 px-4">
        <span className={`inline-flex items-center gap-1 text-[10px] font-medium capitalize ${
          status === 'approved' ? 'text-emerald-600' : status === 'rejected' ? 'text-red-500' : status === 'suspended' ? 'text-gray-500' : 'text-amber-600'
        }`}>
          <span className={`w-1.5 h-1.5 rounded-full ${
            status === 'approved' ? 'bg-emerald-400' : status === 'rejected' ? 'bg-red-400' : status === 'suspended' ? 'bg-gray-400' : 'bg-amber-400'
          }`} /> {status}
        </span>
      </td>
      <td className="py-2.5 px-4">
        <div className="flex gap-1">
          <button onClick={onViewDetails} className="px-2 py-1 text-[10px] font-medium text-gray-700 bg-gray-100 rounded-md hover:bg-gray-200 transition-colors">View</button>
          <button onClick={onEditStore} className="px-2 py-1 text-[10px] font-medium text-orange-700 bg-orange-50 rounded-md hover:bg-orange-100 transition-colors">Edit Store</button>
          {status === 'pending' && (
            <>
              <button onClick={onApprove} className="px-2 py-1 text-[10px] font-medium text-emerald-700 bg-emerald-50 rounded-md hover:bg-emerald-100 transition-colors">Approve</button>
              <button onClick={onReject} className="px-2 py-1 text-[10px] font-medium text-red-600 bg-red-50 rounded-md hover:bg-red-100 transition-colors">Reject</button>
            </>
          )}
          {status === 'approved' && (
            <button onClick={onSuspend} className="px-2 py-1 text-[10px] font-medium text-gray-600 bg-gray-100 rounded-md hover:bg-gray-200 transition-colors">Suspend</button>
          )}
          {status === 'suspended' && (
            <button onClick={onReactivate} className="px-2 py-1 text-[10px] font-medium text-emerald-700 bg-emerald-50 rounded-md hover:bg-emerald-100 transition-colors">Reactivate</button>
          )}
        </div>
      </td>
    </motion.tr>
  );
};

const ProductApprovalRow = ({ product, index, onApprove, onReject, onViewDetails }) => {
  const status = product.status || 'pending';
  return (
    <motion.tr initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: index * 0.03 }}
      className="border-b border-gray-50 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
      <td className="py-2.5 px-4">
        <button onClick={onViewDetails} className="flex items-center gap-2.5 hover:underline text-left">
          <img src={product.image} alt={product.name} className="w-8 h-8 rounded-lg object-cover bg-gray-100 dark:bg-gray-700 shrink-0" />
          <p className="text-[11px] font-medium text-gray-900 dark:text-white line-clamp-1 max-w-[220px]">{product.name}</p>
        </button>
      </td>
      <td className="py-2.5 px-4 text-[11px] font-medium text-gray-700 dark:text-gray-300">{product.seller_username}</td>
      <td className="py-2.5 px-4 text-[10px] text-gray-500">{product.category}</td>
      <td className="py-2.5 px-4 text-[11px] font-medium text-gray-700 dark:text-gray-300">₹{product.discount_price || product.price}</td>
      <td className="py-2.5 px-4">
        <span className={`inline-flex items-center gap-1 text-[10px] font-medium capitalize ${
          status === 'approved' ? 'text-emerald-600' : status === 'rejected' ? 'text-red-500' : 'text-amber-600'
        }`}>
          <span className={`w-1.5 h-1.5 rounded-full ${
            status === 'approved' ? 'bg-emerald-400' : status === 'rejected' ? 'bg-red-400' : 'bg-amber-400'
          }`} /> {status}
        </span>
      </td>
      <td className="py-2.5 px-4">
        <div className="flex gap-1">
          <button onClick={onViewDetails} className="px-2 py-1 text-[10px] font-medium text-gray-700 bg-gray-100 rounded-md hover:bg-gray-200 transition-colors">View</button>
          {status === 'pending' && (
            <>
              <button onClick={onApprove} className="px-2 py-1 text-[10px] font-medium text-emerald-700 bg-emerald-50 rounded-md hover:bg-emerald-100 transition-colors">Approve</button>
              <button onClick={onReject} className="px-2 py-1 text-[10px] font-medium text-red-600 bg-red-50 rounded-md hover:bg-red-100 transition-colors">Reject</button>
            </>
          )}
        </div>
      </td>
    </motion.tr>
  );
};

const ProductDetailsModal = ({ product, onClose, onApprove, onReject }) => {
  const status = product?.status || 'pending';
  if (!product) return null;

  const InfoRow = ({ label, value }) => (
    <div className="flex items-start justify-between py-3 border-b border-gray-100 dark:border-gray-700/60 last:border-0 gap-4">
      <span className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide shrink-0 pt-0.5 w-32">
        {label}
      </span>
      <span className="text-sm font-medium text-gray-800 dark:text-gray-100 text-right break-words">
        {value || <span className="text-gray-400 italic font-normal">N/A</span>}
      </span>
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.94, opacity: 0, y: 20 }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-gray-50 dark:bg-gray-900 rounded-3xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-6 py-4 rounded-t-3xl flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <img src={product.image} alt={product.name} className="w-11 h-11 rounded-xl object-cover bg-gray-100 dark:bg-gray-700 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-gray-900 dark:text-white leading-tight truncate">{product.name}</h2>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 flex items-center gap-1.5 capitalize">
                <span className={`w-1.5 h-1.5 rounded-full inline-block ${
                  status === 'approved' ? 'bg-emerald-400' : status === 'rejected' ? 'bg-red-400' : 'bg-orange-400'
                }`} />
                {status} &middot; by {product.seller_username}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors shrink-0">
            <XCircle className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-6 space-y-5">
          {product.images?.length > 0 && (
            <div className="flex gap-2 overflow-x-auto">
              {product.images.map((img, i) => (
                <img key={i} src={img} alt="" className="w-20 h-20 rounded-xl object-cover bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shrink-0" />
              ))}
            </div>
          )}

          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden shadow-sm">
            <div className="px-5 py-1">
              <InfoRow label="Category" value={product.category} />
              <InfoRow label="Brand" value={product.brand} />
              <InfoRow label="Price" value={`₹${product.price}${product.discount_price && product.discount_price !== product.price ? ` (sale ₹${product.discount_price})` : ''}`} />
              <InfoRow label="Stock" value={product.stock} />
              <InfoRow label="Seller" value={product.seller_username} />
              {status === 'rejected' && product.rejection_reason && (
                <InfoRow label="Rejection Reason" value={product.rejection_reason} />
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden shadow-sm">
            <div className="px-5 py-3 bg-blue-50 dark:bg-blue-900/20 border-b border-gray-200 dark:border-gray-700">
              <span className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase tracking-wide">Description</span>
            </div>
            <p className="px-5 py-4 text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line">{product.description}</p>
          </div>
        </div>

        {status === 'pending' && (
          <div className="bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 px-6 py-4 rounded-b-3xl flex items-center justify-between gap-3 shrink-0">
            <button onClick={onClose} className="px-5 py-2 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm font-semibold hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors">
              Close
            </button>
            <div className="flex gap-3">
              <button onClick={onReject} className="px-5 py-2 rounded-xl bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-700 text-sm font-semibold hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors flex items-center gap-1.5">
                <XCircle className="w-4 h-4" /> Reject
              </button>
              <button onClick={onApprove} className="px-5 py-2 rounded-xl bg-green-600 hover:bg-green-700 text-white text-sm font-semibold transition-colors flex items-center gap-1.5 shadow-sm">
                <CheckCircle className="w-4 h-4" /> Approve Product
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};

const AdminSellerPayouts = () => {
  const [payouts, setPayouts] = React.useState([]);
  const [statusFilter, setStatusFilter] = React.useState('pending');
  const [processing, setProcessing] = React.useState(null);
  const [expandedId, setExpandedId] = React.useState(null);
  const [bankRef, setBankRef] = React.useState('');
  const [adminNote, setAdminNote] = React.useState('');

  const fetchPayouts = React.useCallback(() => {
    api.get(`/ecommerce/admin/seller-payouts/${statusFilter ? `?status=${statusFilter}` : ''}`)
      .then(res => setPayouts(res.data?.results || res.data || []))
      .catch(() => setPayouts([]));
  }, [statusFilter]);

  React.useEffect(() => { fetchPayouts(); }, [fetchPayouts]);

  const processAction = async (id, action) => {
    try {
      await api.post(`/ecommerce/admin/seller-payouts/${id}/process/`, {
        action,
        bank_reference: bankRef,
        admin_note: adminNote || (action === 'reject' ? 'Rejected by admin' : ''),
      });
      toast.success(`Payout ${action === 'complete' ? 'completed' : 'rejected'}`);
      setProcessing(null); setBankRef(''); setAdminNote('');
      fetchPayouts();
    } catch (err) { toast.error(err.response?.data?.error || 'Failed'); }
  };

  const copyField = (val, label) => {
    if (!val) return;
    navigator.clipboard?.writeText(String(val));
    toast.success(`${label} copied`);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        {['pending', 'processing', 'completed', 'rejected', ''].map(s => (
          <button key={s} onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition-colors ${statusFilter === s ? 'bg-[#0B353B] text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200'}`}>
            {s || 'All'}
          </button>
        ))}
      </div>
      {payouts.length === 0 ? (
        <p className="text-sm text-gray-500 text-center py-8">No payouts found.</p>
      ) : (
        <div className="space-y-3">
          {payouts.map(p => {
            const elig = p.eligibility;
            const sd = p.seller_details;
            const isExpanded = expandedId === p.id || processing === p.id;
            return (
              <div key={p.id} className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-[#0C2538] dark:text-white text-base">
                      ₹{parseFloat(p.amount).toLocaleString('en-IN')}
                    </span>
                    <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                      {sd?.store_name ? `${sd.store_name} (${p.seller_username})` : p.seller_username}
                    </span>
                    <span className="text-[11px] text-gray-400">
                      {new Date(p.requested_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {elig && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        elig.is_eligible
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                      }`}>
                        {elig.is_eligible ? '✓ Eligible' : '⚠ Check Eligibility'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      p.status === 'completed' ? 'bg-emerald-100 text-emerald-700' :
                      p.status === 'rejected' ? 'bg-rose-100 text-rose-700' :
                      p.status === 'processing' ? 'bg-sky-100 text-sky-700' :
                      'bg-amber-100 text-amber-700'
                    }`}>{p.status}</span>
                    <button
                      type="button"
                      onClick={() => setExpandedId(expandedId === p.id ? null : p.id)}
                      className="text-[11px] font-bold text-[#1B6B6B] hover:underline px-2 py-1 rounded-lg bg-[#EAF5F5] dark:bg-teal-950/40"
                    >
                      {isExpanded ? 'Hide Details' : 'Verify Details'}
                    </button>
                    {p.status === 'pending' && processing !== p.id && (
                      <button
                        type="button"
                        onClick={() => { setProcessing(p.id); setExpandedId(p.id); }}
                        className="text-[11px] font-bold text-white bg-[#F26B3A] hover:bg-[#E05A2B] px-3 py-1 rounded-lg transition-colors"
                      >
                        Process
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable Verification & Bank Details Panel */}
                {isExpanded && (
                  <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    {/* Left: Seller KYC & Bank Details */}
                    <div className="rounded-xl bg-slate-50 dark:bg-gray-900/50 border border-slate-200/70 dark:border-gray-700 p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">Seller Bank &amp; KYC</h4>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${
                          sd?.verification_status === 'approved' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                        }`}>
                          KYC: {sd?.verification_status || 'Not found'}
                        </span>
                      </div>
                      {sd ? (
                        <div className="space-y-1.5 pt-1">
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Store / Email</span>
                            <span className="font-semibold text-[#0C2538] dark:text-white text-right">{sd.store_name} · {p.seller_email || p.seller_username}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Bank Name</span>
                            <span className="font-semibold text-[#0C2538] dark:text-white">{sd.bank_name || '—'}</span>
                          </div>
                          <div className="flex justify-between gap-2 items-center">
                            <span className="text-slate-500">Account Number</span>
                            <button
                              type="button"
                              onClick={() => copyField(sd.bank_account_number, 'Account number')}
                              className="font-mono font-bold text-[#135562] dark:text-teal-300 hover:underline"
                              title="Click to copy"
                            >
                              {sd.bank_account_number || '—'}
                            </button>
                          </div>
                          <div className="flex justify-between gap-2 items-center">
                            <span className="text-slate-500">IFSC Code</span>
                            <button
                              type="button"
                              onClick={() => copyField(sd.bank_ifsc, 'IFSC code')}
                              className="font-mono font-bold text-[#135562] dark:text-teal-300 hover:underline"
                              title="Click to copy"
                            >
                              {sd.bank_ifsc || '—'}
                            </button>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Tax ID (GSTIN/PAN)</span>
                            <span className="font-mono font-semibold text-slate-700 dark:text-gray-300">{sd.tax_id || '—'}</span>
                          </div>
                        </div>
                      ) : (
                        <p className="text-rose-600 font-medium">Seller profile / bank details not found.</p>
                      )}
                    </div>

                    {/* Right: Eligibility & Earnings Verification */}
                    <div className="rounded-xl bg-slate-50 dark:bg-gray-900/50 border border-slate-200/70 dark:border-gray-700 p-3.5 space-y-2">
                      <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">Eligibility &amp; Balance Check</h4>
                      {elig ? (
                        <div className="space-y-1.5 pt-1">
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Delivered &amp; Paid Orders</span>
                            <span className="font-bold text-[#0C2538] dark:text-white">{elig.delivered_orders_count} orders (₹{Number(elig.total_revenue).toLocaleString('en-IN')})</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Platform Commission ({elig.commission_rate}%)</span>
                            <span className="font-semibold text-rose-600">-₹{Number(elig.platform_fee).toLocaleString('en-IN')}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Net Seller Earnings</span>
                            <span className="font-bold text-[#0C2538] dark:text-white">₹{Number(elig.net_earnings).toLocaleString('en-IN')}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Already Paid / Other Pending</span>
                            <span className="font-semibold text-slate-600 dark:text-gray-300">
                              ₹{Number(elig.completed_payouts).toLocaleString('en-IN')} / ₹{Number(elig.other_pending_payouts).toLocaleString('en-IN')}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-gray-700">
                            <span className="font-bold text-[#0C2538] dark:text-white">Eligible Balance</span>
                            <span className={`font-extrabold ${elig.balance_ok ? 'text-emerald-600' : 'text-rose-600'}`}>
                              ₹{Number(elig.eligible_balance).toLocaleString('en-IN')}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Remaining After This Payout</span>
                            <span className="font-bold text-[#1B6B6B]">₹{Number(elig.remaining_after).toLocaleString('en-IN')}</span>
                          </div>
                          {elig.issues?.length > 0 && (
                            <div className="mt-2 p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                              {elig.issues.join(' · ')}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-slate-400">Eligibility summary unavailable.</p>
                      )}
                    </div>
                  </div>
                )}

                {processing === p.id && (
                  <div className="mt-3 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center border-t border-gray-100 dark:border-gray-700 pt-3">
                    <input
                      type="text"
                      value={bankRef}
                      onChange={(e) => setBankRef(e.target.value)}
                      placeholder="Bank reference / UTR number"
                      className="flex-1 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg py-1.5 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/25 dark:text-white"
                    />
                    <input
                      type="text"
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                      placeholder="Optional note (e.g. reason if rejecting)"
                      className="flex-1 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg py-1.5 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B6B6B]/25 dark:text-white"
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => processAction(p.id, 'complete')}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3.5 py-1.5 rounded-lg transition-colors"
                      >
                        Mark Completed
                      </button>
                      <button
                        type="button"
                        onClick={() => processAction(p.id, 'reject')}
                        className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold px-3.5 py-1.5 rounded-lg transition-colors"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => { setProcessing(null); setBankRef(''); setAdminNote(''); }}
                        className="text-xs text-gray-400 hover:text-gray-600 font-bold px-2 py-1.5"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {(p.bank_reference || p.admin_note) && (
                  <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-gray-500">
                    {p.bank_reference && <span>UTR / Ref: <strong className="text-gray-700 dark:text-gray-300">{p.bank_reference}</strong></span>}
                    {p.admin_note && <span>Note: {p.admin_note}</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const SellerDetailsModal = ({ seller, onClose, onApprove, onReject }) => {
  const [auditLogs, setAuditLogs] = React.useState([]);
  const status = seller?.verification_status || 'pending';
  const statusDot = status === 'approved' ? 'bg-emerald-400' : status === 'rejected' ? 'bg-red-400' : status === 'suspended' ? 'bg-gray-400' : 'bg-orange-400';
  const statusLabel = status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : status === 'suspended' ? 'Suspended' : 'Pending Approval';

  React.useEffect(() => {
    if (seller?.user) {
      api.get(`/auth/admin/seller-audit/${seller.user}/`)
        .then(res => setAuditLogs(res.data || []))
        .catch(() => setAuditLogs([]));
    }
  }, [seller?.user]);

  if (!seller) return null;

  const InfoRow = ({ label, value, mono = false }) => (
    <div className="flex items-start justify-between py-3 border-b border-gray-100 dark:border-gray-700/60 last:border-0 gap-4">
      <span className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide shrink-0 pt-0.5 w-36">
        {label}
      </span>
      <span className={`text-sm font-medium text-gray-800 dark:text-gray-100 text-right break-all ${mono ? 'font-mono' : ''}`}>
        {value || <span className="text-gray-400 italic font-normal">N/A</span>}
      </span>
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.94, opacity: 0, y: 20 }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-gray-50 dark:bg-gray-900 rounded-3xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Sticky Header */}
        <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-6 py-4 rounded-t-3xl flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center text-white text-lg font-black shadow-md select-none">
              {seller.store_name?.charAt(0).toUpperCase() || 'S'}
            </div>
            <div>
              <h2 className="text-base font-extrabold text-gray-900 dark:text-white leading-tight">
                {seller.store_name}
              </h2>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 flex items-center gap-1.5">
                <span className={`w-1.5 h-1.5 rounded-full inline-block ${statusDot}`} />
                {statusLabel} &middot; Seller Verification
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
          >
            <XCircle className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto flex-1 p-6 space-y-5">

          {/* Business + Banking 2-col */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

            {/* Business Information */}
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden shadow-sm">
              <div className="flex items-center gap-2.5 px-5 py-3 bg-violet-50 dark:bg-violet-900/20 border-b border-gray-200 dark:border-gray-700">
                <Store className="w-4 h-4 text-violet-500" />
                <span className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase tracking-wide">Business Information</span>
              </div>
              <div className="px-5 py-1">
                <InfoRow label="Store Name" value={seller.store_name} />
                <InfoRow label="Registration No." value={seller.business_registration_number || seller.tax_id} mono />
                <InfoRow label="Address" value={seller.business_address || seller.company_address} />
                <InfoRow label="Associated User" value={seller.username ? `${seller.username} (${seller.user_email})` : seller.user_email} />
              </div>
            </div>

            {/* Banking Information */}
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden shadow-sm">
              <div className="flex items-center gap-2.5 px-5 py-3 bg-emerald-50 dark:bg-emerald-900/20 border-b border-gray-200 dark:border-gray-700">
                <DollarSign className="w-4 h-4 text-emerald-500" />
                <span className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase tracking-wide">Banking Information</span>
              </div>
              <div className="px-5 py-1">
                <InfoRow label="Bank Name" value={seller.bank_name} />
                <InfoRow label="Account No." value={seller.bank_account_number} mono />
                <InfoRow label="IFSC / Routing" value={seller.bank_ifsc} mono />
              </div>
            </div>
          </div>

          {/* Verification Documents */}
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden shadow-sm">
            <div className="flex items-center gap-2.5 px-5 py-3 bg-blue-50 dark:bg-blue-900/20 border-b border-gray-200 dark:border-gray-700">
              <Shield className="w-4 h-4 text-blue-500" />
              <span className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase tracking-wide">Verification Documents</span>
            </div>
            <div className="p-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  { label: 'KYC / Tax Document', src: seller.kyc_document_url || seller.kyc_document },
                  { label: 'Bank Details Document', src: seller.bank_document_url || seller.bank_document },
                ].map(({ label, src }) => {
                  const isPdf = src && (src.endsWith('.pdf') || src.startsWith('data:application/pdf'));
                  return (
                    <div key={label} className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                      <div className="bg-gray-50 dark:bg-gray-900/60 px-3.5 py-2.5 border-b border-gray-200 dark:border-gray-700">
                        <p className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase tracking-wide">{label}</p>
                      </div>
                      {src ? (
                        isPdf ? (
                          <div className="w-full h-44 flex flex-col items-center justify-center gap-3 bg-gray-50 dark:bg-gray-800">
                            <div className="w-12 h-12 bg-red-50 dark:bg-red-900/20 rounded-xl flex items-center justify-center">
                              <svg className="w-6 h-6 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                              </svg>
                            </div>
                            <p className="text-xs text-gray-500 dark:text-gray-400 font-semibold">PDF Document</p>
                            <a href={src} target="_blank" rel="noopener noreferrer"
                              className="bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold px-4 py-1.5 rounded-lg transition-colors">
                              Open &amp; View
                            </a>
                          </div>
                        ) : (
                          <a href={src} target="_blank" rel="noopener noreferrer" title="Open full-size in a new tab"
                            className="group relative block w-full h-44 bg-gray-100 dark:bg-gray-800 overflow-hidden cursor-zoom-in">
                            <img src={src} alt={label} className="w-full h-full object-contain" />
                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                              <span className="opacity-0 group-hover:opacity-100 transition-opacity bg-violet-600 text-white text-xs font-bold px-4 py-1.5 rounded-lg">
                                Open &amp; View
                              </span>
                            </div>
                          </a>
                        )
                      ) : (
                        <div className="w-full h-44 bg-gray-50 dark:bg-gray-800 flex flex-col items-center justify-center gap-2">
                          <Shield className="w-7 h-7 text-gray-300 dark:text-gray-600" />
                          <p className="text-xs text-gray-400 dark:text-gray-500 font-medium">No document uploaded</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Audit Log */}
          {auditLogs.length > 0 && (
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden shadow-sm">
              <div className="flex items-center gap-2.5 px-5 py-3 bg-gray-50 dark:bg-gray-700/40 border-b border-gray-200 dark:border-gray-700">
                <Activity className="w-4 h-4 text-gray-500" />
                <span className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase tracking-wide">Approval History</span>
              </div>
              <div className="px-5 py-3 space-y-0 max-h-40 overflow-y-auto">
                {auditLogs.map((log) => (
                  <div key={log.id} className="flex items-center gap-3 py-2.5 border-b border-gray-100 dark:border-gray-700/60 last:border-0 text-xs">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${log.action === 'approved' ? 'bg-green-500' : log.action === 'rejected' ? 'bg-red-500' : 'bg-yellow-500'}`} />
                    <span className="font-bold text-gray-800 dark:text-gray-200 capitalize">{log.action}</span>
                    <span className="text-gray-400 dark:text-gray-500">by {log.admin_username || 'System'}</span>
                    {log.reason && <span className="text-gray-400 truncate">&#8212; {log.reason}</span>}
                    <span className="ml-auto text-gray-400 dark:text-gray-500 shrink-0 font-medium">
                      {new Date(log.timestamp).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 px-6 py-4 rounded-b-3xl flex items-center justify-between gap-3 shrink-0">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm font-semibold hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
          >
            Close
          </button>
          {status === 'pending' && (
            <div className="flex gap-3">
              <button
                onClick={() => onReject(seller)}
                className="px-5 py-2 rounded-xl bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-700 text-sm font-semibold hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors flex items-center gap-1.5"
              >
                <XCircle className="w-4 h-4" /> Reject
              </button>
              <button
                onClick={() => onApprove(seller)}
                className="px-5 py-2 rounded-xl bg-green-600 hover:bg-green-700 text-white text-sm font-semibold transition-colors flex items-center gap-1.5 shadow-sm"
              >
                <CheckCircle className="w-4 h-4" /> Approve Seller
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default AdminDashboard;
