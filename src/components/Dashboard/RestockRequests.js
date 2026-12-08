import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Package, RefreshCw, Send, Users } from 'lucide-react';
import api from '../../services/api';

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

const Stat = ({ icon: Icon, label, value, accent }) => (
  <div className="bg-white dark:bg-gray-800 rounded-xl p-3.5 border border-gray-200 dark:border-gray-700">
    <Icon className={`w-4 h-4 mb-2 ${accent || 'text-gray-400'}`} />
    <p className="text-lg font-bold text-gray-900 dark:text-white">{value}</p>
    <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">{label}</p>
  </div>
);

/**
 * Admin view of "Notify me when back in stock" requests: how many shoppers are
 * waiting for each product. Shoppers are messaged automatically (email +
 * WhatsApp) within ~5 minutes of the product being restocked.
 */
const RestockRequests = () => {
  const [show, setShow] = useState('waiting');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    api.get('/ecommerce/admin/stock-alerts/', { params: { show } })
      .then(r => setData(r.data))
      .catch(() => setError('Could not load restock requests.'))
      .finally(() => setLoading(false));
  }, [show]);

  useEffect(() => { load(); }, [load]);

  const totals = data?.totals || { waiting: 0, notified: 0, products_waiting: 0 };
  const rows = data?.products || [];

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#101A35] dark:text-white">Restock Requests</h2>
          <p className="text-xs text-gray-500">Shoppers who tapped <span className="font-semibold">Notify Me</span> on an out-of-stock product. They get an email and WhatsApp message automatically once it's back in stock.</p>
        </div>
        <button onClick={load} disabled={loading} className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-[11px] font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50">
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Stat icon={Users} label="Shoppers waiting" value={totals.waiting.toLocaleString()} accent="text-[#F26B3A]" />
        <Stat icon={Package} label="Products with waiting shoppers" value={totals.products_waiting.toLocaleString()} />
        <Stat icon={Send} label="Already notified" value={totals.notified.toLocaleString()} accent="text-emerald-500" />
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
        <div className="flex items-center justify-between gap-2 p-3 border-b border-gray-100 dark:border-gray-700">
          <div className="flex items-center gap-1">
            {[['waiting', 'Waiting'], ['all', 'All time']].map(([id, label]) => (
              <button key={id} onClick={() => setShow(id)}
                className={`px-3 py-1.5 rounded-md text-[11px] font-medium transition-colors ${show === id ? 'bg-gray-900 dark:bg-gray-600 text-white' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700'}`}>
                {label}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-gray-500">{rows.length} product{rows.length === 1 ? '' : 's'}</p>
        </div>

        {error ? (
          <p className="p-6 text-center text-xs text-rose-500">{error}</p>
        ) : loading && !data ? (
          <div className="flex justify-center py-10"><div className="w-6 h-6 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin" /></div>
        ) : rows.length === 0 ? (
          <div className="text-center py-12">
            <Bell className="w-10 h-10 text-gray-300 mx-auto mb-3" />
            <p className="text-sm text-gray-500">{show === 'waiting' ? 'Nobody is waiting for a restock right now.' : 'No Notify Me requests yet.'}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-700">
                  {['Product', 'Store', 'Stock', 'Waiting', 'Notified', 'Last request'].map(h => (
                    <th key={h} className="px-4 py-2.5 text-[10px] font-medium text-gray-500 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.product_id} className="border-b border-gray-50 dark:border-gray-700/50 last:border-0">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {r.image
                          ? <img src={r.image} alt="" className="w-9 h-9 rounded-lg object-cover bg-gray-50 shrink-0" />
                          : <div className="w-9 h-9 rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center shrink-0"><Package className="w-4 h-4 text-gray-400" /></div>}
                        <a href={`/?pid=${r.product_id}`} target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-gray-900 dark:text-white hover:underline line-clamp-2 max-w-[280px]">{r.name}</a>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-[11px] text-gray-600 dark:text-gray-300">{r.store || '—'}</td>
                    <td className="px-4 py-2.5">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${r.stock > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'}`}>
                        {r.stock > 0 ? `${r.stock} in stock` : 'Out of stock'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-sm font-bold text-[#F26B3A]">{r.waiting}</td>
                    <td className="px-4 py-2.5 text-[11px] text-gray-600 dark:text-gray-300">{r.notified}</td>
                    <td className="px-4 py-2.5 text-[11px] text-gray-500">{fmtDate(r.last_request)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default RestockRequests;
