import { jewelleryCategoryOf, kidsCategoryOf, isToy, orderKorean, pickSpotlight, spotlightWindow, KIDS_CARDS } from '../spotlight';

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

describe('pickSpotlight', () => {
  const named = names => names.map((name, i) => ({ id: i + 1, name }));
  const noShuffle = () => 0.999999; // keeps the original order

  it('leaves out storage, kits and watches when there are enough pieces', () => {
    const list = named([
      'Acrylic Jewelry Organizer Box', 'Bangle Stand 3-Tier', 'DIY Jewellery Making Kit', "Women's Square Dial Watch",
      'Initial Jewellery Travel Case', 'Jewellery Display Box', 'Tulsi Mandir Decorative Showpiece',
      'Yellow Stone Oxidised Jhumka', 'Kundan Choker Necklace', 'Pearl Drop Earrings', 'Gold Cuff Bracelet',
      'Rose Gold Chain Bracelet', 'Pearl Kundan Ring', 'Beaded Mala', 'Peacock Necklace Set',
    ]);
    const picked = pickSpotlight(list, noShuffle).map(p => p.name);
    expect(picked).toEqual([
      'Yellow Stone Oxidised Jhumka', 'Kundan Choker Necklace', 'Pearl Drop Earrings', 'Gold Cuff Bracelet',
      'Rose Gold Chain Bracelet', 'Pearl Kundan Ring', 'Beaded Mala', 'Peacock Necklace Set',
    ]);
  });

  it('keeps everything when filtering would leave too few to fill the cards', () => {
    const list = named(['Jhumka', 'Organizer Box', 'Bracelet']);
    expect(pickSpotlight(list, noShuffle).map(p => p.name)).toEqual(['Jhumka', 'Organizer Box', 'Bracelet']);
  });

  it('shows each product once and shuffles them', () => {
    const list = [...named(['A ring', 'B ring', 'C ring']), { id: 1, name: 'A ring' }];
    const picked = pickSpotlight(list, () => 0);
    expect(picked.map(p => p.id).sort()).toEqual([1, 2, 3]);
    expect(picked.map(p => p.id)).not.toEqual([1, 2, 3]);
  });
});

describe('kids banner', () => {
  it('uses the main category that Kids sits under', () => {
    const mainOf = { 'Toys, Games & Baby': 'Toys, Games & Baby', Kids: 'Toys, Games & Baby', Jewellery: 'Jewellery & Watches' };
    expect(kidsCategoryOf(mainOf)).toBe('Toys, Games & Baby');
    expect(kidsCategoryOf({ 'Toys, Games & Baby': 'Toys, Games & Baby' })).toBe('Toys, Games & Baby');
    expect(kidsCategoryOf({})).toBe('Kids');
  });

  it('features toys, not baby-care items, school bags or a laser pointer', () => {
    const names = [
      'Stainless Steel Baby Feeding Bottle', 'Silicone Baby Teether', 'Whale Spray Sippy Cup',
      'Lightweight Kids School Backpack', 'Laser Pointer Pen – High-Power Green Beam',
      'Wooden Race Track', 'Solar System Floor Puzzle', 'Remote Control Racing Car Toy', 'Play Dough Set for Kids',
    ];
    const list = names.map((name, i) => ({ id: i + 1, name }));
    const picked = pickSpotlight(list, () => 0.999999, isToy, KIDS_CARDS).map(p => p.name);
    expect(picked).toEqual(['Wooden Race Track', 'Solar System Floor Puzzle', 'Remote Control Racing Car Toy', 'Play Dough Set for Kids']);
  });
});

describe('orderKorean', () => {
  it('puts the Korean Products category first, then Korean names, then the rest, each once', () => {
    const list = [
      { id: 1, name: 'Pearl Bow Stud Earrings', category: 'Jewellery & Watches' },
      { id: 2, name: 'Korean Pearl Stud Earrings', category: 'Jewellery & Watches' },
      { id: 3, name: 'Panda Night Light', category: 'Korean Products' },
      { id: 2, name: 'Korean Pearl Stud Earrings', category: 'Jewellery & Watches' },
      { id: 4, name: 'K-Beauty Sheet Mask', category: 'Beauty & Personal Care' },
      { id: 5, name: 'USB LED Light', category: 'Korean Products' },
    ];
    expect(orderKorean(list).map(p => p.id)).toEqual([3, 5, 2, 4, 1]);
  });
});
