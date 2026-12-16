from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIClient

from ecommerce.models import Product

from .models import SellerProfile, User


class StoreVisibility(TestCase):
    def setUp(self):
        self.seller = User.objects.create_user(email='sv@example.com', username='sv', password='pass12345!', user_type='seller')
        SellerProfile.objects.create(user=self.seller, store_name='Visible Shop', verification_status='approved')
        self.product = Product.objects.create(seller=self.seller, name='Lamp', category='Home',
                                              price=Decimal('10'), stock=2, status='approved')
        self.owner = APIClient()
        self.owner.force_authenticate(self.seller)

    def test_seller_can_hide_and_show_the_store(self):
        public = APIClient()
        url = '/api/auth/store/visible-shop/'
        self.assertEqual(public.get(url).status_code, 200)

        r = self.owner.patch('/api/auth/seller-profile/', {'store_visible': False}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertFalse(r.data['store_visible'])
        self.assertEqual(r.data['verification_status'], 'approved')
        self.assertEqual(public.get(url).status_code, 404)
        product = public.get(f'/api/ecommerce/products/{self.product.pk}/').data
        self.assertIsNone(product['seller_store_slug'])
        self.assertEqual(product['seller_store_name'], 'Visible Shop')

        self.owner.patch('/api/auth/seller-profile/', {'store_visible': True}, format='json')
        self.assertEqual(public.get(url).status_code, 200)
