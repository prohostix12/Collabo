// Helpers for the home page's jewellery spotlight.

export const SPOTLIGHT_CARDS = 8;

// The jewellery category to feature: the main category that "Jewellery" now sits under
// (e.g. "Jewellery & Watches"), or any main category named like jewellery.
export const jewelleryCategoryOf = (categoryMainOf = {}) =>
  categoryMainOf['Jewellery']
  || Object.keys(categoryMainOf).find(name => /jewel/i.test(name) && categoryMainOf[name] === name)
  || 'Jewellery';

// Jewellery-related items that aren't pieces you wear: storage, displays, kits, party
// novelties, and watches (the spotlight is about "earrings, jhumkas & more").
const NOT_A_PIECE = /organi[sz]er|storage|\bbox(es)?\b|\bstand\b|holder|\bcase\b|display|making kit|\bkit\b|glow stick|showpiece|\bwatch(es)?\b/i;
export const isJewelleryPiece = (product) => !NOT_A_PIECE.test(product?.name || '');

// The products to feature: actual pieces of jewellery (unless that leaves too few to fill
// the cards), each once, in a shuffled order so the spotlight isn't one alphabetical run.
export const pickSpotlight = (products, rand = Math.random) => {
  const seen = new Set();
  const unique = (products || []).filter(p => p && !seen.has(p.id) && seen.add(p.id));
  const pieces = unique.filter(isJewelleryPiece);
  const list = pieces.length >= SPOTLIGHT_CARDS ? pieces : unique;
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
