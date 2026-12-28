// Helpers for the home page's jewellery spotlight.

export const SPOTLIGHT_CARDS = 8;

// The jewellery category to feature: the main category that "Jewellery" now sits under
// (e.g. "Jewellery & Watches"), or any main category named like jewellery.
export const jewelleryCategoryOf = (categoryMainOf = {}) =>
  categoryMainOf['Jewellery']
  || Object.keys(categoryMainOf).find(name => /jewel/i.test(name) && categoryMainOf[name] === name)
  || 'Jewellery';

// Up to `count` different products starting at `start`, wrapping round — never the same product twice.
export const spotlightWindow = (products, start, count = SPOTLIGHT_CARDS) =>
  Array.from({ length: Math.min(count, products.length) }, (_, i) => products[(start + i) % products.length]);
