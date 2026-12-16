import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Edit, Search, ExternalLink } from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// The list is paginated, so walk every page to get all of the vendor's products.
const fetchAllProducts = async (vendorId) => {
  const all = [];
  for (let page = 1; page <= 50; page += 1) {
    const res = await api.get('/ecommerce/products/', { params: { vendor: vendorId, page, page_size: 100 } });
    if (Array.isArray(res.data)) return res.data;
    all.push(...(res.data.results || []));
    if (!res.data.next) break;
  }
  return all;
};

const Stat = ({ label, value }) => (
  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
    <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{value}</p>
  </div>
);

export default function VendorDetail({ vendor, onBack, onEdit, onOpenPolicy }) {
  const [products, setProducts] = useState(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let cancelled = false;
    setProducts(null);
    fetchAllProducts(vendor.id)
      .then((list) => { if (!cancelled) setProducts(list); })
      .catch(() => { if (!cancelled) { setProducts([]); toast.error("Could not load this vendor's products"); } });
    return () => { cancelled = true; };
  }, [vendor.id]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (products || []).filter((p) => !q || `${p.name} ${p.category}`.toLowerCase().includes(q));
  }, [products, query]);

  const list = products || [];
  const count = (v) => (products ? v : '…');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button onClick={onBack} aria-label="Back to vendors" className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700">
            <ArrowLeft className="w-5 h-5 text-slate-600 dark:text-slate-300" />
          </button>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">{vendor.name}</h2>
            <p className="text-sm text-slate-500">{vendor.sell_as_collabo ? 'Buyers see: Sold by CollaboKart' : 'Buyers see the real seller'}</p>
          </div>
        </div>
        <button onClick={() => onEdit(vendor)} className="flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700">
          <Edit className="w-4 h-4" /> Edit vendor
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Products" value={count(list.length)} />
        <Stat label="Live" value={count(list.filter((p) => p.status === 'approved' && p.is_active).length)} />
        <Stat label="Out of stock" value={count(list.filter((p) => Number(p.stock) <= 0).length)} />
        <Stat label="Units sold" value={count(list.reduce((n, p) => n + Number(p.purchase_count || 0), 0))} />
      </div>

      <div className="grid md:grid-cols-3 gap-3">
        {[
          ['Delivery time', vendor.delivery_time],
          ['Delivery charge', money(vendor.delivery_charge)],
          ['Return policy', vendor.return_policy || 'No policy defined'],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">{label}</p>
            <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line">{value}</p>
            {label === 'Return policy' && vendor.return_policy_pdf_name && (
              <button type="button" onClick={() => onOpenPolicy(vendor.id)} className="mt-2 text-xs font-semibold text-emerald-600 hover:underline">
                View PDF: {vendor.return_policy_pdf_name}
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-slate-200 dark:border-slate-700">
          <h3 className="font-bold text-slate-900 dark:text-white">Products from {vendor.name}</h3>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products" className="pl-9 pr-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900 dark:text-white" />
          </div>
        </div>

        {!products ? (
          <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-7 w-7 border-b-2 border-emerald-500" /></div>
        ) : shown.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">{list.length ? 'No products match your search.' : 'No products are linked to this vendor yet.'}</p>
        ) : (
          <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-xs uppercase text-slate-500">
                <tr>
                  {['Product', 'Price', 'Stock', 'Sold', 'Status', ''].map((h) => <th key={h} className="text-left font-semibold px-4 py-2.5">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id} className="border-t border-slate-100 dark:border-slate-700">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-3 min-w-[240px]">
                        {p.image ? <img loading="lazy" src={p.image} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" /> : <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-700 shrink-0" />}
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-white line-clamp-1">{p.name}</p>
                          <p className="text-xs text-slate-500">{p.category}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200 whitespace-nowrap">{money(p.discount_price || p.price)}</td>
                    <td className={`px-4 py-2.5 ${Number(p.stock) <= 0 ? 'text-red-600 font-semibold' : 'text-slate-700 dark:text-slate-200'}`}>{p.stock}</td>
                    <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200">{p.purchase_count || 0}</td>
                    <td className="px-4 py-2.5 capitalize text-slate-600 dark:text-slate-300">{p.is_active ? p.status : 'inactive'}</td>
                    <td className="px-4 py-2.5">
                      <a href={`/?pid=${p.id}`} target="_blank" rel="noreferrer" aria-label={`Open ${p.name}`} className="text-slate-400 hover:text-emerald-600"><ExternalLink className="w-4 h-4" /></a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
