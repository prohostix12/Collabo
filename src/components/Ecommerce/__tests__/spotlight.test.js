import { jewelleryCategoryOf, spotlightWindow } from '../spotlight';

describe('jewelleryCategoryOf', () => {
  it('uses the main category that Jewellery sits under', () => {
    const mainOf = { 'Jewellery & Watches': 'Jewellery & Watches', Jewellery: 'Jewellery & Watches', Kids: 'Toys, Games & Baby' };
    expect(jewelleryCategoryOf(mainOf)).toBe('Jewellery & Watches');
  });

  it('finds a jewellery main category even without a "Jewellery" subcategory', () => {
    expect(jewelleryCategoryOf({ 'Jewellery & Watches': 'Jewellery & Watches', Home: 'Home' })).toBe('Jewellery & Watches');
  });

  it('falls back to "Jewellery" before the category list has loaded', () => {
    expect(jewelleryCategoryOf({})).toBe('Jewellery');
    expect(jewelleryCategoryOf(undefined)).toBe('Jewellery');
  });
});

describe('spotlightWindow', () => {
  const products = n => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));

  it('never repeats a product when there are fewer products than cards', () => {
    expect(spotlightWindow(products(1), 0).map(p => p.id)).toEqual([1]);
    expect(spotlightWindow(products(3), 0).map(p => p.id)).toEqual([1, 2, 3]);
  });

  it('shows 8 different products, wrapping round as it rotates', () => {
    const shown = spotlightWindow(products(10), 6).map(p => p.id);
    expect(shown).toEqual([7, 8, 9, 10, 1, 2, 3, 4]);
    expect(new Set(shown).size).toBe(8);
  });

  it('shows nothing when there are no products', () => {
    expect(spotlightWindow([], 0)).toEqual([]);
  });
});
