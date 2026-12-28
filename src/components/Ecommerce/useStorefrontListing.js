import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../services/api';

const ORDERING = {
  trending: '-rating,id',
  rating: '-rating,id',
  'low-high': 'effective_price,id',
  'high-low': '-effective_price,id',
};

// The storefront's category, search and filter results, loaded from the server a page at
// a time ("Load more" / infinite scroll), so every product in the catalogue is reachable.
// `format` turns an API product into the shape the product cards use.
export const useStorefrontListing = ({ enabled, filters, format, pageSize = 24 }) => {
  const [items, setItems] = useState([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef(0);
  const formatRef = useRef(format);
  formatRef.current = format;

  const params = { ordering: ORDERING[filters.sortBy] || ORDERING.trending, page_size: pageSize };
  if (filters.category && filters.category !== 'All') params.category = filters.category;
  if (filters.brand && filters.brand !== 'All') params.brand = filters.brand;
  if (filters.minPrice > 0) params.min_price = filters.minPrice;
  if (filters.maxPrice && filters.maxPrice < 100000) params.max_price = filters.maxPrice;
  if (filters.minRating > 0) params.min_rating = filters.minRating;
  if (filters.inStock) params.in_stock = 'true';
  if (filters.minDiscount > 0) params.min_discount = filters.minDiscount;
  if (filters.freeDelivery) params.free_delivery = 'true';
  if (filters.search) params.search = filters.search;
  const key = JSON.stringify(params);

  const load = useCallback((pageNo) => {
    const id = ++request.current;
    setLoading(true);
    setError(false);
    api.get('/ecommerce/products/', { params: { ...JSON.parse(key), page: pageNo } })
      .then(res => {
        if (id !== request.current) return;
        const rows = (res.data.results || res.data).map(p => formatRef.current(p));
        setItems(prev => (pageNo === 1 ? rows : [...prev, ...rows.filter(r => !prev.some(p => p.id === r.id))]));
        setCount(res.data.count ?? rows.length);
        setPage(pageNo);
      })
      .catch(() => { if (id === request.current) setError(true); })
      .finally(() => { if (id === request.current) setLoading(false); });
  }, [key]);

  // New filters: start again from the first page.
  useEffect(() => {
    if (enabled) load(1);
  }, [enabled, load]);

  const hasMore = items.length < count;
  const loadMore = useCallback(() => {
    if (!loading && hasMore) load(page + 1);
  }, [loading, hasMore, load, page]);

  // Ref for an element under the grid: when it scrolls into view, the next page loads.
  const observer = useRef(null);
  const sentinelRef = useCallback((el) => {
    if (observer.current) observer.current.disconnect();
    if (!el || typeof IntersectionObserver === 'undefined') return;
    observer.current = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) loadMore();
    }, { rootMargin: '600px' });
    observer.current.observe(el);
  }, [loadMore]);

  return { items, count, loading, error, hasMore, loadMore, sentinelRef, retry: () => load(items.length ? page + 1 : 1) };
};
