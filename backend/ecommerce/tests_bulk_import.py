import csv
import io

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from accounts.rbac_models import Role, UserRole
from .models import Category, Product

User = get_user_model()


class BulkImportCategoryTests(TestCase):
    """Bulk upload puts products in existing categories and never creates one."""

    def setUp(self):
        Category.objects.all().delete()
        for name in ('Toys', 'Home & Kitchen', 'Clothing', 'Mobiles'):
            Category.objects.create(name=name)
        self.admin = User.objects.create_user(
            email='admin@example.com', username='admin', password='pass12345!', user_type='admin')
        UserRole.objects.create(user=self.admin, role=Role.objects.get(slug='product-manager'))
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def upload(self, rows, **extra):
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
        f = SimpleUploadedFile('p.csv', buf.getvalue().encode(), content_type='text/csv')
        before = set(Category.objects.values_list('name', flat=True))
        res = self.client.post(reverse('import-shopify-csv'), {'file': f, **extra}, format='multipart')
        self.assertEqual(set(Category.objects.values_list('name', flat=True)), before)
        return res

    def shopify(self, name, type_='', category='', tags=''):
        return {'Handle': name, 'Title': name, 'Type': type_, 'Product Category': category, 'Tags': tags,
                'Variant Price': '100', 'Image Src': 'https://example.com/a.jpg'}

    def collabo(self, name, category):
        return {'Product Name': name, 'Category': category, 'Price': '100',
                'Main Image': 'https://example.com/a.jpg', 'Description': 'd'}

    def category_of(self, name):
        return Product.objects.get(name=name).category

    def test_shopify_rows_go_to_matching_existing_categories(self):
        res = self.upload([
            self.shopify('exact', 'toys'),
            self.shopify('singular', 'Toy'),
            self.shopify('and', 'Home and Kitchen'),
            self.shopify('path', category='Apparel & Accessories > Clothing > Dresses'),
            self.shopify('fallthrough', 'Plushies', tags='new, Toys'),
        ])
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(
            {n: self.category_of(n) for n in ('exact', 'singular', 'and', 'path', 'fallthrough')},
            {'exact': 'Toys', 'singular': 'Toys', 'and': 'Home & Kitchen', 'path': 'Clothing', 'fallthrough': 'Toys'})

    def test_unmatched_rows_are_skipped_without_a_default(self):
        res = self.upload([self.shopify('ok', 'Toys'), self.shopify('odd', 'Mobile Accessories'), self.shopify('blank')])
        self.assertEqual((res.data['created_count'], res.data['skipped_count']), (1, 2))
        self.assertEqual([i['status'] for i in res.data['items']], ['created', 'skipped', 'skipped'])
        self.assertIn('Mobile Accessories', res.data['items'][1]['reason'])

    def test_default_category_catches_only_unmatched_rows(self):
        self.upload([self.shopify('ok', 'Toys'), self.shopify('odd', 'Gadgets'), self.shopify('blank')],
                    default_category='Mobiles')
        self.assertEqual([self.category_of(n) for n in ('ok', 'odd', 'blank')], ['Toys', 'Mobiles', 'Mobiles'])

    def test_unknown_default_category_is_rejected(self):
        res = self.upload([self.shopify('odd', 'Gadgets')], default_category='Nope')
        self.assertEqual(res.status_code, 400)
        self.assertFalse(Product.objects.exists())

    def test_collabo_template(self):
        rows = [self.collabo('a', 'toy'), self.collabo('b', 'Gadgets')]
        res = self.upload(rows, dry_run='true')
        self.assertEqual([i['status'] for i in res.data['items']], ['new', 'skipped'])
        self.upload(rows, default_category='Mobiles')
        self.assertEqual([self.category_of('a'), self.category_of('b')], ['Toys', 'Mobiles'])

    def test_seller_upload_matches_existing_and_waits_for_approval(self):
        seller = User.objects.create_user(email='s@example.com', username='s', password='pass12345!', user_type='seller')
        self.client.force_authenticate(seller)
        res = self.upload([self.collabo('a', 'Toy'), self.collabo('b', 'Gadgets')])
        self.assertEqual((res.data['created_count'], res.data['skipped_count']), (1, 1))
        self.assertEqual(Product.objects.get(name='a').status, 'pending')
