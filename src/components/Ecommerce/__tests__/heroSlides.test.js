import { resolveHeroSlides } from '../heroSlides';

const products = [1, 2, 3, 4, 5].map(id => ({ id, name: `Product ${id}`, category: 'Cat', image: `img${id}.jpg` }));
const slide = (product_id, extra = {}) => ({ image: '', title: '', subtitle: '', product_id: String(product_id), ...extra });

describe('resolveHeroSlides', () => {
  it('keeps cards whose products exist', () => {
    const out = resolveHeroSlides([slide(1), slide(2), slide(3)], products);
    expect(out.map(s => s.product_id)).toEqual(['1', '2', '3']);
  });

  it('replaces a card whose product was deleted with another product', () => {
    const out = resolveHeroSlides([slide(1), slide(2), slide(79)], products);
    expect(out).toHaveLength(3);
    expect(out.slice(0, 2).map(s => s.product_id)).toEqual(['1', '2']);
    expect(out[2]).toMatchObject({ product_id: 3, image: 'img3.jpg', title: 'Product 3', subtitle: 'Cat' });
  });

  it('never fills with a product that is already on a card', () => {
    const out = resolveHeroSlides([slide(1), slide(2), slide(79)], products);
    expect(new Set(out.map(s => String(s.product_id))).size).toBe(3);
  });

  it('keeps a card with its own image even if its product is gone', () => {
    const own = slide(79, { image: 'banner.jpg', title: 'Big sale' });
    expect(resolveHeroSlides([slide(1), own, slide(2)], products)[1]).toBe(own);
  });

  it('shows three products when no cards are set up, and nothing when there are no products', () => {
    expect(resolveHeroSlides([], products).map(s => s.product_id)).toEqual([1, 2, 3]);
    expect(resolveHeroSlides([], [])).toEqual([]);
  });
});
