import { useEffect, useMemo, useState } from 'react';
import api from '../../services/api';
import { inCategory } from './categoryTree';
import { pickSpotlight } from './spotlight';

// Products for a home page showcase of one category (its subcategories included).
//
// Asks the server, because the home page only holds the first 1,000 products, which may
// include few or none from this category. Newest first: uploads come in alphabetical
// batches, so the oldest are one long run of similar items. The list is filtered with
// `keep` and shuffled once when it arrives, so the cards don't jump when other parts of
// the page update. Until the category list has loaded it returns nothing, so a stale
// category name is never looked up first.
export const useCategoryShowcase = ({ category, categoryMainOf, allProducts, keep, min, format }) => {
  const treeReady = !!categoryMainOf && Object.keys(categoryMainOf).length > 0;
  const [fetched, setFetched] = useState(null);

  useEffect(() => {
    if (!treeReady) return undefined;
    let cancelled = false;
    api.get('/ecommerce/products/', { params: { category, page_size: 60, ordering: '-created_at', in_stock: 'true' } })
      .then(res => { if (!cancelled) setFetched((res.data.results || res.data || []).map(format)); })
      .catch(() => { if (!cancelled) setFetched(null); });
    return () => { cancelled = true; };
  }, [category, treeReady, format]);

  const fromServer = useMemo(
    () => (fetched && fetched.length ? pickSpotlight(fetched, Math.random, keep, min) : null),
    [fetched, keep, min],
  );
  // The page's own products are only a fallback, if the server can't be reached.
  const fromPage = useMemo(() => (
    fromServer || !treeReady ? []
      : pickSpotlight(allProducts.filter(p => inCategory(categoryMainOf, p.category, category)), Math.random, keep, min)
  ), [fromServer, treeReady, allProducts, categoryMainOf, category, keep, min]);

  return !treeReady ? [] : (fromServer || fromPage);
};
