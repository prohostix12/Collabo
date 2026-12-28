import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Award, Download, RefreshCw, Search, Trophy, X } from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fmtPts = (p) => Number(p || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const roundLabel = (r) => `Round ${r.number}${r.is_current ? ' (current)' : ` · ended ${fmtDate(r.ended_at)}`}`;

const STATUS_STYLE = {
  confirmed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300',
  pending: 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300',
  cancelled: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
};

// Admin page: referral-points ranking per round, each referrer's entries, and starting a new round.
const ReferralPointsAdmin = () => {
  const [rounds, setRounds] = useState([]);
  const [roundId, setRoundId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const pageSize = 50;

  const loadRounds = useCallback(() => api.get('/ecommerce/admin/referral-points/rounds/')
    .then(res => setRounds(res.data))
    .catch(() => toast.error('Could not load rounds')), []);

  useEffect(() => { loadRounds(); }, [loadRounds]);
  useEffect(() => { const t = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [search]);

  const loadRanking = useCallback(() => {
    setLoading(true);
    const params = { page, page_size: pageSize };
    if (roundId) params.round = roundId;
    if (query) params.q = query;
    api.get('/ecommerce/admin/referral-points/ranking/', { params })
      .then(res => setData(res.data))
      .catch(() => toast.error('Could not load the ranking'))
      .finally(() => setLoading(false));
  }, [roundId, query, page]);
  useEffect(() => { loadRanking(); }, [loadRanking]);

  const round = data?.round;
  const isCurrent = !!round?.is_current;

  const openDetail = (row) => {
    setDetail({ row, entries: null });
    api.get(`/ecommerce/admin/referral-points/users/${row.user_id}/`, { params: { round: round.id } })
      .then(res => setDetail({ row, entries: res.data.entries }))
      .catch(() => { toast.error('Could not load entries'); setDetail(null); });
  };

  const startRound = async () => {
    setBusy(true);
    try {
      const res = await api.post('/ecommerce/admin/referral-points/rounds/start/', { current_round: round.number });
      toast.success(`Round ${res.data.number} started. Round ${round.number}'s ranking is saved.`);
      setConfirmNew(false);
      setRoundId('');
      setPage(1);
      await loadRounds();
      loadRanking();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not start a new round');
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    try {
      const rows = [];
      for (let p = 1; p < 200; p++) {
        const params = { page: p, page_size: 200 };
        if (roundId) params.round = roundId;
        const res = await api.get('/ecommerce/admin/referral-points/ranking/', { params });
        rows.push(...res.data.results);
        if (rows.length >= res.data.count) break;
      }
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const head = ['Rank', 'Name', 'Username', 'Email', 'Phone', 'Points', 'Pending', "Friends' orders", 'Friends referred', 'Flagged entries'];
      const lines = rows.map(r => [r.rank, r.name, r.username, r.email, r.phone, r.points, r.pending, r.orders, r.friends, r.flagged].map(esc).join(','));
      const blob = new Blob(['\ufeff' + [head.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `referral-points-round-${round?.number}.csv`; a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Could not export the ranking');
    }
  };

  const rows = data?.results || [];
  const pageCount = Math.max(1, Math.ceil((data?.count || 0) / pageSize));

  return (
    <div className="space-y-5 pt-2">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#0C2538] dark:text-white tracking-tight flex items-center gap-2"><Trophy className="w-5 h-5 text-orange-500" /> Referral Points</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Points referrers earn from their friends' delivered orders. Pick the top referrers of a round for gifts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Round"
            value={roundId}
            onChange={(e) => { setRoundId(e.target.value); setPage(1); }}
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 dark:text-white"
          >
            {rounds.map(r => <option key={r.id} value={r.is_current ? '' : r.id}>{roundLabel(r)}</option>)}
          </select>
          <button onClick={exportCsv} disabled={!data?.count}
            className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 text-xs font-semibold px-3 py-2 rounded-xl disabled:opacity-40">
            <Download className="w-3.5 h-3.5" /> Export
          </button>
          {isCurrent && (
            <button onClick={() => setConfirmNew(true)}
              className="flex items-center gap-1.5 bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-xs font-bold px-4 py-2 rounded-xl shadow-sm">
              <RefreshCw className="w-3.5 h-3.5" /> Start new round
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'ROUND', value: round ? `#${round.number}` : '—', sub: round ? `${fmtDate(round.started_at)} → ${round.is_current ? 'now' : fmtDate(round.ended_at)}` : '' },
          { label: 'REFERRERS WITH POINTS', value: (data?.count ?? 0).toLocaleString('en-IN'), sub: isCurrent ? 'Including pending only' : 'Final' },
          { label: 'TOTAL POINTS', value: fmtPts(data?.total_points), sub: 'Delivered orders' },
          { label: 'TOP REFERRER', value: rows[0] && page === 1 && !query ? fmtPts(rows[0].points) : '—', sub: rows[0] && page === 1 && !query ? rows[0].name : '' },
        ].map(c => (
          <div key={c.label} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 shadow-xs">
            <span className="text-[10px] font-bold tracking-wider text-slate-500">{c.label}</span>
            <p className="text-xl font-extrabold text-[#0C2538] dark:text-white leading-tight mt-1 truncate">{c.value}</p>
            <p className="text-[10px] text-slate-400 mt-1 truncate">{c.sub}</p>
          </div>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3 justify-between">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, email or phone"
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 dark:text-white focus:outline-none" />
          </div>
          {isCurrent && <p className="text-[11px] text-slate-400">Pending = orders not delivered yet. They join this round's points on delivery.</p>}
        </div>

        {loading && !data ? (
          <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-slate-200 border-t-orange-500 rounded-full animate-spin" /></div>
        ) : rows.length === 0 ? (
          <div className="text-center py-14 text-sm text-slate-500">{query ? 'No referrers match your search.' : 'No referral points in this round yet.'}</div>
        ) : (
          <div className={`overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
            <table className="w-full text-xs min-w-[720px]">
              <thead>
                <tr className="text-left text-[10.5px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50/70 dark:bg-slate-800/40">
                  <th className="py-2.5 px-4 w-16">Rank</th>
                  <th className="py-2.5 px-2">Referrer</th>
                  <th className="py-2.5 px-2 text-right">Points</th>
                  {isCurrent && <th className="py-2.5 px-2 text-right">Pending</th>}
                  <th className="py-2.5 px-2 text-right" title="Orders by friends they referred">Friends' orders</th>
                  <th className="py-2.5 px-2 text-right">Friends</th>
                  <th className="py-2.5 px-4">Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map(r => (
                  <tr key={r.user_id} onClick={() => openDetail(r)} className="cursor-pointer hover:bg-orange-50/40 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4">
                      <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-[11px] font-black ${r.rank === 1 ? 'bg-amber-400 text-white' : r.rank === 2 ? 'bg-slate-300 text-slate-800' : r.rank === 3 ? 'bg-orange-300 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>{r.rank}</span>
                    </td>
                    <td className="py-2.5 px-2">
                      <div className="font-semibold text-[#0C2538] dark:text-white">{r.name}</div>
                      <div className="text-[10.5px] text-slate-400">{r.email}{r.phone ? ` · ${r.phone}` : ''}{r.user_type !== 'customer' ? ` · ${r.user_type}` : ''}</div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-extrabold text-[#0C2538] dark:text-white">{fmtPts(r.points)}</td>
                    {isCurrent && <td className="py-2.5 px-2 text-right text-amber-600">{Number(r.pending) ? fmtPts(r.pending) : '—'}</td>}
                    <td className="py-2.5 px-2 text-right">{r.orders}</td>
                    <td className="py-2.5 px-2 text-right">{r.friends}</td>
                    <td className="py-2.5 px-4">
                      {r.flagged > 0 && (
                        <span title="Some of this referrer's points come from a buyer with the same phone or delivery address" className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 dark:bg-rose-900/20 dark:text-rose-300">
                          <AlertTriangle className="w-3 h-3" /> {r.flagged} possible self-referral
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(data?.count || 0) > pageSize && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
            <span>Page {page} of {pageCount}</span>
            <div className="flex gap-1.5">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40">Previous</button>
              <button disabled={page >= pageCount} onClick={() => setPage(page + 1)} className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40">Next</button>
            </div>
          </div>
        )}
      </div>

      {detail && (
        <div className="!mt-0 fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setDetail(null)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-3xl w-full max-h-[85vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="font-black text-sm dark:text-white flex items-center gap-2"><Award className="w-4 h-4 text-orange-500" /> {detail.row.name} · Rank #{detail.row.rank}</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">{detail.row.email}{detail.row.phone ? ` · ${detail.row.phone}` : ''} · {fmtPts(detail.row.points)} points in Round {round.number}</p>
              </div>
              <button onClick={() => setDetail(null)} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
            </div>
            <div className="overflow-y-auto">
              {!detail.entries ? (
                <div className="flex justify-center py-10"><div className="w-5 h-5 border-2 border-slate-200 border-t-orange-500 rounded-full animate-spin" /></div>
              ) : detail.entries.length === 0 ? (
                <p className="text-center py-10 text-xs text-slate-500">No entries.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50/70 dark:bg-slate-800/40">
                      <th className="py-2 px-4">Date</th><th className="py-2 px-2">Friend</th><th className="py-2 px-2">Order</th>
                      <th className="py-2 px-2 text-right">Order value</th><th className="py-2 px-2 text-right">Rate</th>
                      <th className="py-2 px-2 text-right">Points</th><th className="py-2 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detail.entries.map(e => (
                      <tr key={e.id} className={e.flagged ? 'bg-rose-50/40 dark:bg-rose-900/10' : ''}>
                        <td className="py-2 px-4 whitespace-nowrap">{fmtDate(e.confirmed_at || e.created_at)}</td>
                        <td className="py-2 px-2">{e.friend}</td>
                        <td className="py-2 px-2">
                          <div className="font-semibold">{e.order_id || '—'}</div>
                          <div className="text-[10px] text-slate-400">{e.kind_label}{e.order_status ? ` · order ${e.order_status.replace('_', ' ')}` : ''}</div>
                          {e.flagged && <div className="text-[10px] font-semibold text-rose-600">{e.flag_reason}</div>}
                        </td>
                        <td className="py-2 px-2 text-right">₹{fmtPts(e.order_value)}</td>
                        <td className="py-2 px-2 text-right">{Number(e.rate)}%</td>
                        <td className={`py-2 px-2 text-right font-bold ${Number(e.points) < 0 ? 'text-rose-600' : 'text-[#0C2538] dark:text-white'}`}>{fmtPts(e.points)}</td>
                        <td className="py-2 px-4"><span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_STYLE[e.status] || ''}`}>{e.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {confirmNew && round && (
        <div className="!mt-0 fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !busy && setConfirmNew(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-black text-base dark:text-white">End Round {round.number} and start Round {round.number + 1}?</h3>
            <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-disc pl-4">
              <li>Round {round.number}'s ranking becomes final. You can still open it from the round list.</li>
              <li>Everyone starts Round {round.number + 1} at 0 points.</li>
              <li>Orders not delivered yet count in Round {round.number + 1} when they are delivered.</li>
              <li>This can't be undone.</li>
            </ul>
            <div className="flex gap-2 pt-1">
              <button disabled={busy} onClick={() => setConfirmNew(false)} className="flex-1 py-2.5 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-800 dark:text-slate-200">Cancel</button>
              <button disabled={busy} onClick={startRound} className="flex-1 py-2.5 text-xs font-bold rounded-xl bg-[#F26B3A] hover:bg-[#E05A2B] text-white disabled:opacity-50">
                {busy ? 'Starting…' : `Start Round ${round.number + 1}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReferralPointsAdmin;
