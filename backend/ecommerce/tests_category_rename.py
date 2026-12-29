from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import SellerProfile
from accounts.rbac_models import Role, UserRole
from .models import Category, Product, StoreSettings

User = get_user_model()


class CategoryRenameTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(email='a@example.com', username='admin', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        self.main = Category.objects.create(name='Home & Kitchen')
        self.sub = Category.objects.create(name='Water Jug', parent=self.main)
        self.seller = User.objects.create_user(email='s@example.com', username='s', password='pass12345!', user_type='seller')
        self.jug = Product.objects.create(seller=self.seller, name='Steel Jug', category='Water Jug', price=1, description='d')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_renaming_a_subcategory_moves_its_products_image_and_seller_lists(self):
        settings_row = StoreSettings.objects.first() or StoreSettings.objects.create()
        settings_row.category_images = {'Water Jug': 'data:image/png;base64,x'}
        settings_row.save()
        profile, _ = SellerProfile.objects.get_or_create(user=self.seller)
        profile.selling_categories = ['Water Jug', 'Toys']
        profile.save()

        res = self.client.patch(f'/api/ecommerce/categories/{self.sub.id}/', {'name': ' Water Jugs ', 'icon': '🫗'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.sub.refresh_from_db()
        self.assertEqual((self.sub.name, self.sub.icon, self.sub.parent_id), ('Water Jugs', '🫗', self.main.id))
        self.jug.refresh_from_db()
        self.assertEqual(self.jug.category, 'Water Jugs')
        settings_row.refresh_from_db()
        self.assertEqual(settings_row.category_images, {'Water Jugs': 'data:image/png;base64,x'})
        profile.refresh_from_db()
        self.assertEqual(profile.selling_categories, ['Water Jugs', 'Toys'])

    def test_renaming_a_main_category_keeps_its_subcategories(self):
        res = self.client.patch(f'/api/ecommerce/categories/{self.main.id}/', {'name': 'Home and Kitchen'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.parent.name, 'Home and Kitchen')

    def test_blank_or_taken_names_are_refused(self):
        self.assertEqual(self.client.patch(f'/api/ecommerce/categories/{self.sub.id}/', {'name': '  '}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(f'/api/ecommerce/categories/{self.sub.id}/', {'name': 'Home & Kitchen'}, format='json').status_code, 400)
        self.jug.refresh_from_db()
        self.assertEqual(self.jug.category, 'Water Jug')
