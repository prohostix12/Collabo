// The three small offer cards under the home page banner.
//
// Each card an admin sets up names a product (product_id), optionally with its own title,
// subtitle and image. If that product has since been deleted or hidden, the card would show
// an empty grey box titled "Offer". This drops such cards and fills their places with other
// products, so three real offers always show.

const cardFromProduct = (p) => ({
  title: p.name.length > 20 ? `${p.name.substring(0, 20)}...` : p.name,
  subtitle: p.category,
  image: p.image,
  product_id: p.id,
});

// A card is usable if it has its own image, or its product is still in the shop.
const isUsable = (slide, productExists) =>
  !!slide && (!!slide.image || (slide.product_id != null && slide.product_id !== '' && productExists(slide.product_id)));

export const resolveHeroSlides = (slides, allProducts, count = 3) => {
  const byId = new Set((allProducts || []).map(p => String(p.id)));
  const exists = (id) => byId.has(String(id));
  const kept = (slides || []).filter(s => isUsable(s, exists)).slice(0, count);
  if (kept.length >= count) return kept;

  const used = new Set(kept.map(s => String(s.product_id)));
  const fillers = (allProducts || [])
    .filter(p => p.image && !used.has(String(p.id)))
    .slice(0, count - kept.length)
    .map(cardFromProduct);
  return [...kept, ...fillers];
};
