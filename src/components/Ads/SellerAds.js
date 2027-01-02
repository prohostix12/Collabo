import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Megaphone, Wallet, MousePointerClick, Eye, Percent, Plus, Pause, Play, Square, X, Receipt, Clock, Info, Search, ChevronDown } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { COMPANY_ADDRESS_ONE_LINE } from '../../utils/company';
import DatePicker, { todayStr } from './DatePicker';

const STATUS = {
  pending: ['Pending approval', 'bg-amber-50 text-amber-700 border-amber-200'],
  active: ['Running', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
  paused: ['Paused', 'bg-slate-100 text-slate-600 border-slate-200'],
  rejected: ['Rejected', 'bg-rose-50 text-rose-700 border-rose-200'],
  exhausted: ['Out of credits', 'bg-orange-50 text-orange-700 border-orange-200'],
  ended: ['Ended', 'bg-slate-100 text-slate-500 border-slate-200'],
};
const Badge = ({ status }) => {
  const [label, cls] = STATUS[status] || [status, 'bg-slate-100 text-slate-600 border-slate-200'];
  return <span className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${cls}`}>{label}</span>;
};
const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
const errMsg = (e, fallback) => e?.response?.data?.error || e?.response?.data?.detail
  || (e?.response?.data && Object.values(e.response.data).flat().join(' ')) || fallback;

const Kpi = ({ icon: Icon, label, value, sub, tone = 'text-[#1B6B6B]' }) => (
  <div className="bg-white dark:bg-gray-800 border border-slate-200/70 dark:border-gray-700 rounded-xl p-3.5">
    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-400"><Icon className={`w-3.5 h-3.5 ${tone}`} />{label}</div>
    <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">{value}</div>
    {sub && <div className="text-[10px] text-slate-400 mt-0.5">{sub}</div>}
  </div>
);

const Bars = ({ title, rows, empty = 'No data yet' }) => {
  const max = Math.max(1, ...rows.map(r => r.clicks));
  return (
    <div className="bg-white dark:bg-gray-800 border border-slate-200/70 dark:border-gray-700 rounded-xl p-3.5">
      <h4 className="text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-2">{title}</h4>
      {rows.length === 0 ? <p className="text-[11px] text-slate-400">{empty}</p> : rows.map(r => (
        <div key={r.label} className="mb-1.5">
          <div className="flex justify-between text-[10px] text-slate-500"><span className="capitalize">{r.label}</span><span className="font-bold">{fmt(r.clicks)}</span></div>
          <div className="h-1.5 bg-slate-100 dark:bg-gray-700 rounded-full"><div className="h-1.5 rounded-full bg-[#F26B3A]" style={{ width: `${(r.clicks / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
};

const loadRazorpay = () => new Promise((resolve) => {
  if (window.Razorpay) return resolve(true);
  const s = document.createElement('script');
  s.src = 'https://checkout.razorpay.com/v1/checkout.js';
  s.onload = () => resolve(true);
  s.onerror = () => resolve(false);
  document.body.appendChild(s);
});

const printInvoice = (p, storeName) => {
  const w = window.open('', '_blank', 'width=720,height=900');
  if (!w) return;
  w.document.write(`<html><head><title>${p.invoice_number}</title><style>body{font-family:Arial,sans-serif;padding:32px;color:#0f172a}h1{font-size:20px}table{width:100%;border-collapse:collapse;margin-top:18px}td,th{padding:8px;border-bottom:1px solid #e2e8f0;text-align:left;font-size:13px}.r{text-align:right}.tot td{font-weight:700;border-top:2px solid #0f172a}</style></head><body>
    <h1>Collabo — Tax Invoice (Advertising Credits)</h1>
    <p style="font-size:12px;color:#334155"><b>From:</b> ${COMPANY_ADDRESS_ONE_LINE}</p>
    <p>Invoice no: <b>${p.invoice_number}</b><br/>Date: ${new Date(p.paid_at).toLocaleDateString('en-IN')}<br/>Billed to: ${storeName || 'Seller'}<br/>Payment id: ${p.razorpay_payment_id || '-'}</p>
    <table><tr><th>Description</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr>
    <tr><td>Advertising credits</td><td class="r">${fmt(p.credits)}</td><td class="r">₹${p.price_per_credit}</td><td class="r">₹${p.subtotal}</td></tr>
    <tr><td>GST @ ${p.gst_percent}%</td><td></td><td></td><td class="r">₹${p.gst_amount}</td></tr>
    <tr class="tot"><td>Total paid</td><td></td><td></td><td class="r">₹${p.total_amount}</td></tr></table>
    <p style="margin-top:24px;font-size:11px;color:#64748b">Credits are valid for a limited period from the date of purchase. This is a system generated invoice.</p>
    <script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
};


// Searchable product picker: sellers can have hundreds of products, so this
// searches on the server as they type and shows image, price and stock.
const ProductPicker = ({ sellerId, blockedIds, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hi, setHi] = useState(0);
  const boxRef = React.useRef(null);

  useEffect(() => {
    const onDoc = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => {
    if (!open || !sellerId) return undefined;
    setLoading(true);
    const t = setTimeout(() => {
      api.get('/ecommerce/products/', { params: { seller: sellerId, search: q.trim() || undefined, page_size: 100 } })
        .then(res => {
          const list = Array.isArray(res.data) ? res.data : (res.data.results || []);
          setItems(list.filter(p => p.status === 'approved' && p.is_active !== false && p.stock > 0 && !blockedIds.has(p.id)));
          setHi(0);
        })
        .catch(() => setItems([]))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(t);
  }, [open, q, sellerId, blockedIds]);

  const pick = (p) => { onChange(p); setOpen(false); setQ(''); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[hi]) pick(items[hi]); }
    else if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div ref={boxRef} className="relative">
      {value && !open ? (
        <div className="flex items-center gap-2 border border-slate-200 rounded-lg px-2.5 py-2 bg-white dark:bg-gray-900">
          <img src={value.image} alt="" className="w-9 h-9 rounded object-cover bg-slate-100 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 line-clamp-2 normal-case">{value.name}</div>
            <div className="text-[10px] text-slate-400 normal-case">{value.category} · ₹{Number(value.discount_price || value.price).toLocaleString('en-IN')} · {value.stock} in stock</div>
          </div>
          <button type="button" onClick={() => setOpen(true)} className="text-[10px] font-bold text-[#F26B3A] normal-case">Change</button>
        </div>
      ) : (
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            autoFocus={open}
            value={q}
            onFocus={() => setOpen(true)}
            onChange={e => { setQ(e.target.value); setOpen(true); }}
            onKeyDown={onKey}
            placeholder="Search your products by name or category…"
            className="w-full border border-slate-200 rounded-lg pl-8 pr-8 py-2 text-xs normal-case bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400"
          />
          <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        </div>
      )}
      {open && (
        <div className="absolute z-20 mt-1 w-full max-h-72 overflow-y-auto bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-lg shadow-lg">
          {loading && <div className="p-3 text-[11px] text-slate-400 normal-case">Searching…</div>}
          {!loading && items.length === 0 && (
            <div className="p-3 text-[11px] text-slate-400 normal-case">
              {q ? `No promotable product matches “${q}”.` : 'No promotable products found.'}
              <div className="text-[10px] mt-1">Only approved, in-stock products that don't already have a live ad can be promoted.</div>
            </div>
          )}
          {!loading && items.map((p, i) => (
            <button
              type="button" key={p.id} onMouseEnter={() => setHi(i)} onClick={() => pick(p)}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-left normal-case ${i === hi ? 'bg-orange-50 dark:bg-gray-700' : ''}`}
            >
              <img src={p.image} alt="" className="w-9 h-9 rounded object-cover bg-slate-100 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 line-clamp-2">{p.name}</div>
                <div className="text-[10px] text-slate-400">{p.category} · ₹{Number(p.discount_price || p.price).toLocaleString('en-IN')} · {p.stock} in stock</div>
              </div>
            </button>
          ))}
          {!loading && items.length >= 1 && <div className="px-3 py-1.5 text-[10px] text-slate-400 border-t border-slate-100 normal-case">Type to narrow the list · ↑ ↓ to move · Enter to choose</div>}
        </div>
      )}
    </div>
  );
};

