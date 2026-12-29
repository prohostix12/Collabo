// Helpers for the home page's category showcases (the jewellery spotlight and the kids banner).

export const SPOTLIGHT_CARDS = 8;
export const KIDS_CARDS = 4;

// The category a showcase features: the main category its old category now sits under
// (e.g. "Kids" -> "Toys, Games & Baby"), or a main category whose name matches `pattern`.
export const showcaseCategoryOf = (categoryMainOf = {}, oldCategory, pattern) =>
  categoryMainOf[oldCategory]
  || (pattern && Object.keys(categoryMainOf).find(name => pattern.test(name) && categoryMainOf[name] === name))
  || oldCategory;

export const jewelleryCategoryOf = (categoryMainOf = {}) => showcaseCategoryOf(categoryMainOf, 'Jewellery', /jewel/i);
export const kidsCategoryOf = (categoryMainOf = {}) => showcaseCategoryOf(categoryMainOf, 'Kids', /toy/i);

// Jewellery-related items that aren't pieces you wear: storage, displays, kits, party
// novelties, and watches (the spotlight is about "earrings, jhumkas & more").
const NOT_A_PIECE = /organi[sz]er|storage|\bbox(es)?\b|\bstand\b|holder|\bcase\b|display|making kit|\bkit\b|glow stick|showpiece|\bwatch(es)?\b/i;
export const isJewelleryPiece = (product) => !NOT_A_PIECE.test(product?.name || '');

// The kids banner is "Best Toys for Your Little Ones": leave out baby-care items, school
// bags, and anything not safe to feature to children (a high-power laser pointer is listed).
const NOT_A_TOY = /feeding|bottle|teether|sippy|diaper|nappy|carrier|head protector|toothbrush|backpack|school bag|laser/i;
export const isToy = (product) => !NOT_A_TOY.test(product?.name || '');

// The products to feature: those `keep` accepts (unless that leaves fewer than `min`), each
// once, in a shuffled order so the showcase isn't one alphabetical run of uploads.
export const pickSpotlight = (products, rand = Math.random, keep = isJewelleryPiece, min = SPOTLIGHT_CARDS) => {
  const seen = new Set();
  const unique = (products || []).filter(p => p && !seen.has(p.id) && seen.add(p.id));
  const kept = unique.filter(keep);
  const list = kept.length >= min ? kept : unique;
  const shuffled = [...list];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

// Up to `count` different products starting at `start`, wrapping round — never the same product twice.
export const spotlightWindow = (products, start, count = SPOTLIGHT_CARDS) =>
  Array.from({ length: Math.min(count, products.length) }, (_, i) => products[(start + i) % products.length]);

// The Korean section: products in the "Korean Products" category first, then those with
// "Korean" / "K-beauty" in the name (e.g. Korean-style earrings filed under jewellery), then
// any others the search found (described as Korean-style). Each product once.
export const KOREAN_CATEGORY = 'Korean Products';
const KOREAN_NAME = /korean|k-?beauty/i;
export const orderKorean = (products) => {
  const seen = new Set();
  const rank = p => (p.category === KOREAN_CATEGORY ? 0 : KOREAN_NAME.test(p.name || '') ? 1 : 2);
  return (products || [])
    .filter(p => p && !seen.has(p.id) && seen.add(p.id))
    .map((p, i) => ({ p, i }))
    .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
    .map(({ p }) => p);
};
