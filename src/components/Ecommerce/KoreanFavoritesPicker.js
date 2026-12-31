import React, { useEffect, useState } from 'react';
import { ArrowUp, Check, Heart, Plus, Search, X } from 'lucide-react';
import api from '../../services/api';

// Store Settings card: the admin picks existing products for the home page's "Korean
// Favorites" section. Picked products show first, in this order; products found by
// searching "korean" fill in after them. Searches the whole catalog on the server.

export const MAX_KOREAN_PICKS = 24;

const price = (p) => `₹${Number(p.discount_price || p.price || 0).toLocaleString('en-IN')}`;
const rowsOf = (res) => res.data.results || res.data || [];

const KoreanFavoritesPicker = ({ value, onChange }) => {
  const ids = value || [];
  const [details, setDetails] = useState({}); // id -> product, for the picked list
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);

  // Names and images of the picked products (they may not be in the page's product list).
  const idsKey = ids.join(',');
  useEffect(() => {
    const missing = ids.filter((id) => !details[id]);
    if (!missing.length) return undefined;
    let cancelled = false;
    api.get('/ecommerce/products/', { params: { ids: missing.join(','), page_size: MAX_KOREAN_PICKS } })
      .then((res) => {
        if (cancelled) return;
        setDetails((d) => {
          const next = { ...d };
          rowsOf(res).forEach((p) => { next[p.id] = p; });
          missing.forEach((id) => { if (!next[id]) next[id] = { id, missing: true }; });
          return next;
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) { setResults([]); return undefined; }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(() => {
      api.get('/ecommerce/products/', { params: { search: q, page_size: 20 } })
        .then((res) => { if (!cancelled) setResults(rowsOf(res)); })
        .catch(() => { if (!cancelled) setResults([]); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [search]);

  const add = (p) => {
    if (ids.includes(p.id) || ids.length >= MAX_KOREAN_PICKS) return;
    setDetails((d) => ({ ...d, [p.id]: p }));
    onChange([...ids, p.id]);
  };
  const remove = (id) => onChange(ids.filter((x) => x !== id));
  const moveUp = (i) => {
    if (i === 0) return;
    const next = [...ids];
    [next[i - 1], next[i]] = [next[i], next[i - 1]];
    onChange(next);
  };
  const full = ids.length >= MAX_KOREAN_PICKS;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
      <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
        <Heart className="w-4 h-4 text-pink-500" />
        <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Korean Favorites (pick up to {MAX_KOREAN_PICKS})</h4>
      </div>
      <p className="text-[10px] text-slate-400 font-semibold">
        Products you pick show first, in this order. Products with "Korean" in their name, category or description follow automatically. Out-of-stock products are hidden on the storefront until restocked.
      </p>

      {/* Picked products */}
      {ids.length > 0 ? (
        <div className="space-y-2">
          {ids.map((id, i) => {
            const p = details[id];
            return (
              <div key={id} className="flex items-center gap-3 p-2.5 rounded-xl border border-pink-300 bg-pink-500/5 text-xs">
                <span className="w-5 text-center font-black text-pink-500">{i + 1}</span>
                {p?.image ? <img loading="lazy" src={p.image} alt="" className="w-8 h-8 rounded-lg object-cover shrink-0" /> : <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0" />}
                <div className="flex-1 min-w-0">
                  <p className="font-bold dark:text-white truncate">{p?.name || (p?.missing ? `Product #${id} (not on sale now)` : `Product #${id}`)}</p>
                  {p?.name && <p className="text-slate-400">{price(p)} · {p.category}{Number(p.stock) <= 0 ? ' · out of stock' : ''}</p>}
                </div>
                <button type="button" onClick={() => moveUp(i)} disabled={i === 0} aria-label="Move up" title="Move up"
                  className="p-1 rounded-lg text-slate-400 hover:text-pink-600 hover:bg-pink-50 disabled:opacity-30">
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => remove(id)} aria-label="Remove" title="Remove"
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-[11px] text-slate-500 font-semibold">No products picked yet: the section shows only the products found by searching "korean".</p>
      )}

      {/* Search the catalog */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search products by name or SKU to add"
          aria-label="Search products to add to Korean Favorites"
          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 pl-8 pr-3 text-xs font-semibold dark:text-white focus:outline-none focus:ring-1 focus:ring-pink-500"
        />
      </div>
      {search.trim().length >= 2 && (
        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
          {searching && !results.length && <p className="text-[11px] text-slate-400">Searching…</p>}
          {!searching && !results.length && <p className="text-[11px] text-slate-400">No products match "{search.trim()}".</p>}
          {results.map((p) => {
            const picked = ids.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => (picked ? remove(p.id) : add(p))}
                disabled={!picked && full}
                className={`w-full flex items-center gap-3 p-2.5 rounded-xl border text-left text-xs transition-all disabled:opacity-50 ${picked ? 'border-pink-500 bg-pink-500/5' : 'border-slate-200 dark:border-slate-700 hover:border-pink-300'}`}
              >
                <img loading="lazy" src={p.image} alt="" className="w-8 h-8 rounded-lg object-cover shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="font-bold dark:text-white truncate">{p.name}</p>
                  <p className="text-slate-400">{price(p)} · {p.category}{p.sku ? ` · ${p.sku}` : ''}</p>
                </div>
                {picked ? <Check className="w-4 h-4 text-pink-500 shrink-0" /> : <Plus className="w-4 h-4 text-slate-400 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between">
        <p className="text-[10px] text-pink-500 font-bold">{ids.length}/{MAX_KOREAN_PICKS} picked{full ? ' (full)' : ''}</p>
        {ids.length > 0 && (
          <button type="button" onClick={() => onChange([])} className="text-[10px] text-rose-500 font-bold hover:underline">Clear all picks</button>
        )}
      </div>
      <p className="text-[10px] text-slate-400 font-semibold">Press "Save All Changes" to put your picks on the storefront.</p>
    </div>
  );
};

export default KoreanFavoritesPicker;