const SellerAds = ({ sellerId, storeName = '' }) => {
  const [tab, setTab] = useState('campaigns');
  const [config, setConfig] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState(null);
  const [days, setDays] = useState(30);
  const [reportCampaign, setReportCampaign] = useState('');
  const [purchases, setPurchases] = useState([]);
  const [showNew, setShowNew] = useState(false);
  const [newForm, setNewForm] = useState({ product: '', daily_budget_credits: '', start_date: '', end_date: '' });
  const [pickedProduct, setPickedProduct] = useState(null);
  const [saving, setSaving] = useState(false);
  const [showBuy, setShowBuy] = useState(false);
  const [buyCredits, setBuyCredits] = useState(5000);
  const [quote, setQuote] = useState(null);
  const [paying, setPaying] = useState(false);

  const loadCore = useCallback(async () => {
    try {
      const [c, w, cfg] = await Promise.all([api.get('/ads/campaigns/'), api.get('/ads/wallet/'), api.get('/ads/config/')]);
      setCampaigns(c.data.results || c.data);
      setWallet(w.data);
      setConfig(cfg.data);
    } catch (e) {
      toast.error(errMsg(e, 'Could not load your ads'));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { loadCore(); }, [loadCore]);
  useEffect(() => {
    if (tab !== 'report') return;
    api.get('/ads/report/', { params: { days, campaign: reportCampaign || undefined } })
      .then(r => setReport(r.data)).catch(e => toast.error(errMsg(e, 'Could not load the report')));
  }, [tab, days, reportCampaign]);
  useEffect(() => {
    if (tab === 'billing') api.get('/ads/purchases/').then(r => setPurchases(r.data)).catch(() => {});
  }, [tab]);
  useEffect(() => {
    if (!showBuy || !(buyCredits > 0)) return undefined;
    const t = setTimeout(() => api.get('/ads/purchase/quote/', { params: { credits: buyCredits } }).then(r => setQuote(r.data)).catch(() => setQuote(null)), 250);
    return () => clearTimeout(t);
  }, [showBuy, buyCredits]);

  // Products that already have a live/pending ad can't be given a second one.
  const blockedIds = useMemo(
    () => new Set(campaigns.filter(c => !['rejected', 'ended'].includes(c.status)).map(c => c.product)),
    [campaigns],
  );

  const createCampaign = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { product: Number(newForm.product) };
      if (newForm.daily_budget_credits) payload.daily_budget_credits = Number(newForm.daily_budget_credits);
      if (newForm.start_date) payload.start_date = newForm.start_date;
      if (newForm.end_date) payload.end_date = newForm.end_date;
      const r = await api.post('/ads/campaigns/', payload);
      toast.success(r.data.status === 'pending' ? 'Ad submitted for approval' : 'Your ad is live');
      setShowNew(false);
      setPickedProduct(null);
      setNewForm({ product: '', daily_budget_credits: '', start_date: '', end_date: '' });
      loadCore();
    } catch (err) { toast.error(errMsg(err, 'Could not create the ad')); } finally { setSaving(false); }
  };

  const act = async (c, action) => {
    try { await api.post(`/ads/campaigns/${c.id}/${action}/`); loadCore(); }
    catch (err) { toast.error(errMsg(err, 'Action failed')); }
  };

  const pay = async () => {
    setPaying(true);
    try {
      const { data } = await api.post('/ads/purchase/create/', { credits: Number(buyCredits) });
      const finish = async (resp) => {
        try {
          await api.post('/ads/purchase/verify/', resp);
          toast.success(`${fmt(data.purchase.credits)} credits added`);
          setShowBuy(false); loadCore(); api.get('/ads/purchases/').then(r => setPurchases(r.data)).catch(() => {});
        } catch (err) { toast.error(errMsg(err, 'Payment could not be confirmed. If money was debited, credits will arrive shortly.')); }
        finally { setPaying(false); }
      };
      if (data.is_mock) { await finish({ razorpay_order_id: data.rzp_order_id, razorpay_payment_id: 'pay_mock', razorpay_signature: 'mock_signature' }); return; }
      if (!(await loadRazorpay())) { toast.error('Could not load the payment window'); setPaying(false); return; }
      new window.Razorpay({
        key: data.key_id, amount: data.amount, currency: data.currency, order_id: data.rzp_order_id,
        name: 'Collabo Ads', description: `${fmt(data.purchase.credits)} advertising credits`,
        theme: { color: '#F26B3A' },
        handler: finish,
        modal: { ondismiss: () => setPaying(false) },
      }).open();
    } catch (err) { toast.error(errMsg(err, 'Could not start the payment')); setPaying(false); }
  };

  if (loading) return <div className="flex justify-center py-10"><div className="w-5 h-5 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" /></div>;

  const low = wallet && config && wallet.balance < config.cost_per_click * 20;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2"><Megaphone className="w-4 h-4 text-[#F26B3A]" />Ads</h2>
          <p className="text-[11px] text-slate-500">Promote your products to shoppers. You pay only when someone clicks.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowBuy(true)} className="px-3 py-2 rounded-lg text-[11px] font-bold border border-[#1B6B6B] text-[#1B6B6B] hover:bg-teal-50">Buy credits</button>
          <button onClick={() => setShowNew(true)} className="px-3 py-2 rounded-lg text-[11px] font-bold bg-[#F26B3A] text-white hover:bg-orange-600 flex items-center gap-1"><Plus className="w-3.5 h-3.5" />New ad</button>
        </div>
      </div>

      {config && !config.is_enabled && <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-800">Advertising is temporarily switched off by Collabo. Your ads and credits are safe.</div>}
      {wallet && !wallet.free_granted && config && (
        <div className="p-3 rounded-lg bg-teal-50 border border-teal-200 text-[11px] text-teal-800 flex gap-2"><Info className="w-4 h-4 shrink-0" />
          You'll receive <b>{fmt(config.free_credits)} free credits</b> when your first ad is approved. Each click costs {config.cost_per_click} credits.</div>
      )}
      {low && wallet.free_granted && <div className="p-3 rounded-lg bg-orange-50 border border-orange-200 text-[11px] text-orange-800">Your credits are running low ({fmt(wallet.balance)} left). Buy more so your ads keep running.</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icon={Wallet} label="Credits" value={fmt(wallet?.balance)} sub={config ? `≈ ${fmt(wallet?.clicks_remaining)} clicks at ${config.cost_per_click} each` : ''} />
        <Kpi icon={MousePointerClick} label="Credits spent" value={fmt(wallet?.total_spent)} tone="text-[#F26B3A]" />
        <Kpi icon={Clock} label="Next expiry" value={wallet?.next_expiry ? `${fmt(wallet.next_expiry.credits)}` : '—'}
          sub={wallet?.next_expiry ? `on ${new Date(wallet.next_expiry.expires_at).toLocaleDateString('en-IN')}` : 'No credits expiring'} tone="text-amber-500" />
        <Kpi icon={Receipt} label="Bought / free" value={`${fmt(wallet?.total_purchased)} / ${fmt(wallet?.total_free)}`} tone="text-violet-500" />
      </div>

      <div className="flex gap-1 border-b border-slate-200 dark:border-gray-700">
        {[['campaigns', 'My ads'], ['report', 'Performance'], ['billing', 'Credits & billing']].map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`px-3 py-2 text-[11.5px] font-bold border-b-2 -mb-px ${tab === id ? 'border-[#F26B3A] text-[#F26B3A]' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>{label}</button>
        ))}
      </div>

      {tab === 'campaigns' && (
        <div className="bg-white dark:bg-gray-800 border border-slate-200/70 dark:border-gray-700 rounded-xl overflow-x-auto">
          <table className="w-full text-[11.5px]">
            <thead><tr className="text-left text-[10px] uppercase tracking-wide text-slate-400 bg-slate-50 dark:bg-gray-900/40">
              <th className="p-2.5">Product</th><th className="p-2.5">Status</th><th className="p-2.5 text-right">Impressions</th><th className="p-2.5 text-right">Clicks</th><th className="p-2.5 text-right">CTR</th><th className="p-2.5 text-right">Credits</th><th className="p-2.5" />
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-gray-700">
              {campaigns.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-400">You haven't run any ads yet. Click “New ad” to promote a product.</td></tr>}
              {campaigns.map(c => (
                <tr key={c.id}>
                  <td className="p-2.5"><div className="flex items-center gap-2"><img src={c.product_image} alt="" className="w-8 h-8 rounded object-cover bg-slate-100" /><span className="font-semibold text-slate-700 dark:text-slate-200 line-clamp-1 max-w-[220px]">{c.product_name}</span></div>
                    {c.status === 'rejected' && c.rejection_reason && <p className="text-[10px] text-rose-600 mt-1">Reason: {c.rejection_reason}</p>}</td>
                  <td className="p-2.5"><Badge status={c.status} /></td>
                  <td className="p-2.5 text-right">{fmt(c.impressions)}</td>
                  <td className="p-2.5 text-right font-bold">{fmt(c.clicks)}</td>
                  <td className="p-2.5 text-right">{c.impressions ? `${((c.clicks / c.impressions) * 100).toFixed(1)}%` : '—'}</td>
                  <td className="p-2.5 text-right">{fmt(c.credits_spent)}</td>
                  <td className="p-2.5">
                    <div className="flex justify-end gap-1">
                      {['active', 'exhausted'].includes(c.status) && <button title="Pause" onClick={() => act(c, 'pause')} className="p-1.5 rounded border border-slate-200 hover:bg-slate-50"><Pause className="w-3.5 h-3.5" /></button>}
                      {c.status === 'paused' && <button title="Resume" onClick={() => act(c, 'resume')} className="p-1.5 rounded border border-slate-200 hover:bg-slate-50"><Play className="w-3.5 h-3.5" /></button>}
                      {!['ended', 'rejected'].includes(c.status) && <button title="End ad" onClick={() => window.confirm('End this ad? This cannot be undone.') && act(c, 'end')} className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50"><Square className="w-3.5 h-3.5" /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'report' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <select value={reportCampaign} onChange={e => setReportCampaign(e.target.value)} className="border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] bg-white dark:bg-gray-800">
              <option value="">All ads</option>{campaigns.map(c => <option key={c.id} value={c.id}>{c.product_name}</option>)}
            </select>
            <select value={days} onChange={e => setDays(Number(e.target.value))} className="border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] bg-white dark:bg-gray-800">
              {[7, 30, 90].map(d => <option key={d} value={d}>Last {d} days</option>)}
            </select>
          </div>
          {!report ? <div className="py-8 text-center text-[11px] text-slate-400">Loading…</div> : (<>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Kpi icon={Eye} label="Impressions" value={fmt(report.impressions)} />
              <Kpi icon={MousePointerClick} label="Clicks" value={fmt(report.clicks)} tone="text-[#F26B3A]" />
              <Kpi icon={Percent} label="Click rate" value={`${report.ctr}%`} tone="text-violet-500" />
              <Kpi icon={Wallet} label="Credits spent" value={fmt(report.credits_spent)} />
            </div>
            <div className="bg-white dark:bg-gray-800 border border-slate-200/70 dark:border-gray-700 rounded-xl p-3.5">
              <h4 className="text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-2">Clicks per day</h4>
              <div style={{ width: '100%', height: 190 }}>
                <ResponsiveContainer><BarChart data={report.daily}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={d => d.slice(5)} /><YAxis tick={{ fontSize: 9 }} allowDecimals={false} /><Tooltip /><Bar dataKey="clicks" fill="#F26B3A" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer>
              </div>
            </div>
            <div className="grid md:grid-cols-3 gap-3">
              <Bars title="Who clicked (age group)" rows={report.by_age} empty="Not enough clicks yet to show age groups" />
              <Bars title="Device" rows={report.by_device} />
              <Bars title="Where it was shown" rows={report.by_placement} />
            </div>
            <p className="text-[10px] text-slate-400">Small groups are combined into “other” to protect shopper privacy.</p>
          </>)}
        </div>
      )}

      {tab === 'billing' && (
        <div className="grid lg:grid-cols-2 gap-3">
          <div className="bg-white dark:bg-gray-800 border border-slate-200/70 dark:border-gray-700 rounded-xl overflow-hidden">
            <h4 className="text-[11px] font-bold p-3 border-b border-slate-100 dark:border-gray-700">Credit history</h4>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-gray-700">
              {(wallet?.ledger || []).length === 0 && <p className="p-4 text-[11px] text-slate-400">Nothing yet.</p>}
              {(wallet?.ledger || []).map(l => (
                <div key={l.id} className="flex justify-between items-center px-3 py-2 text-[11px]">
                  <div><div className="font-semibold capitalize text-slate-700 dark:text-slate-200">{l.entry_type.replace('_', ' ')}</div><div className="text-[10px] text-slate-400">{new Date(l.created_at).toLocaleString('en-IN')}{l.note ? ` · ${l.note}` : ''}</div></div>
                  <div className="text-right"><div className={`font-bold ${l.credits > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{l.credits > 0 ? '+' : ''}{fmt(l.credits)}</div><div className="text-[10px] text-slate-400">bal {fmt(l.balance_after)}</div></div>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white dark:bg-gray-800 border border-slate-200/70 dark:border-gray-700 rounded-xl overflow-hidden">
            <h4 className="text-[11px] font-bold p-3 border-b border-slate-100 dark:border-gray-700">Purchases & invoices</h4>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-gray-700">
              {purchases.length === 0 && <p className="p-4 text-[11px] text-slate-400">No purchases yet.</p>}
              {purchases.map(p => (
                <div key={p.id} className="flex justify-between items-center px-3 py-2 text-[11px]">
                  <div><div className="font-semibold text-slate-700 dark:text-slate-200">{fmt(p.credits)} credits · ₹{p.total_amount}</div><div className="text-[10px] text-slate-400">{new Date(p.created_at).toLocaleDateString('en-IN')} · {p.status}{p.invoice_number ? ` · ${p.invoice_number}` : ''}</div></div>
                  {p.status === 'paid' && <button onClick={() => printInvoice(p, storeName)} className="px-2 py-1 rounded border border-slate-200 text-[10px] font-bold hover:bg-slate-50">Invoice</button>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showNew && (
        <div className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={createCampaign} onClick={e => e.stopPropagation()} className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl max-w-md w-full p-5 space-y-3">
            <div className="flex justify-between items-center"><h3 className="text-sm font-extrabold">Create an ad</h3><button type="button" onClick={() => setShowNew(false)}><X className="w-4 h-4" /></button></div>
            <div className="text-[10px] font-bold text-slate-500 uppercase">Product
              <div className="mt-1">
                <ProductPicker
                  sellerId={sellerId} blockedIds={blockedIds} value={pickedProduct}
                  onChange={p => { setPickedProduct(p); setNewForm(f => ({ ...f, product: p.id })); }}
                />
              </div>
            </div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase">Daily budget in credits <span className="font-normal normal-case">(optional)</span>
              <input type="number" min="1" value={newForm.daily_budget_credits} onChange={e => setNewForm({ ...newForm, daily_budget_credits: e.target.value })} className="mt-1 w-full border border-slate-200 rounded-lg px-2.5 py-2 text-xs bg-white dark:bg-gray-900" placeholder="No limit" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Start
                <div className="mt-1"><DatePicker value={newForm.start_date} onChange={v => setNewForm(f => ({ ...f, start_date: v, end_date: f.end_date && v && f.end_date < v ? '' : f.end_date }))} min={todayStr()} placeholder="Today" /></div>
              </div>
              <div className="text-[10px] font-bold text-slate-500 uppercase">End
                <div className="mt-1"><DatePicker value={newForm.end_date} onChange={v => setNewForm(f => ({ ...f, end_date: v }))} min={newForm.start_date || todayStr()} placeholder="No end date" /></div>
              </div>
            </div>
            {config?.require_ad_approval && <p className="text-[10px] text-slate-400">New ads are reviewed by Collabo before they go live.</p>}
            <button disabled={saving || !newForm.product} className="w-full py-2.5 rounded-lg bg-[#F26B3A] text-white text-xs font-bold disabled:opacity-50">{saving ? 'Submitting…' : 'Submit ad'}</button>
          </form>
        </div>
      )}

      {showBuy && (
        <div className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-4">
          <div onClick={e => e.stopPropagation()} className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl max-w-md w-full p-5 space-y-3">
            <div className="flex justify-between items-center"><h3 className="text-sm font-extrabold">Buy ad credits</h3><button onClick={() => !paying && setShowBuy(false)}><X className="w-4 h-4" /></button></div>
            <div className="flex flex-wrap gap-1.5">{[1000, 5000, 10000, 25000, 50000].map(n => (
              <button key={n} onClick={() => setBuyCredits(n)} className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold ${buyCredits === n ? 'border-[#F26B3A] bg-orange-50 text-[#F26B3A]' : 'border-slate-200 text-slate-600'}`}>{fmt(n)}</button>))}</div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase">Credits
              <input type="number" min={config?.min_purchase_credits || 1} value={buyCredits} onChange={e => setBuyCredits(e.target.value)} className="mt-1 w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm bg-white dark:bg-gray-900" /></label>
            {quote && (
              <div className="rounded-lg bg-slate-50 dark:bg-gray-900/40 p-3 text-[11px] space-y-1">
                <div className="flex justify-between"><span>{fmt(quote.credits)} credits</span><span>₹{quote.subtotal}</span></div>
                <div className="flex justify-between text-slate-500"><span>GST {quote.gst_percent}%</span><span>₹{quote.gst_amount}</span></div>
                <div className="flex justify-between font-extrabold text-sm border-t border-slate-200 pt-1.5"><span>Total</span><span>₹{quote.total_amount}</span></div>
                <p className="text-[10px] text-slate-400 pt-1">≈ {fmt(quote.clicks)} clicks. Credits expire {config?.purchased_credit_validity_days} days after purchase.</p>
              </div>
            )}
            {config && Number(buyCredits) < config.min_purchase_credits && <p className="text-[10px] text-rose-600">Minimum purchase is {fmt(config.min_purchase_credits)} credits.</p>}
            <button onClick={pay} disabled={paying || !quote || Number(buyCredits) < (config?.min_purchase_credits || 0)} className="w-full py-2.5 rounded-lg bg-[#1B6B6B] text-white text-xs font-bold disabled:opacity-50">{paying ? 'Processing…' : `Pay ₹${quote?.total_amount || ''}`}</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default SellerAds;
