import React, { useEffect, useRef, useState } from 'react';
import { Megaphone, Star } from 'lucide-react';
import api from '../../services/api';
import { trackClick, trackImpression } from './adTracking';

const Card = ({ ad, placement, onOpen }) => {
  const ref = useRef(null);

  // Count an impression only when the card is actually on screen.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { trackImpression(ad.campaign, placement); return undefined; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) { trackImpression(ad.campaign, placement); io.disconnect(); }
    }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, [ad.campaign, placement]);

  const price = Number(ad.discount_price || ad.price);
  const open = () => { trackClick(ad.campaign, placement); onOpen(ad.product_id); };
  return (
    <div
      ref={ref}
      role="link"
      tabIndex={0}
      aria-label={`Sponsored: ${ad.name}`}
      onClick={open}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}
      className="shrink-0 w-[150px] sm:w-[180px] bg-white dark:bg-slate-900 rounded-xl p-2.5 shadow-sm hover:shadow-md transition-all cursor-pointer relative border border-slate-100 dark:border-slate-800 group"
    >
      <span className="absolute top-2 left-2 z-10 bg-slate-900/80 text-white text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded">Sponsored</span>
      <div className="w-full aspect-square rounded-lg overflow-hidden bg-slate-50 dark:bg-slate-800/70 mb-2 p-1.5 flex items-center justify-center border border-slate-100 dark:border-slate-800">
        <img loading="lazy" src={ad.image} alt={ad.name} className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300" />
      </div>
      <h4 className="text-[11px] font-bold text-slate-700 dark:text-slate-200 line-clamp-1">{ad.name}</h4>
      <div className="flex items-center justify-between mt-1.5">
        <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">₹{price.toLocaleString()}</span>
        <span className="flex items-center gap-0.5 text-[9px] font-bold text-slate-600 dark:text-slate-300">
          <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />{Number(ad.rating || 0).toFixed(1)}
        </span>
      </div>
    </div>
  );
};

/**
 * Sponsored products for one placement. Renders nothing when there is no
 * eligible ad, so an empty ad system never leaves a hole in the page.
 */
const SponsoredProducts = ({ placement, limit = 4, category = '', excludeIds = [], onOpen, title = 'Sponsored' }) => {
  const [ads, setAds] = useState([]);
  const excludeKey = excludeIds.join(',');

  useEffect(() => {
    let alive = true;
    api.get('/ads/serve/', { params: { limit, category: category || undefined, exclude: excludeKey || undefined } })
      .then(res => { if (alive) setAds(Array.isArray(res.data) ? res.data : []); })
      .catch(() => { if (alive) setAds([]); });
    return () => { alive = false; };
  }, [limit, category, excludeKey]);

  if (ads.length === 0) return null;
  return (
    <section className="my-6">
      <div className="flex items-center gap-2 mb-3">
        <Megaphone className="w-4 h-4 text-orange-500" />
        <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">{title}</h3>
        <span className="text-[10px] text-slate-400 font-semibold">Ads from Collabo sellers</span>
      </div>
      <div className="flex gap-3.5 sm:gap-4 overflow-x-auto pb-2 scrollbar-none">
        {ads.map(ad => <Card key={ad.campaign} ad={ad} placement={placement} onOpen={onOpen} />)}
      </div>
    </section>
  );
};

export default SponsoredProducts;
