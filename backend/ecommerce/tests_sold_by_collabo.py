import json
from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import SellerProfile, User

from .models import Brand, Product, Vendor


class SoldByCollabo(TestCase):
    def setUp(self):
        self.seller = User.objects.create_user(email='src@example.com', username='sourceuser', password='pass12345!', user_type='seller')
        SellerProfile.objects.create(user=self.seller, store_name='Supply Store', verification_status='approved')
        self.vendor = Vendor.objects.create(name='SupplierCo', sell_as_collabo=True)
        Brand.objects.create(name='SupplierCo')
        self.product = Product.objects.create(
            seller=self.seller, vendor=self.vendor, name='Lamp', category='Home', brand='SupplierCo',
            seller_info='Ships from SupplierCo', price=Decimal('10'), stock=2, status='approved')
        self.admin = User.objects.create_superuser(email='adm@example.com', username='adm', password='pass12345!')
        self.url = f'/api/ecommerce/products/{self.product.pk}/'

    def client_for(self, user=None):
        c = APIClient()
        if user:
            c.force_authenticate(user)
        return c

    def test_buyer_response_never_names_the_source(self):
        data = self.client_for().get(self.url).data
        text = json.dumps(data, default=str).lower()
        for secret in ('supplierco', 'supply store', 'sourceuser', 'supply-store'):
            self.assertNotIn(secret, text)
        self.assertTrue(data['sold_as_collabo'])
        self.assertEqual(data['seller_store_name'], 'CollaboKart')

    def test_admin_and_listing_seller_see_the_source(self):
        for user in (self.admin, self.seller):
            data = self.client_for(user).get(self.url).data
            self.assertEqual(data['vendor_details']['name'], 'SupplierCo')
            self.assertEqual(data['seller_store_name'], 'Supply Store')

    def test_other_routes_do_not_leak(self):
        public = self.client_for()
        listed = public.get('/api/ecommerce/products/', {'seller': self.seller.pk}).data
        self.assertEqual(len(listed['results'] if isinstance(listed, dict) else listed), 0)
        self.assertNotIn('SupplierCo', json.dumps(public.get('/api/ecommerce/vendors/').data, default=str))
        self.assertNotIn('SupplierCo', json.dumps(public.get('/api/ecommerce/brands/').data, default=str))

    def test_vendor_filter_is_for_admins_only(self):
        Product.objects.create(seller=self.seller, name='Other', category='Home', price=Decimal('5'), stock=1, status='approved')
        ids = lambda c: {p['id'] for p in c.get('/api/ecommerce/products/', {'vendor': self.vendor.pk}).data['results']}
        self.assertEqual(ids(self.client_for(self.admin)), {self.product.pk})
        self.assertEqual(len(ids(self.client_for())), 2)   # ignored for buyers

    def test_product_override_beats_vendor(self):
        Product.objects.filter(pk=self.product.pk).update(sell_as_collabo=False)
        self.assertEqual(self.client_for().get(self.url).data['seller_store_name'], 'Supply Store')
        self.vendor.sell_as_collabo = False
        self.vendor.save()
        Product.objects.filter(pk=self.product.pk).update(sell_as_collabo=True, vendor=None)
        self.assertTrue(self.client_for().get(self.url).data['sold_as_collabo'])

    def test_seller_cannot_claim_to_be_collabo(self):
        self.client_for(self.seller).patch(self.url, {'sell_as_collabo': False}, format='json')
        self.product.refresh_from_db()
        self.assertIsNone(self.product.sell_as_collabo)
        self.client_for(self.admin).patch(self.url, {'sell_as_collabo': False}, format='json')
        self.product.refresh_from_db()
        self.assertIs(self.product.sell_as_collabo, False)
