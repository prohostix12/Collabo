from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.rbac_models import Role, UserRole
from .models import Product, StoreSettings

User = get_user_model()
URL = '/api/ecommerce/store-settings/'


class KoreanFavoritesPicksTests(TestCase):
    """The admin picks existing products for the home page's Korean Favorites section."""

    def setUp(self):
        self.admin = User.objects.create_user(email='a@example.com', username='admin1', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='super-admin'))
        seller = User.objects.create_user(email='s@example.com', username='seller1', password='pass12345!', user_type='seller')
        mk = lambda name: Product.objects.create(seller=seller, name=name, category='Beauty', price=100,
                                                 description='d', stock=5, status='approved')
        self.a, self.b, self.c = mk('Snail Cream'), mk('Sheet Mask'), mk('Lip Tint')
        self.client = APIClient()

    def save(self, ids):
        self.client.force_authenticate(self.admin)
        return self.client.post(URL, {'korean_product_ids': ids}, format='json')

    def test_picks_are_saved_in_order_and_shown_publicly(self):
        res = self.save([self.c.id, self.a.id])
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['korean_product_ids'], [self.c.id, self.a.id])
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(URL).data['korean_product_ids'], [self.c.id, self.a.id])
        # The storefront reads the picked products with the ids filter.
        res = self.client.get('/api/ecommerce/products/', {'ids': f'{self.c.id},{self.a.id}', 'in_stock': 'true'})
        self.assertEqual({p['id'] for p in res.data['results']}, {self.a.id, self.c.id})

    def test_only_existing_products_each_once(self):
        res = self.save([self.b.id, 999999, str(self.a.id), self.b.id])
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['korean_product_ids'], [self.b.id, self.a.id])

    def test_bad_values_and_too_many_are_refused(self):
        self.assertEqual(self.save(['abc']).status_code, 400)
        self.assertEqual(self.save('1,2').status_code, 400)
        self.assertEqual(self.save(list(range(1, 26))).status_code, 400)
        self.assertEqual(StoreSettings.get_settings().korean_product_ids, [])

    def test_only_store_admins_can_change_picks(self):
        self.client.force_authenticate(User.objects.create_user(
            email='b@example.com', username='buyer', password='pass12345!', user_type='customer'))
        res = self.client.post(URL, {'korean_product_ids': [self.a.id]}, format='json')
        self.assertIn(res.status_code, (401, 403))
        self.assertEqual(StoreSettings.get_settings().korean_product_ids, [])
