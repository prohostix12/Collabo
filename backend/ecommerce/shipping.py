"""Delivery charge for a cart.

Each product has a fee: its vendor's delivery charge, or (with no vendor) its own
shipping charge, falling back to the store-wide fee. A cart pays only the highest
of these, and nothing when the subtotal is above the free-shipping threshold.

The website (src/utils/delivery.js) and the app (checkout_pricing.dart) mirror
this. Keep all three in step: checkout rejects a payment below the server total.
"""
from decimal import Decimal


def item_delivery_fee(product, store):
    if product.vendor_id:
        return Decimal(product.vendor.delivery_charge)
    if product.product_shipping_charge and product.product_shipping_charge > 0:
        return Decimal(product.product_shipping_charge)
    return Decimal(store.shipping_charge)


def cart_delivery_charge(products, subtotal, store):
    if subtotal > store.free_shipping_threshold:
        return Decimal('0')
    return max((item_delivery_fee(p, store) for p in products), default=Decimal('0'))
