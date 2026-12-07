import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Check, X, Pause, BarChart3, Save, RefreshCw, Pencil } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import toast from 'react-hot-toast';
import api from '../../services/api';
import DatePicker from './DatePicker';

const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
const errMsg = (e, fb) => e?.response?.data?.error || e?.response?.data?.detail
  || (e?.response?.data && Object.values(e.response.data).flat().join(' ')) || fb;

const STATUS_CLS = {
  pending: 'bg-amber-50 text-amber-700', active: 'bg-emerald-50 text-emerald-700', paused: 'bg-slate-100 text-slate-600',
  rejected: 'bg-rose-50 text-rose-700', exhausted: 'bg-orange-50 text-orange-700', ended: 'bg-slate-100 text-slate-500',
};
const Pill = ({ s }) => <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold capitalize ${STATUS_CLS[s] || 'bg-slate-100'}`}>{s}</span>;

const Stat = ({ label, value, sub, accent }) => (
  <div className="bg-white border border-gray-200 rounded-xl p-3.5">
    <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{label}</div>
    <div className={`text-xl font-extrabold mt-1 ${accent || 'text-[#101A35]'}`}>{value}</div>
    {sub && <div className="text-[10px] text-gray-400 mt-0.5">{sub}</div>}
  </div>
);

const Bars = ({ title, rows }) => {
  const max = Math.max(1, ...rows.map(r => r.clicks));
  return (
    <div className="border border-gray-200 rounded-xl p-3">
      <h4 className="text-[11px] font-bold text-[#101A35] mb-2">{title}</h4>
      {rows.length === 0 ? <p className="text-[11px] text-gray-400">No data</p> : rows.map(r => (
        <div key={r.label} className="mb-1.5">
          <div className="flex justify-between text-[10px] text-gray-500"><span className="capitalize">{r.label}</span><b>{fmt(r.clicks)}</b></div>
          <div className="h-1.5 bg-gray-100 rounded-full"><div className="h-1.5 rounded-full bg-[#FF8A24]" style={{ width: `${(r.clicks / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
};

const Analytics = ({ campaign, onClose }) => {
  const [days, setDays] = useState(30);
  const [d, setD] = useState(null);
  useEffect(() => {
    setD(null);
    api.get(`/ads/admin/campaigns/${campaign.id}/analytics/`, { params: { days } }).then(r => setD(r.data)).catch(e => toast.error(errMsg(e, 'Could not load analytics')));
  }, [campaign.id, days]);
  return (
    <div className="fixed inset-0 z-[9999] bg-black/50 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl max-w-4xl w-full p-5 space-y-3 my-6" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-start gap-3">
          <div><h3 className="text-sm font-extrabold text-[#101A35]">{campaign.product_name}</h3><p className="text-[11px] text-gray-500">{campaign.seller_name} · <Pill s={campaign.status} /></p></div>
          <div className="flex items-center gap-2">
            <select value={days} onChange={e => setDays(Number(e.target.value))} className="border border-gray-200 rounded-lg px-2 py-1 text-[11px]">{[7, 30, 90, 365].map(n => <option key={n} value={n}>Last {n} days</option>)}</select>
            <button onClick={onClose}><X className="w-4 h-4" /></button>
          </div>
        </div>
        {!d ? <p className="py-10 text-center text-[11px] text-gray-400">Loading…</p> : (<>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            <Stat label="Impressions" value={fmt(d.impressions)} />
            <Stat label="Billable clicks" value={fmt(d.clicks)} accent="text-[#FF8A24]" />
            <Stat label="Raw clicks" value={fmt(d.raw_clicks)} sub="incl. free/filtered" />
            <Stat label="CTR" value={`${d.ctr}%`} />
            <Stat label="Credits spent" value={fmt(d.credits_spent)} />
          </div>
          {Object.keys(d.filtered || {}).length > 0 && (
            <p className="text-[11px] text-gray-500">Not billed: {Object.entries(d.filtered).map(([k, v]) => `${k.replace('_', ' ')} ${v}`).join(' · ')}</p>
          )}
          <div className="border border-gray-200 rounded-xl p-3">
            <h4 className="text-[11px] font-bold text-[#101A35] mb-2">Clicks per day</h4>
            <div style={{ width: '100%', height: 170 }}><ResponsiveContainer><BarChart data={d.daily}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={x => x.slice(5)} /><YAxis tick={{ fontSize: 9 }} allowDecimals={false} /><Tooltip /><Bar dataKey="clicks" fill="#FF8A24" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer></div>
          </div>
          <div className="border border-gray-200 rounded-xl p-3">
            <h4 className="text-[11px] font-bold text-[#101A35] mb-2">Clicks by hour of day</h4>
            <div style={{ width: '100%', height: 130 }}><ResponsiveContainer><BarChart data={d.by_hour}><XAxis dataKey="label" tick={{ fontSize: 8 }} interval={2} /><YAxis tick={{ fontSize: 9 }} allowDecimals={false} /><Tooltip /><Bar dataKey="clicks" fill="#101A35" radius={[2, 2, 0, 0]} /></BarChart></ResponsiveContainer></div>
          </div>
          <div className="grid md:grid-cols-3 gap-3">
            <Bars title="Age group" rows={d.by_age} />
            <Bars title="Device" rows={d.by_device} />
            <Bars title="Placement" rows={d.by_placement} />
            <Bars title="Logged in vs guest" rows={d.by_login} />
            <Bars title="State" rows={d.by_state} />
          </div>
        </>)}
      </div>
    </div>
  );
};

const FIELDS = [
  ['is_enabled', 'Ads system on', 'bool', 'Master switch. When off, nothing is shown or billed.'],
  ['require_ad_approval', 'Require approval for new ads', 'bool', 'Ads wait for an admin before going live.'],
  ['free_credits', 'Free credits (one-time)', 'int', 'Granted when a seller’s first ad is approved.'],
  ['cost_per_click', 'Credits per click', 'int', 'Deducted for each billable click.'],
  ['credit_price', 'Credit price (₹ per credit)', 'dec', 'What a seller pays for one credit before GST.'],
  ['gst_percent', 'GST %', 'dec', 'Confirm the correct rate with your accountant.'],
  ['min_purchase_credits', 'Minimum purchase (credits)', 'int', ''],
  ['free_credit_validity_days', 'Free credits valid (days)', 'int', 'They expire after this many days.'],
  ['purchased_credit_validity_days', 'Purchased credits valid (days)', 'int', 'They expire after this many days.'],
  ['dedupe_window_minutes', 'Repeat-click window (minutes)', 'int', 'The same visitor clicking the same ad again inside this window is free.'],
  ['max_billable_clicks_per_ip_per_hour', 'Max billable clicks per IP per hour', 'int', 'Protects sellers from click farms.'],
  ['min_report_group_size', 'Hide seller report groups smaller than', 'int', 'Privacy: small age/placement groups are merged for sellers.'],
];

// initialTab / initialStatus let the admin Overview deep-link straight to the pending queue.
const AdminAds = ({ initialTab = 'live', initialStatus = '' }) => {
  const [tab, setTab] = useState(initialTab);
  const [ov, setOv] = useState(null);
  const [updated, setUpdated] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [analyticsFor, setAnalyticsFor] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState('');
  const [wallets, setWallets] = useState([]);
  const [purchases, setPurchases] = useState(null);
  const [adjust, setAdjust] = useState(null);
  const [editing, setEditing] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadOverview = useCallback(() => {
    api.get('/ads/admin/overview/').then(r => { setOv(r.data); setUpdated(new Date()); }).catch(() => {});
  }, []);
  const loadCampaigns = useCallback(() => {
    api.get('/ads/admin/campaigns/', { params: { status: statusFilter || undefined } })
      .then(r => setCampaigns(r.data.results || r.data)).catch(e => toast.error(errMsg(e, 'Could not load ads')));
  }, [statusFilter]);

  useEffect(() => { loadOverview(); }, [loadOverview]);
  // Live numbers refresh every 10s, but only while this tab is open and visible.
  useEffect(() => {
    if (tab !== 'live') return undefined;
    const id = setInterval(() => { if (document.visibilityState === 'visible') loadOverview(); }, 10000);
    return () => clearInterval(id);
  }, [tab, loadOverview]);
  useEffect(() => { if (tab === 'campaigns' || tab === 'live') loadCampaigns(); }, [tab, loadCampaigns]);
  useEffect(() => {
    if (tab === 'money') {
      api.get('/ads/admin/wallets/').then(r => setWallets(r.data)).catch(() => {});
      api.get('/ads/admin/purchases/').then(r => setPurchases(r.data)).catch(() => {});
    }
    if (tab === 'settings') api.get('/ads/admin/settings/').then(r => setCfg(r.data)).catch(e => toast.error(errMsg(e, 'Could not load settings')));
  }, [tab]);

  const decide = async (c, action, body = {}) => {
    try { await api.post(`/ads/admin/campaigns/${c.id}/${action}/`, body); toast.success(`Ad ${action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'paused'}`); loadCampaigns(); loadOverview(); }
    catch (e) { toast.error(errMsg(e, 'Action failed')); }
  };
  const saveSettings = async () => {
    setSaving(true);
    try {
      const body = {}; FIELDS.forEach(([k]) => { body[k] = cfg[k]; });
      const r = await api.patch('/ads/admin/settings/', body);
      toast.success('Settings saved');
      setCfg({ ...cfg, ...r.data });
      api.get('/ads/admin/settings/').then(x => setCfg(x.data));
    } catch (e) { toast.error(errMsg(e, 'Could not save settings')); } finally { setSaving(false); }
  };
  const openEdit = async (c) => {
    try { const r = await api.get(`/ads/admin/campaigns/${c.id}/edit/`); setEditing({ ...r.data, campaign: c }); }
    catch (e) { toast.error(errMsg(e, 'Could not open the ad')); }
  };
  const saveEdit = async () => {
    try {
      const { id, status, daily_budget_credits, start_date, end_date, rejection_reason } = editing;
      const r = await api.patch(`/ads/admin/campaigns/${id}/edit/`, {
        status, daily_budget_credits: daily_budget_credits === '' ? null : daily_budget_credits,
        start_date: start_date || null, end_date: end_date || null, rejection_reason: rejection_reason || '',
      });
      toast.success('Ad updated'); setEditing({ ...r.data, campaign: editing.campaign }); loadCampaigns(); loadOverview();
    } catch (e) { toast.error(errMsg(e, 'Could not save')); }
  };
  const doAdjust = async () => {
    try {
      const r = await api.post(`/ads/admin/wallets/${adjust.seller_id}/adjust/`, { credits: Number(adjust.credits), note: adjust.note });
      toast.success(`New balance ${fmt(r.data.balance)}`); setAdjust(null);
      api.get('/ads/admin/wallets/').then(x => setWallets(x.data));
    } catch (e) { toast.error(errMsg(e, 'Adjustment failed')); }
  };

  const pending = campaigns.filter(c => c.status === 'pending');
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div><h2 className="text-lg font-bold text-[#101A35]">Seller Ads</h2><p className="text-xs text-gray-500">Clicks, credits, approvals and revenue for sponsored products.</p></div>
        {ov && <span className="text-[10px] text-gray-400 flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />Live · updated {updated?.toLocaleTimeString()}</span>}
      </div>

      <div className="flex gap-1 border-b border-gray-200">
        {[['live', 'Live'], ['campaigns', `Ads${pending.length ? ` (${pending.length} pending)` : ''}`], ['money', 'Credits & revenue'], ['settings', 'Settings']].map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`px-3 py-2 text-xs font-bold border-b-2 -mb-px ${tab === id ? 'border-[#FF8A24] text-[#FF8A24]' : 'border-transparent text-gray-500'}`}>{label}</button>
        ))}
      </div>

      {tab === 'live' && ov && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Clicks last hour" value={fmt(ov.clicks_last_hour)} accent="text-[#FF8A24]" />
            <Stat label="Clicks today" value={fmt(ov.clicks_today)} sub={`${fmt(ov.raw_clicks_today)} raw`} />
            <Stat label="Clicks total" value={fmt(ov.clicks_total)} sub={`${fmt(ov.raw_clicks_total)} raw`} />
            <Stat label="Impressions today" value={fmt(ov.impressions_today)} />
            <Stat label="Credits spent" value={fmt(ov.credits_spent_total)} />
            <Stat label="Credits outstanding" value={fmt(ov.credits_outstanding)} sub="in seller wallets" />
            <Stat label="Free credits issued" value={fmt(ov.free_credits_issued)} />
            <Stat label="Credits purchased" value={fmt(ov.credits_purchased)} />
          </div>
          <div className="grid md:grid-cols-3 gap-3">
            <div className="border border-gray-200 rounded-xl p-3 bg-white">
              <h4 className="text-[11px] font-bold text-[#101A35] mb-2">Ads by status</h4>
              {Object.keys(ov.campaigns).length === 0 ? <p className="text-[11px] text-gray-400">No ads yet</p> : Object.entries(ov.campaigns).map(([k, v]) => <div key={k} className="flex justify-between text-[11px] py-0.5"><Pill s={k} /><b>{v}</b></div>)}
            </div>
            <div className="border border-gray-200 rounded-xl p-3 bg-white">
              <h4 className="text-[11px] font-bold text-[#101A35] mb-2">Top ads (7 days)</h4>
              {ov.top_ads_7d.length === 0 ? <p className="text-[11px] text-gray-400">No clicks yet</p> : ov.top_ads_7d.map(t => <div key={t.campaign} className="flex justify-between text-[11px] py-0.5"><span className="truncate max-w-[180px]">{t.product}</span><b>{t.clicks}</b></div>)}
            </div>
            <div className="border border-gray-200 rounded-xl p-3 bg-white">
              <h4 className="text-[11px] font-bold text-[#101A35] mb-2">Free / filtered clicks today</h4>
              {Object.keys(ov.filtered_clicks_today).length === 0 ? <p className="text-[11px] text-gray-400">None</p> : Object.entries(ov.filtered_clicks_today).map(([k, v]) => <div key={k} className="flex justify-between text-[11px] py-0.5 capitalize"><span>{k.replace('_', ' ')}</span><b>{v}</b></div>)}
            </div>
          </div>
        </div>
      )}

      {tab === 'campaigns' && (
        <div className="space-y-2">
          <div className="flex gap-2 items-center">
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-1.5 text-xs">
              <option value="">All statuses</option>{Object.keys(STATUS_CLS).map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <button onClick={loadCampaigns} className="p-1.5 border border-gray-200 rounded-lg"><RefreshCw className="w-3.5 h-3.5" /></button>
          </div>
          <div className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-left text-[10px] uppercase text-gray-400 bg-gray-50"><th className="p-2.5">Product</th><th className="p-2.5">Seller</th><th className="p-2.5">Status</th><th className="p-2.5 text-right">Impr.</th><th className="p-2.5 text-right">Clicks</th><th className="p-2.5 text-right">Credits</th><th className="p-2.5" /></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {campaigns.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-gray-400">No ads</td></tr>}
                {campaigns.map(c => (
                  <tr key={c.id}>
                    <td className="p-2.5"><div className="flex items-center gap-2"><img src={c.product_image} alt="" className="w-8 h-8 rounded object-cover bg-gray-100" /><span className="font-semibold max-w-[200px] truncate">{c.product_name}</span></div></td>
                    <td className="p-2.5 text-gray-600">{c.seller_name}</td>
                    <td className="p-2.5"><Pill s={c.status} />{c.rejection_reason && <div className="text-[10px] text-rose-600 mt-0.5">{c.rejection_reason}</div>}</td>
                    <td className="p-2.5 text-right">{fmt(c.impressions)}</td><td className="p-2.5 text-right font-bold">{fmt(c.clicks)}</td><td className="p-2.5 text-right">{fmt(c.credits_spent)}</td>
                    <td className="p-2.5"><div className="flex justify-end gap-1">
                      {['pending', 'rejected'].includes(c.status) && <button title="Approve" onClick={() => decide(c, 'approve')} className="p-1.5 rounded border border-emerald-200 text-emerald-600 hover:bg-emerald-50"><Check className="w-3.5 h-3.5" /></button>}
                      {c.status === 'pending' && <button title="Reject" onClick={() => { setRejecting(c); setReason(''); }} className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50"><X className="w-3.5 h-3.5" /></button>}
                      {['active', 'exhausted'].includes(c.status) && <button title="Pause" onClick={() => decide(c, 'pause')} className="p-1.5 rounded border border-gray-200 hover:bg-gray-50"><Pause className="w-3.5 h-3.5" /></button>}
                      <button title="Edit" onClick={() => openEdit(c)} className="p-1.5 rounded border border-gray-200 hover:bg-gray-50"><Pencil className="w-3.5 h-3.5" /></button>
                      <button title="Analytics" onClick={() => setAnalyticsFor(c)} className="p-1.5 rounded border border-gray-200 hover:bg-gray-50"><BarChart3 className="w-3.5 h-3.5" /></button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'money' && (
        <div className="space-y-3">
          {purchases && <div className="grid grid-cols-3 gap-3"><Stat label="Revenue (excl. GST)" value={`₹${fmt(purchases.revenue_excl_gst)}`} accent="text-emerald-600" /><Stat label="GST collected" value={`₹${fmt(purchases.gst_collected)}`} /><Stat label="Total received" value={`₹${fmt(purchases.total_received)}`} /></div>}
          <div className="grid lg:grid-cols-2 gap-3">
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <h4 className="text-[11px] font-bold p-3 border-b border-gray-100">Seller wallets</h4>
              <div className="max-h-96 overflow-y-auto divide-y divide-gray-100">
                {wallets.length === 0 && <p className="p-4 text-[11px] text-gray-400">No wallets yet</p>}
                {wallets.map(w => (
                  <div key={w.seller_id} className="flex justify-between items-center px-3 py-2 text-[11px]">
                    <div><div className="font-semibold">{w.seller}</div><div className="text-[10px] text-gray-400">free {fmt(w.total_free)} · bought {fmt(w.total_purchased)} · spent {fmt(w.total_spent)} · expired {fmt(w.total_expired)}</div></div>
                    <div className="flex items-center gap-2"><b>{fmt(w.balance)}</b><button onClick={() => setAdjust({ seller_id: w.seller_id, seller: w.seller, credits: '', note: '' })} className="px-2 py-1 border border-gray-200 rounded text-[10px] font-bold hover:bg-gray-50">Adjust</button></div>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <h4 className="text-[11px] font-bold p-3 border-b border-gray-100">Credit purchases</h4>
              <div className="max-h-96 overflow-y-auto divide-y divide-gray-100">
                {!purchases || purchases.results.length === 0 ? <p className="p-4 text-[11px] text-gray-400">No purchases yet</p> : purchases.results.map(p => (
                  <div key={p.id} className="flex justify-between px-3 py-2 text-[11px]"><div><div className="font-semibold">{p.seller}</div><div className="text-[10px] text-gray-400">{new Date(p.created_at).toLocaleString('en-IN')} · {p.invoice_number || p.status}</div></div><div className="text-right"><b>₹{p.total_amount}</b><div className="text-[10px] text-gray-400">{fmt(p.credits)} cr · {p.status}</div></div></div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && cfg && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
          <div className="grid md:grid-cols-2 gap-3">
            {FIELDS.map(([k, label, type, help]) => (
              <label key={k} className="block text-[11px] font-bold text-[#101A35]">{label}
                {type === 'bool' ? (
                  <div className="mt-1"><input type="checkbox" checked={!!cfg[k]} onChange={e => setCfg({ ...cfg, [k]: e.target.checked })} /></div>
                ) : (
                  <input type="number" step={type === 'dec' ? '0.01' : '1'} min="0" value={cfg[k] ?? ''} onChange={e => setCfg({ ...cfg, [k]: e.target.value })} className="mt-1 w-full border border-gray-200 rounded-lg px-2.5 py-2 text-xs font-normal" />
                )}
                {help && <span className="block text-[10px] font-normal text-gray-400 mt-0.5">{help}</span>}
              </label>
            ))}
          </div>
          <button onClick={saveSettings} disabled={saving} className="px-4 py-2 rounded-lg bg-[#101A35] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"><Save className="w-3.5 h-3.5" />{saving ? 'Saving…' : 'Save settings'}</button>
          <p className="text-[10px] text-gray-400">Price changes apply to new clicks and purchases only; past clicks and invoices keep the price they were charged at.</p>
          {cfg.history?.length > 0 && (
            <div className="border-t border-gray-100 pt-3"><h4 className="text-[11px] font-bold mb-1.5 flex items-center gap-1"><Activity className="w-3.5 h-3.5" />Recent changes</h4>
              {cfg.history.map((h, i) => (
                <div key={i} className="text-[10px] text-gray-500 py-0.5">{new Date(h.created_at).toLocaleString('en-IN')} · {h.actor || 'system'} · {Object.entries(h.changes).map(([k, v]) => `${k}: ${v.old} → ${v.new}`).join(', ')}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-5 space-y-3 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center"><h3 className="text-sm font-extrabold">Edit ad</h3><button onClick={() => setEditing(null)}><X className="w-4 h-4" /></button></div>
            <p className="text-[11px] text-gray-500">{editing.campaign.product_name} · {editing.campaign.seller_name}</p>
            <label className="block text-[11px] font-bold">Status
              <select value={editing.status} onChange={e => setEditing({ ...editing, status: e.target.value })} className="mt-1 w-full border border-gray-200 rounded-lg px-2 py-2 text-xs font-normal capitalize">
                {Object.keys(STATUS_CLS).map(s => <option key={s} value={s}>{s}</option>)}</select></label>
            <label className="block text-[11px] font-bold">Daily budget (credits)
              <input type="number" min="1" value={editing.daily_budget_credits ?? ''} onChange={e => setEditing({ ...editing, daily_budget_credits: e.target.value })} placeholder="No limit" className="mt-1 w-full border border-gray-200 rounded-lg px-2.5 py-2 text-xs font-normal" /></label>
            <div className="grid grid-cols-2 gap-2">
              <div className="text-[11px] font-bold">Start
                <div className="mt-1"><DatePicker value={editing.start_date || ''} onChange={v => setEditing(e => ({ ...e, start_date: v }))} placeholder="No start date" /></div>
              </div>
              <div className="text-[11px] font-bold">End
                <div className="mt-1"><DatePicker value={editing.end_date || ''} onChange={v => setEditing(e => ({ ...e, end_date: v }))} min={editing.start_date || undefined} placeholder="No end date" /></div>
              </div>
            </div>
            <label className="block text-[11px] font-bold">Note shown to the seller
              <input maxLength={255} value={editing.rejection_reason || ''} onChange={e => setEditing({ ...editing, rejection_reason: e.target.value })} className="mt-1 w-full border border-gray-200 rounded-lg px-2.5 py-2 text-xs font-normal" /></label>
            <button onClick={saveEdit} className="w-full py-2.5 rounded-lg bg-[#101A35] text-white text-xs font-bold">Save changes</button>
            {editing.history?.length > 0 && (
              <div className="border-t border-gray-100 pt-2"><h4 className="text-[11px] font-bold mb-1">Change history</h4>
                {editing.history.map((h, i) => <div key={i} className="text-[10px] text-gray-500 py-0.5">{new Date(h.created_at).toLocaleString('en-IN')} · {h.actor || 'system'} · {Object.entries(h.changes).map(([k, v]) => `${k}: ${v.old} → ${v.new}`).join(', ')}</div>)}
              </div>)}
          </div>
        </div>
      )}
      {analyticsFor && <Analytics campaign={analyticsFor} onClose={() => setAnalyticsFor(null)} />}
      {rejecting && (
        <div className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <h3 className="text-sm font-extrabold">Reject this ad?</h3>
            <p className="text-[11px] text-gray-500">The seller will see your reason.</p>
            <textarea autoFocus value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={255} className="w-full border border-gray-200 rounded-lg p-2 text-xs" placeholder="e.g. Product image is misleading" />
            <div className="flex gap-2"><button onClick={() => setRejecting(null)} className="flex-1 py-2 rounded-lg bg-gray-100 text-xs font-bold">Cancel</button>
              <button disabled={!reason.trim()} onClick={() => { decide(rejecting, 'reject', { reason }); setRejecting(null); }} className="flex-1 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold disabled:opacity-50">Reject</button></div>
          </div>
        </div>
      )}
      {adjust && (
        <div className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <h3 className="text-sm font-extrabold">Adjust credits</h3><p className="text-[11px] text-gray-500">{adjust.seller} — use a negative number to remove credits. Recorded in the credit history with your name.</p>
            <input type="number" value={adjust.credits} onChange={e => setAdjust({ ...adjust, credits: e.target.value })} className="w-full border border-gray-200 rounded-lg p-2 text-xs" placeholder="e.g. 500 or -200" />
            <input value={adjust.note} onChange={e => setAdjust({ ...adjust, note: e.target.value })} className="w-full border border-gray-200 rounded-lg p-2 text-xs" placeholder="Reason (required, kept in the audit trail)" />
            <div className="flex gap-2"><button onClick={() => setAdjust(null)} className="flex-1 py-2 rounded-lg bg-gray-100 text-xs font-bold">Cancel</button>
              <button disabled={!adjust.credits || !adjust.note.trim()} onClick={doAdjust} className="flex-1 py-2 rounded-lg bg-[#101A35] text-white text-xs font-bold disabled:opacity-50">Apply</button></div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminAds;
