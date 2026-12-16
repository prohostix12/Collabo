// Mirrors backend/ecommerce/shipping.py. Checkout rejects a payment that is lower
// than the server's total, so change both together.
export const itemDeliveryFee = (product, settings = {}) => {
  if (product?.vendor_details) return Number(product.vendor_details.delivery_charge || 0);
  const own = Number(product?.product_shipping_charge || 0);
  return own > 0 ? own : Number(settings.shipping_charge ?? 49);
};

// The cart pays only the highest fee, and nothing above the free-shipping threshold.
export const cartDeliveryCharge = (products, subtotal, settings = {}) => {
  if (!products.length || subtotal > Number(settings.free_shipping_threshold ?? 500)) return 0;
  return Math.max(...products.map((p) => itemDeliveryFee(p, settings)));
};
