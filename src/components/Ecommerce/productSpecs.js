// Specifications as shoppers should see them on the product page.
//
// Bulk import stores the seller's own stock code ("SKU") and the shipping weight
// ("Weight", from the file's grams column) in a product's specifications. The SKU
// stays saved, because for products without variants that is the only place it is
// kept, and sellers still see it in their dashboard, but it is internal, so it is
// not shown to shoppers. On those imported products "Weight" is the shipping
// weight, so it is labelled that way; a "Weight" a seller typed in by hand is left
// as it is.

const HIDDEN = new Set(['sku', 'variant sku', 'seller sku', 'barcode', 'variant barcode']);

export const parseSpecs = (raw) => {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') return Object.entries(parsed).map(([name, value]) => ({ name, value }));
    return [];
  } catch {
    return raw.split('\n').filter(s => s.includes(':')).map(s => {
      const [name, ...val] = s.split(':');
      return { name: name.trim(), value: val.join(':').trim() };
    });
  }
};

// "260g" -> "260 g", so every measurement reads the same way.
const spaceUnit = (value) => value.replace(/^(\d+(?:\.\d+)?)\s*(mg|g|kg|ml|l|mm|cm|m)$/i, '$1 $2');

export const customerSpecs = (raw) => {
  const specs = parseSpecs(raw)
    .filter(s => s && typeof s === 'object')
    .map(s => ({ name: String(s.name ?? s.key ?? '').trim(), value: String(s.value ?? '').trim() }))
    .filter(s => s.name && s.value);
  const imported = specs.some(s => s.name.toLowerCase() === 'sku');
  return specs
    .filter(s => !HIDDEN.has(s.name.toLowerCase()))
    .map(({ name, value }) => ({
      name: imported && name.toLowerCase() === 'weight' ? 'Shipping weight' : name,
      value: spaceUnit(value),
    }));
};
