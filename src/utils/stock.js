// Stock levels, the same everywhere: the admin inventory, seller dashboard and what buyers see.
// A product with 1 to LOW_STOCK_LIMIT - 1 units is "Low Stock". The server uses the same
// number (LOW_STOCK_LIMIT in backend/ecommerce/models.py) for its filters, counts and exports.
export const LOW_STOCK_LIMIT = 200;

// 'out' | 'low' | 'in'
export const stockLevel = (stock) => {
  const n = Number(stock || 0);
  if (n <= 0) return 'out';
  return n < LOW_STOCK_LIMIT ? 'low' : 'in';
};

export const isLowStock = (stock) => stockLevel(stock) === 'low';
