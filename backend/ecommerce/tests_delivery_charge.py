from decimal import Decimal
from types import SimpleNamespace

from django.test import SimpleTestCase

from .shipping import cart_delivery_charge

STORE = SimpleNamespace(shipping_charge=49, free_shipping_threshold=500)


def product(vendor_fee=None, own=0):
    vendor = None if vendor_fee is None else SimpleNamespace(delivery_charge=Decimal(vendor_fee))
    return SimpleNamespace(vendor_id=1 if vendor else None, vendor=vendor, product_shipping_charge=Decimal(own))


class DeliveryCharge(SimpleTestCase):
    def charge(self, products, subtotal=300):
        return cart_delivery_charge(products, subtotal, STORE)

    def test_only_the_highest_fee_is_charged(self):
        self.assertEqual(self.charge([product(vendor_fee=49), product(vendor_fee=79), product(vendor_fee=0)]), 79)

    def test_vendor_fee_wins_over_the_product_value_even_when_free(self):
        self.assertEqual(self.charge([product(vendor_fee=0, own=39)]), 0)

    def test_without_a_vendor_uses_product_then_store_fee(self):
        self.assertEqual(self.charge([product(own=29)]), 29)
        self.assertEqual(self.charge([product()]), 49)

    def test_free_only_above_the_threshold(self):
        self.assertEqual(self.charge([product(vendor_fee=49)], 500), 49)
        self.assertEqual(self.charge([product(vendor_fee=49)], 501), 0)
